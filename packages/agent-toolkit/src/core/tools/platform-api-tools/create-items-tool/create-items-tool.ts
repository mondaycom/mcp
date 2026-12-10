import { ApiClient } from '@mondaydotcomorg/api';
import { z } from 'zod';
import { ToolInputType, ToolOutputType, ToolType } from '../../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations, MondayApiToolContext } from '../base-monday-api-tool';
import { CreateItemTool } from '../create-item-tool/create-item-tool';
import { COLUMN_VALUES_FORMAT_GUIDE } from '../column-values.utils';
import { runWithRateLimitCircuit, ToolValidationError, MISSING_REQUIRED_PARAMETER_CODE } from '../../../../utils';
import { BatchItemsCreator, isBatchCreateFlagEnabled } from './batch-items-creator';
import { PerItemResult } from './batch-items-creator.types';
import {
  BATCH_MAX_ITEMS_PER_CALL,
  MAX_ITEMS_PER_CALL,
  CONCURRENCY_LIMIT,
  PER_PARENT_CONCURRENCY_LIMIT,
  RATE_LIMIT_SKIPPED_CODE,
} from './constants';

const buildCreateItemsToolSchema = (maxItems: number) => ({
  items: z
    .array(
      z.object({
        name: z
          .string()
          .min(1, 'Item name cannot be empty')
          .max(255, 'Item name must be 255 characters or fewer')
          // Optional in the schema only: Copilot Studio never sends calls whose array rows have required fields (#499).
          .optional()
          .describe('Required. The name of the item to be created. 1-255 characters.'),
        columnValues: z
          .string()
          .default('{}')
          .describe(
            `Column values for this item, keyed by column id. Defaults to "{}" (no column values). ${COLUMN_VALUES_FORMAT_GUIDE}`,
          ),
        groupId: z
          .string()
          .optional()
          .describe(
            'The id of the group to add this item to. Ignored when parentItemId is set (subitems inherit their parent group). Not supported when duplicateFromItemId is a subitem. If neither is set, the board default group is used.',
          ),
        parentItemId: z
          .number()
          .optional()
          .describe(
            'If provided, this item is created as a subitem of this parent (uses create_subitem mutation) and groupId is ignored. Mutually exclusive with duplicateFromItemId.',
          ),
        duplicateFromItemId: z
          .number()
          .optional()
          .describe(
            'The id of an existing item to duplicate and then patch with this item name and columnValues. Use for bulk templating (e.g., duplicate a template item N times with different overrides). Mutually exclusive with parentItemId.',
          ),
        createLabelsIfMissing: z
          .boolean()
          .optional()
          .describe(
            "When true, missing status/dropdown labels referenced in this item's columnValues will be auto-created on the board instead of erroring with ColumnValueException. Requires permission to change board structure.",
          ),
      }),
    )
    .min(1, 'items must not be empty')
    .max(maxItems, `items must not exceed ${maxItems} per call`)
    .describe(
      `The items to create, up to ${maxItems} per call. Each item returns its own item_id and item_url on success, or a raw error message on failure. Each item independently chooses its groupId, parentItemId, and createLabelsIfMissing.`,
    ),
});

const buildCreateItemsInBoardToolSchema = (maxItems: number) => ({
  boardId: z.number().describe('The id of the board to which the new items will be added'),
  ...buildCreateItemsToolSchema(maxItems),
});

export const createItemsToolSchema = buildCreateItemsToolSchema(MAX_ITEMS_PER_CALL);
export const createItemsInBoardToolSchema = buildCreateItemsInBoardToolSchema(MAX_ITEMS_PER_CALL);
const batchCreateItemsToolSchema = buildCreateItemsToolSchema(BATCH_MAX_ITEMS_PER_CALL);
const batchCreateItemsInBoardToolSchema = buildCreateItemsInBoardToolSchema(BATCH_MAX_ITEMS_PER_CALL);

export type CreateItemsToolInput = typeof createItemsToolSchema | typeof createItemsInBoardToolSchema;
export class CreateItemsTool extends BaseMondayApiTool<CreateItemsToolInput> {
  name = 'create_items';
  type = ToolType.WRITE;
  annotations = createMondayApiAnnotations({
    title: 'Create Multiple Items',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
  });

  constructor(
    mondayApi: ApiClient | (() => ApiClient),
    apiTokenOrContext?: string | (() => string) | MondayApiToolContext,
    context?: MondayApiToolContext,
  ) {
    super(mondayApi, typeof apiTokenOrContext === 'object' ? apiTokenOrContext : context);
  }

  getDescription(): string {
    const maxItems = this.getMaxItemsPerCall();
    return (
      `Create up to ${maxItems} new items in a single call. Each item is fully independent - it chooses its own groupId, parentItemId (for subitems), duplicateFromItemId (for bulk templating from an existing item), and createLabelsIfMissing. A single call can therefore span multiple groups, mix regular items with subitems under different parents, and mix fresh creates with duplicates of existing items. Each item returns its own item_id and item_url on success, or a raw error message on failure. ` +
      `Batch each parent's subitems into groups of up to ${maxItems}. Wait for one batch to finish before starting the next batch for that parent. ` +
      "[REQUIRED PRECONDITION]: Before using this tool, if new columns were added to the board or if you are not familiar with the board's structure (column IDs, column types, status labels, etc.), first use get_board_info with filters.columns.only to get column metadata without fetching views. This is essential for constructing proper column values and knowing which columns are available."
    );
  }

  getInputSchema(): CreateItemsToolInput {
    const isBatchCreateEnabled = isBatchCreateFlagEnabled(this.context);
    if (this.context?.boardId) {
      return isBatchCreateEnabled ? batchCreateItemsToolSchema : createItemsToolSchema;
    }
    return isBatchCreateEnabled ? batchCreateItemsInBoardToolSchema : createItemsInBoardToolSchema;
  }

  private getMaxItemsPerCall(): number {
    return isBatchCreateFlagEnabled(this.context) ? BATCH_MAX_ITEMS_PER_CALL : MAX_ITEMS_PER_CALL;
  }

  protected async executeInternal(input: ToolInputType<CreateItemsToolInput>): Promise<ToolOutputType<never>> {
    const missingNames = input.items.flatMap((item, index) =>
      item.name === undefined
        ? [extractErrorEntry(new ToolValidationError('Item name is required', MISSING_REQUIRED_PARAMETER_CODE), index)]
        : [],
    );
    if (missingNames.length) {
      throw new ToolValidationError(
        `${missingNames.length} of ${input.items.length} items are missing the required name field`,
        MISSING_REQUIRED_PARAMETER_CODE,
        missingNames,
      );
    }

    const boardId = this.context?.boardId ?? (input as ToolInputType<typeof createItemsInBoardToolSchema>).boardId;
    const metadata = (this.sessionContext.metadata ??= {});
    metadata.items_count = input.items.length;
    metadata.create_path = 'graphql';

    const createWithGraphql = (indexes: number[]) =>
      this.executeWithSingleItemCalls(
        indexes.map((index) => ({ item: input.items[index], index })),
        boardId,
      );
    const batchCreator = new BatchItemsCreator({ mondayApi: this.mondayApi, context: this.context, metadata });
    const raw = batchCreator.isEnabled(input.items)
      ? await batchCreator.create(input.items, boardId, createWithGraphql)
      : await createWithGraphql(input.items.map((_, index) => index));

    return buildCreateItemsResult(raw, boardId);
  }

  private async executeWithSingleItemCalls(
    entries: Array<{ item: ToolInputType<CreateItemsToolInput>['items'][number]; index: number }>,
    boardId: number,
  ): Promise<PerItemResult[]> {
    const singleTool = new CreateItemTool(this.mondayApi, { boardId });
    const skipMessage = 'Skipped: a previous item hit a rate limit; this item was not attempted';

    const tasks = entries.map(({ item, index }) => async (): Promise<PerItemResult> => {
      const result = await singleTool.execute({
        name: item.name as string,
        columnValues: item.columnValues,
        groupId: item.groupId,
        parentItemId: item.parentItemId,
        duplicateFromItemId: item.duplicateFromItemId,
        createLabelsIfMissing: item.createLabelsIfMissing,
      });
      return { index, ...(result.content as Record<string, unknown>) };
    });

    const raw = await runWithRateLimitCircuit(tasks, {
      limit: CONCURRENCY_LIMIT,
      concurrencyGroups: {
        getGroup: (position) => entries[position].item.parentItemId,
        limitPerGroup: PER_PARENT_CONCURRENCY_LIMIT,
      },
      onSkipped: (position) => {
        const index = entries[position].index;
        return {
          index,
          error: skipMessage,
          _errorEntry: { code: RATE_LIMIT_SKIPPED_CODE, message: skipMessage, path: ['results', index] },
        };
      },
      onError: (error, position) => {
        const { item, index } = entries[position];
        return {
          index,
          error: formatPerItemErrorMessage(error, item.parentItemId),
          _errorEntry: extractErrorEntry(error, index),
        };
      },
    });

    return raw;
  }
}

function buildCreateItemsResult(raw: PerItemResult[], boardId: number): ToolOutputType<never> {
  const errors = raw.filter((result) => 'error' in result).map((result) => result._errorEntry);
  const results = raw.map(({ _errorEntry, ...rest }) => rest);
  const total = raw.length;
  const failed = errors.length;
  const content: Record<string, unknown> = {
    board_id: boardId,
    summary: { total, created: total - failed, failed },
    is_partial_success: failed > 0 && failed < total,
    results,
  };

  if (errors.length) {
    content.errors = errors;
  }

  return { content, ...(failed === total ? { isError: true } : {}) };
}

type GraphQLErrorEntry = {
  message?: string;
  extensions?: Record<string, unknown>;
};

function getGraphQLErrorEntry(error: unknown): GraphQLErrorEntry | undefined {
  return (
    error as {
      response?: {
        errors?: GraphQLErrorEntry[];
      };
    }
  )?.response?.errors?.[0];
}

function formatPerItemErrorMessage(error: unknown, parentItemId?: number): string {
  const message = error instanceof Error ? error.message : String(error);
  if (parentItemId === undefined || !isParentSubitemRedlockError(error, parentItemId)) {
    return message;
  }

  return `${message}\nAn item-link update hit a temporary concurrency limit. Wait a few seconds, then retry only the failed items in one create_items call.`;
}

function isParentSubitemRedlockError(error: unknown, parentItemId: number): boolean {
  const gqlEntry = getGraphQLErrorEntry(error);
  const expectedPrefix = `failed to acquire lock on '${parentItemId}|subitems__`;
  return (
    gqlEntry?.extensions?.code === 'ColumnValueException' &&
    gqlEntry.message?.toLowerCase().startsWith(expectedPrefix.toLowerCase()) === true
  );
}

function extractErrorEntry(error: unknown, index: number): Record<string, unknown> {
  const gqlEntry = getGraphQLErrorEntry(error);
  const rawMessage = error instanceof Error ? error.message : String(error);
  return {
    ...(error instanceof ToolValidationError ? { code: error.code } : {}),
    ...(gqlEntry?.extensions ?? {}),
    message: gqlEntry?.message ?? rawMessage,
    path: ['results', index],
  };
}
