import { ApiClient } from '@mondaydotcomorg/api';
import { MondayApiToolContext } from '../base-monday-api-tool';
import { resolveMondayFetch } from '../ai-agent.utils';
import { unwrapDoubleEncodedColumnValues } from '../column-values.utils';
import { fetchAccountSlug } from '../utils/account-slug.utils';
import {
  BatchCandidateItem,
  BatchCreateItem,
  BatchCreateRequest,
  BatchCreateResponse,
  GraphqlFallback,
  PerItemResult,
} from './batch-items-creator.types';
import {
  BATCH_CREATE_ITEMS_FLAG,
  BATCH_CREATE_ITEMS_PATH,
  BATCH_CREATE_ITEMS_SERVICE_NAME,
  BATCH_CREATE_ITEMS_TIMEOUT_MS,
  BATCH_ENDPOINT_UNAVAILABLE_STATUSES,
  BATCH_FAILED_ITEM_CODE,
  BATCH_FAILED_ITEM_MESSAGES,
  MISSING_BATCH_RESULT_MESSAGE,
} from './constants';

type BatchCompatibility = { items: BatchCreateItem[] } | { fallbackReason: string };

type BatchCallResult =
  | { kind: 'completed'; body: BatchCreateResponse }
  | { kind: 'failed'; status: number; serverMessage?: string; retryInSeconds?: number }
  | { kind: 'unknown_outcome' }
  | { kind: 'unavailable'; status: number };

type BatchOutcome = { results: PerItemResult[]; invalidIndexes: number[] };

export type BatchItemsCreatorOptions = {
  mondayApi: ApiClient;
  context?: MondayApiToolContext;
  metadata: Record<string, unknown>;
};

export function isBatchCreateFlagEnabled(context: MondayApiToolContext | undefined): boolean {
  return context?.deps?.flagChecker?.(BATCH_CREATE_ITEMS_FLAG) ?? false;
}

export function checkBatchCompatibility(items: BatchCandidateItem[]): BatchCompatibility {
  if (items.some((item) => item.duplicateFromItemId !== undefined)) {
    return { fallbackReason: 'duplicates' };
  }
  const parsedItems = parseItems(items);
  if (!parsedItems) {
    return { fallbackReason: 'invalid_column_values_json' };
  }
  return { items: parsedItems };
}

export class BatchItemsCreator {
  constructor(private readonly options: BatchItemsCreatorOptions) {}

  isEnabled(items: BatchCandidateItem[]): boolean {
    if (!isBatchCreateFlagEnabled(this.options.context)) {
      return false;
    }
    const compatibility = checkBatchCompatibility(items);
    if ('fallbackReason' in compatibility) {
      this.recordMetadata({ batch_fallback_reason: compatibility.fallbackReason });
      return false;
    }
    return true;
  }

  async create(items: BatchCandidateItem[], boardId: number, fallback: GraphqlFallback): Promise<PerItemResult[]> {
    const allIndexes = items.map((_, index) => index);
    const compatibility = checkBatchCompatibility(items);
    if ('fallbackReason' in compatibility) {
      return this.fallBackEntirely(allIndexes, fallback, { batch_fallback_reason: compatibility.fallbackReason });
    }

    const request: BatchCreateRequest = { boardId, items: compatibility.items };
    const startedAt = Date.now();
    const accountSlug = fetchAccountSlug(this.options.mondayApi).catch(() => null);
    const callResult = await this.sendBatchRequest(request);
    const batchDurationMs = Date.now() - startedAt;
    if (callResult.kind === 'unavailable') {
      return this.fallBackEntirely(allIndexes, fallback, {
        batch_fallback_reason: 'endpoint_unavailable',
        batch_endpoint_status: callResult.status,
      });
    }
    const outcome = buildBatchOutcome(callResult, request, allIndexes, await accountSlug);

    const graphqlIndexes = [...outcome.invalidIndexes].sort((a, b) => a - b);
    const graphqlResults = graphqlIndexes.length ? await fallback(graphqlIndexes) : [];

    this.recordMetadata({
      create_path: getCreatePath(items.length, graphqlIndexes.length),
      batch_items_count: items.length,
      batch_duration_ms: batchDurationMs,
      batch_outcome: callResult.kind,
      graphql_items_count: graphqlIndexes.length,
      batch_invalid_retried_count: outcome.invalidIndexes.length,
      batch_invalid_types: countInvalidTypes(outcome),
    });

    return mergeResults(items.length, outcome.results, graphqlResults);
  }

  private async sendBatchRequest(request: BatchCreateRequest): Promise<BatchCallResult> {
    const mondayFetch = resolveMondayFetch(this.options.context);
    let response: Response;
    try {
      response = await mondayFetch({
        serviceName: BATCH_CREATE_ITEMS_SERVICE_NAME,
        path: BATCH_CREATE_ITEMS_PATH,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(BATCH_CREATE_ITEMS_TIMEOUT_MS),
      });
    } catch {
      return { kind: 'unknown_outcome' };
    }

    if (BATCH_ENDPOINT_UNAVAILABLE_STATUSES.includes(response.status)) {
      return { kind: 'unavailable', status: response.status };
    }

    if (!response.ok) {
      return {
        kind: 'failed',
        status: response.status,
        serverMessage: response.status < 500 ? await readErrorMessage(response) : undefined,
        retryInSeconds: parseRetryAfterSeconds(response.headers.get('Retry-After')),
      };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { kind: 'unknown_outcome' };
    }
    if (!isRecord(body)) {
      return { kind: 'unknown_outcome' };
    }
    return { kind: 'completed', body: body as BatchCreateResponse };
  }

  private async fallBackEntirely(
    indexes: number[],
    fallback: GraphqlFallback,
    metadata: Record<string, unknown>,
  ): Promise<PerItemResult[]> {
    this.recordMetadata(metadata);
    return fallback(indexes);
  }

  private recordMetadata(metadata: Record<string, unknown>): void {
    Object.assign(this.options.metadata, metadata);
  }
}

function buildBatchOutcome(
  callResult: Exclude<BatchCallResult, { kind: 'unavailable' }>,
  request: BatchCreateRequest,
  indexes: number[],
  accountSlug: string | null,
): BatchOutcome {
  switch (callResult.kind) {
    case 'completed':
      return mapBatchResponse(callResult.body, request, indexes, accountSlug);
    case 'failed':
      return { results: createHttpErrorResults(callResult, indexes), invalidIndexes: [] };
    case 'unknown_outcome':
      return { results: createUnknownOutcomeResults(indexes), invalidIndexes: [] };
  }
}

function mapBatchResponse(
  response: BatchCreateResponse,
  request: BatchCreateRequest,
  indexes: number[],
  accountSlug: string | null,
): BatchOutcome {
  const results: Array<PerItemResult | undefined> = [];
  const invalidSerialNos = new Set<number>();

  for (const item of listEntries(response.createdItems)) {
    if (!isValidSerialNo(item.serialNo, indexes.length) || !isItemId(item.itemId)) {
      continue;
    }
    const itemId = String(item.itemId);
    const itemPath = nonEmptyString(item.itemPath) ?? `/boards/${request.boardId}/pulses/${itemId}`;
    results[item.serialNo] = {
      index: indexes[item.serialNo],
      message: `Item ${itemId} successfully created`,
      item_id: itemId,
      item_name: nonEmptyString(item.name) ?? request.items[item.serialNo].name,
      ...(accountSlug ? { item_url: `https://${accountSlug}.monday.com${itemPath}` } : {}),
      board_id: request.boardId,
    };
  }

  for (const item of listEntries(response.invalidItems)) {
    if (!isValidSerialNo(item.serialNo, indexes.length)) {
      continue;
    }
    const errors = listEntries(item.errors);
    const messages = errors.flatMap((error) =>
      typeof error.message === 'string' && error.message ? [error.message] : [],
    );
    const message = messages.join('; ') || 'Invalid item';
    const code = errors.find((error) => typeof error.type === 'string' && error.type)?.type;
    results[item.serialNo] = createBatchErrorResult(indexes[item.serialNo], message, code ? { code } : {});
    invalidSerialNos.add(item.serialNo);
  }

  for (const item of listEntries(response.failedItems)) {
    if (!isValidSerialNo(item.serialNo, indexes.length)) {
      continue;
    }
    const reason = nonEmptyString(item.reason);
    const code = nonEmptyString(item.code) ?? toFailedItemCode(reason);
    results[item.serialNo] = createBatchErrorResult(indexes[item.serialNo], describeFailedItem(code, reason), {
      code,
      ...(typeof item.retryable === 'boolean' ? { retryable: item.retryable } : {}),
      ...(isNonNegativeNumber(item.retryAfterMs) ? { retry_in_seconds: Math.ceil(item.retryAfterMs / 1000) } : {}),
    });
    invalidSerialNos.delete(item.serialNo);
  }

  return {
    results: indexes.map(
      (index, serialNo) =>
        results[serialNo] ??
        createBatchErrorResult(index, MISSING_BATCH_RESULT_MESSAGE, { code: 'MISSING_BATCH_RESULT' }),
    ),
    invalidIndexes: [...invalidSerialNos].map((serialNo) => indexes[serialNo]),
  };
}

function listEntries<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value.filter((entry): entry is T => isRecord(entry)) : [];
}

function isItemId(value: unknown): value is string | number {
  return (typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value));
}

function describeFailedItem(code: string, reason: string | undefined): string {
  return BATCH_FAILED_ITEM_MESSAGES[code] ?? reason ?? 'Item creation failed';
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function toFailedItemCode(reason: string | undefined): string {
  return reason && /^[A-Z][A-Z0-9_]*$/.test(reason) ? reason : BATCH_FAILED_ITEM_CODE;
}

function createHttpErrorResults(
  callResult: Extract<BatchCallResult, { kind: 'failed' }>,
  indexes: number[],
): PerItemResult[] {
  const { status, serverMessage, retryInSeconds } = callResult;
  const message = `Batch create items request failed with HTTP ${status}${serverMessage ? `: ${serverMessage}` : ''}`;
  return indexes.map((index) =>
    createBatchErrorResult(index, message, {
      code: `HTTP_${status}`,
      status_code: status,
      ...(retryInSeconds !== undefined ? { retry_in_seconds: retryInSeconds } : {}),
    }),
  );
}

function createUnknownOutcomeResults(indexes: number[]): PerItemResult[] {
  const message =
    'The batch create request did not complete, so some items may have been created. Check the board before retrying.';
  return indexes.map((index) => createBatchErrorResult(index, message, { code: 'BATCH_OUTCOME_UNKNOWN' }));
}

function createBatchErrorResult(index: number, message: string, details: Record<string, unknown>): PerItemResult {
  return {
    index,
    error: message,
    _errorEntry: { ...details, message, path: ['results', index] },
  };
}

function parseItems(items: BatchCandidateItem[]): BatchCreateItem[] | undefined {
  try {
    return items.map((item) => {
      const parsed = JSON.parse(unwrapDoubleEncodedColumnValues(item.columnValues));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid column values');
      }
      return {
        name: item.name as string,
        columnValues: parsed as Record<string, unknown>,
        groupId: item.groupId,
        parentPulseId: item.parentItemId,
        createLabelsIfMissing: item.createLabelsIfMissing,
      };
    });
  } catch {
    return undefined;
  }
}

function getCreatePath(batchItemsCount: number, graphqlItemsCount: number): string {
  if (!graphqlItemsCount) {
    return 'batch';
  }
  return batchItemsCount ? 'batch_with_graphql' : 'graphql';
}

function countInvalidTypes(outcome: BatchOutcome): Record<string, number> {
  const invalidIndexes = new Set(outcome.invalidIndexes);
  const counts: Record<string, number> = {};
  for (const result of outcome.results) {
    if (!invalidIndexes.has(result.index)) {
      continue;
    }
    const code = (result as { _errorEntry?: { code?: unknown } })._errorEntry?.code;
    const type = typeof code === 'string' ? code : 'unknown';
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return counts;
}

function mergeResults(itemCount: number, ...resultSets: PerItemResult[][]): PerItemResult[] {
  const merged: PerItemResult[] = new Array(itemCount);
  for (const results of resultSets) {
    for (const result of results) {
      merged[result.index] = result;
    }
  }
  return merged;
}

async function readErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body?.message === 'string' && body.message ? body.message : undefined;
  } catch {
    return undefined;
  }
}

function parseRetryAfterSeconds(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds;
  }
  const date = Date.parse(header);
  if (Number.isNaN(date)) {
    return undefined;
  }
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidSerialNo(serialNo: number, itemCount: number): boolean {
  return Number.isInteger(serialNo) && serialNo >= 0 && serialNo < itemCount;
}
