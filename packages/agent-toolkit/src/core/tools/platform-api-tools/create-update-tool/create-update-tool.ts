import { z } from 'zod';
import {
  CreateUpdateMutation,
  CreateUpdateMutationVariables,
  GetItemUpdateReplyIdsQuery,
  MentionType,
  UpdateMention,
} from '../../../../monday-graphql/generated/graphql/graphql';
import { createUpdate, getItemUpdateReplyIds } from './create-update.graphql';
import { GraphQLErrorResponse } from '../../../../utils/graphql-error.types';
import { ToolInputType, ToolOutputType, ToolType } from '../../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations } from '../base-monday-api-tool';
import { rethrowWithContext } from '../../../../utils';

export const mentionSchema = z.object({
  id: z.string().describe('The ID of the entity to mention'),
  type: z
    .nativeEnum(MentionType)
    .describe('The type of mention: User, Team, Board, or Project. Mention an AI agent as User, not Agent'),
});

export const mentionsListSchema = z.array(mentionSchema);

export const createUpdateToolSchema = {
  itemId: z.number().describe('The id of the item to which the update will be added'),
  body: z
    .string()
    .describe(
      'The update text to be created. Do not use @ to mention users, use the mentionsList field instead. use html tags to format the text, dont use markdown.',
    ),
  mentionsList: z
    .string()
    .optional()
    .describe(
      'Optional JSON array of mentions in the format: [{"id": "123", "type": "User"}, {"id": "456", "type": "Team"}]. Valid types are: User, Team, Board, Project. To mention an AI agent, use type User with the agent\'s user id from list_users_and_teams. Type Agent adds no mention',
    ),
  parentId: z
    .number()
    .optional()
    .describe(
      'The ID of the update to reply to. Use this parameter when you want to reply on an existing update leave it empty if you want to create a new update. Replies cannot be nested: if this is the ID of a reply, the reply is posted on its parent update instead.',
    ),
};

export class CreateUpdateTool extends BaseMondayApiTool<typeof createUpdateToolSchema> {
  name = 'create_update';
  type = ToolType.WRITE;
  annotations = createMondayApiAnnotations({
    title: 'Create Update',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
  });

  getDescription(): string {
    return 'Create a new update (comment/post) on a monday.com item. Updates can be used to add comments, notes, or discussions to items. You can optionally mention users, teams, or boards in the update. You can also reply to an existing update by using the parentId parameter. To post on more than one item, call create_updates once instead of calling this tool for each item.';
  }

  getInputSchema(): typeof createUpdateToolSchema {
    return createUpdateToolSchema;
  }

  protected async executeInternal(input: ToolInputType<typeof createUpdateToolSchema>): Promise<ToolOutputType<never>> {
    let parsedMentionsList: Array<UpdateMention> | undefined;

    if (input.mentionsList) {
      try {
        const parsedJson = JSON.parse(input.mentionsList);
        const validationResult = mentionsListSchema.safeParse(parsedJson);

        if (!validationResult.success) {
          throw new Error(`Invalid mentionsList format: ${validationResult.error.message}`);
        }

        parsedMentionsList = validationResult.data;
      } catch (error) {
        throw new Error(`Invalid mentionsList JSON format: ${(error as Error).message}`);
      }
    }

    try {
      const variables: CreateUpdateMutationVariables = {
        itemId: input.itemId.toString(),
        body: input.body,
        mentionsList: parsedMentionsList,
        parentId: input.parentId?.toString(),
      };

      const res = await this.createUpdate(variables);

      if (!res.create_update?.id) {
        throw new Error('Failed to create update: no update created');
      }

      return {
        content: { message: `Update ${res.create_update.id} created on item ${input.itemId}`, update_id: res.create_update.id, item_id: input.itemId, item_name: res.create_update.item?.name, item_url: res.create_update.item?.url },
      };
    } catch (error) {
      rethrowWithContext(error, 'create update');
    }
  }

  private async createUpdate(variables: CreateUpdateMutationVariables): Promise<CreateUpdateMutation> {
    try {
      return await this.mondayApi.request<CreateUpdateMutation>(createUpdate, variables);
    } catch (error) {
      if (!variables.parentId || !isReplyToReplyError(error)) {
        throw error;
      }
      const parentUpdateId = await this.findParentUpdateId(variables.itemId, variables.parentId);
      if (!parentUpdateId) {
        throw error;
      }
      return this.mondayApi.request<CreateUpdateMutation>(createUpdate, { ...variables, parentId: parentUpdateId });
    }
  }

  private async findParentUpdateId(itemId: string, replyId: string): Promise<string | undefined> {
    const res = await this.mondayApi.request<GetItemUpdateReplyIdsQuery>(getItemUpdateReplyIds, { itemId });
    return res.items?.[0]?.updates?.find((update) => update.replies?.some((reply) => reply.id === replyId))?.id;
  }
}

function isReplyToReplyError(error: unknown): boolean {
  return !!(error as GraphQLErrorResponse)?.response?.errors?.some(
    (e) => e.extensions?.code === 'REPLY_TO_REPLY_NOT_ALLOWED',
  );
}
