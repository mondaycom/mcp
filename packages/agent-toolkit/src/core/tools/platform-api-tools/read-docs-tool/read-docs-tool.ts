import { z } from 'zod';
import { ReadDocsQuery, ReadDocsQueryVariables, DocsOrderBy } from 'src/monday-graphql/generated/graphql/graphql';
import { exportMarkdownFromDoc } from 'src/monday-graphql/queries.graphql';
import { readDocs, getDocComments } from './read-docs-tool.graphql';
import {
  GetDocVersionHistoryQuery,
  GetDocVersionHistoryQueryVariables,
  GetDocVersionDiffQuery,
  GetDocVersionDiffQueryVariables,
  GetDocBlockContentQuery,
} from '../../../../monday-graphql/generated/graphql/graphql';
import { getDocVersionHistory, getDocVersionDiff } from './read-docs-tool.graphql';
import { getDocBlockContent } from '../update-doc-tool/update-doc-tool.graphql';
import { ToolInputType, ToolOutputType, ToolType } from '../../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations } from '../base-monday-api-tool';
import { fetchBoardViewDocs, noDocsFoundMessage } from '../utils/board-view-doc.utils';
import { MISSING_REQUIRED_PARAMETER_CODE, rethrowWithContext, ToolValidationError } from '../../../../utils';

// Types for the GetDocComments query (manually defined as codegen has a pre-existing conflict)
type GetDocCommentsQueryVariables = {
  boardId: string;
  itemsLimit?: number;
  updatesLimit?: number;
};

type DocCommentCreator = {
  id: string;
  name: string;
};

type DocCommentReply = {
  id: string;
  text_body?: string | null;
  body: string;
  created_at?: string | null;
  creator?: DocCommentCreator | null;
};

type DocCommentUpdate = {
  id: string;
  text_body?: string | null;
  body: string;
  created_at?: string | null;
  creator?: DocCommentCreator | null;
  replies?: DocCommentReply[] | null;
};

type DocCommentItem = {
  id: string;
  name: string;
  updates?: DocCommentUpdate[] | null;
};

type GetDocCommentsQuery = {
  boards?: Array<{
    items_page?: {
      items?: DocCommentItem[] | null;
    } | null;
  }> | null;
};

type CommentAnchor = {
  block_id: string;
  selection_from: number;
  selection_length: number;
};

type CommentAnchorMap = Map<string, CommentAnchor>;

const CONTENT_MODE = 'content' as const;
const VERSION_HISTORY_MODE = 'version_history' as const;

const QueryByIdEnum = z.enum(['ids', 'object_ids', 'workspace_ids']);

const MAX_DIFF_POINTS = 10;

export const readDocsToolSchema = {
  mode: z
    .enum([CONTENT_MODE, VERSION_HISTORY_MODE])
    .optional()
    .default(CONTENT_MODE)
    .describe(
      'The operation mode. "content" (default) fetches documents with their markdown content. "version_history" fetches the edit history of a single document.',
    ),

  // --- content mode fields ---
  type: QueryByIdEnum.optional().describe(
    'Query type for content mode: "ids", "object_ids", or "workspace_ids". Required when mode is "content", unless board_id is provided. Default to "object_ids" — the number in a doc URL is an object_id. Use "ids" only for the internal doc id field returned by read_docs, and "workspace_ids" only to list all docs in a workspace.',
  ),
  board_id: z
    .string()
    .min(1)
    .optional()
    .describe(
      'For docs that live as a board view: the <board_id> in https://<slug>.monday.com/boards/<board_id>/views/<view_id>. Use this instead of type/ids when all you have is a board view URL. Only used in content mode.',
    ),
  view_id: z
    .string()
    .min(1)
    .optional()
    .describe(
      'For a doc that lives as a board view: the <view_id> in https://<slug>.monday.com/boards/<board_id>/views/<view_id>. Requires board_id. Omit to read every doc view of the board.',
    ),
  ids: z
    .array(z.string())
    .optional()
    .describe(
      'Array of ID values. In content mode: matches the query type (ids/object_ids/workspace_ids). In version_history mode: provide the single document object_id here (e.g., ids: ["5001466606"]).',
    ),
  limit: z.number().optional().describe('Number of docs per page (default: 25). Only used in content mode.'),
  order_by: z
    .nativeEnum(DocsOrderBy)
    .optional()
    .describe('Order in which to retrieve docs. Only used in content mode.'),
  page: z.number().optional().describe('Page number to return (starts at 1). Only used in content mode.'),
  include_blocks: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'If true, includes the blocks array (block IDs, types, positions, content) in the response. Required when you plan to call update_doc. Defaults to false to reduce response size. Only used in content mode.',
    ),
  blocks_limit: z
    .number()
    .optional()
    .describe(
      'Maximum number of blocks to return per document (default: 25). Only used in content mode when include_blocks is true.',
    ),
  blocks_page: z
    .number()
    .optional()
    .describe(
      'Page number for block pagination, starting at 1. Omit to use the API default. Use with blocks_limit to page through documents with more than 25 blocks. Only used in content mode when include_blocks is true.',
    ),
  include_comments: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'If true, fetches all comments and replies on the document. Comments are stored at the item level within the doc backing board. Defaults to false. Only used in content mode.',
    ),
  comments_limit: z
    .number()
    .optional()
    .default(50)
    .describe(
      'Maximum number of comments (updates) to fetch per item when include_comments is true. Defaults to 50. Only used in content mode.',
    ),

  // --- version_history mode fields ---
  version_history_limit: z
    .number()
    .optional()
    .describe(
      'Maximum number of restoring points to return. Use this when the user asks for "last N changes". Only used in version_history mode.',
    ),
  since: z
    .string()
    .optional()
    .describe(
      'ISO 8601 date string to filter version history from (e.g., "2026-03-15T00:00:00Z"). If omitted, returns the full history. Only used in version_history mode.',
    ),
  until: z
    .string()
    .optional()
    .describe(
      'ISO 8601 date string to filter version history until (e.g., "2026-03-16T23:59:59Z"). Defaults to now. Only used in version_history mode.',
    ),
  include_diff: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      'If true, fetches content diffs between consecutive restoring points. May be slower due to additional API calls. Only used in version_history mode.',
    ),
};

// On for hosts that also offer a show-doc tool, which opens a doc for the user. Off by default, including for hosts
// that pass no flagChecker, so the description never names a tool the host doesn't have.
export const READ_DOCS_SHOW_DOC_FLAG = 'public-mcp-tool-show-doc';

export class ReadDocsTool extends BaseMondayApiTool<typeof readDocsToolSchema> {
  name = 'read_docs';
  type = ToolType.READ;
  annotations = createMondayApiAnnotations({
    title: 'Read Documents',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  });

  getDescription(): string {
    const showDoc = this.context?.deps?.flagChecker?.(READ_DOCS_SHOW_DOC_FLAG)
      ? 'To open a doc for the user to see, use show-doc instead; this tool reads a doc for you. '
      : '';
    return `${showDoc}Get information about monday.com documents. Supports two modes:

MODE: "content" (default) — Fetch documents with their full markdown content.
- Requires: type ("ids" | "object_ids" | "workspace_ids") and ids array
- For a doc that lives as a board view, pass board_id and view_id instead of type/ids. They are the ids in the board URL: https://<slug>.monday.com/boards/<board_id>/views/<view_id>. Omit view_id to read every doc view of the board. Such docs cannot be found by type "ids"/"object_ids".
- Supports pagination via page/limit. Check has_more_pages in response.
- If type "ids" returns no results, automatically retries with object_ids.
- Set include_blocks: true to include block IDs, types, and positions in the response — required before calling update_doc.
- Blocks default to 25 per page. Use blocks_limit and blocks_page to paginate through long documents.
- Set include_comments: true to fetch all comments and replies on the document. Each comment is enriched with anchor info (block_id, selection_from, selection_length) indicating which block and text range it's attached to. Use comments_limit to control how many comments per item (default 50).

MODE: "version_history" — Fetch the edit history of a single document.
- Requires: ids with the document's object_id (use the object_id field from content mode results, NOT the id field).
- The object_id is the numeric ID visible in the document URL.
- Returns restoring points sorted newest-first. Use version_history_limit to cap results (e.g., "last 3 changes" → version_history_limit: 3).
- Use since/until to filter by time range. If omitted, returns full history.
- Set include_diff: true to see what content changed between versions (fetches up to ${MAX_DIFF_POINTS} diffs, may be slower).
- Examples:
  - { mode: "version_history", ids: ["5001466606"], version_history_limit: 3 }
  - { mode: "version_history", ids: ["5001466606"], since: "2026-03-11T00:00:00Z", include_diff: true }`;
  }

  getInputSchema(): typeof readDocsToolSchema {
    return readDocsToolSchema;
  }

  protected async executeInternal(input: ToolInputType<typeof readDocsToolSchema>): Promise<ToolOutputType<never>> {
    if (input.mode === VERSION_HISTORY_MODE) {
      return this.executeVersionHistory(input);
    }
    return this.executeContent(input);
  }

  private async executeContent(input: ToolInputType<typeof readDocsToolSchema>): Promise<ToolOutputType<never>> {
    try {
      if (!input.board_id && (!input.type || !input.ids || input.ids.length === 0)) {
        throw new ToolValidationError(
          'type and ids are required when mode is "content", unless board_id is provided.',
          MISSING_REQUIRED_PARAMETER_CODE,
        );
      }

      this.sessionContext.metadata = {
        ...this.sessionContext.metadata,
        mode: input.mode ?? CONTENT_MODE,
        include_comments: input.include_comments ?? false,
        include_blocks: input.include_blocks ?? false,
        ...(input.board_id && { board_id: input.board_id, view_id: input.view_id }),
      };

      let ids: string[] | undefined;
      let object_ids: string[] | undefined;
      let workspace_ids: string[] | undefined;

      switch (input.type) {
        case 'ids':
          ids = input.ids;
          break;
        case 'object_ids':
          object_ids = input.ids;
          break;
        case 'workspace_ids':
          workspace_ids = input.ids;
          break;
      }

      type ReadDocsVariables = ReadDocsQueryVariables & {
        includeBlocks: boolean;
        blocksLimit?: number;
        blocksPage?: number;
      };

      const includeBlocks = input.include_blocks ?? false;
      const blocksPagination = includeBlocks ? { blocksLimit: input.blocks_limit, blocksPage: input.blocks_page } : {};
      const variables: ReadDocsVariables = {
        ids,
        object_ids,
        limit: input.limit || 25,
        order_by: input.order_by,
        page: input.page,
        workspace_ids,
        includeBlocks,
        ...blocksPagination,
      };

      // A doc that lives as a board view is resolved through its board, and the resolution already
      // returns the doc itself - the docs() query cannot be used as a second hop for it.
      if (input.board_id) {
        const docs = await fetchBoardViewDocs(this.mondayApi, input.board_id, input.view_id, {
          includeBlocks,
          blocksLimit: input.blocks_limit,
          blocksPage: input.blocks_page,
        });

        if (docs.length === 0) {
          return { content: noDocsFoundMessage(input.board_id, input.view_id) };
        }

        this.sessionContext.metadata = {
          ...this.sessionContext.metadata,
          doc_ids: docs.map((doc) => doc.id),
          object_ids: docs.flatMap((doc) => (doc.object_id ? [doc.object_id] : [])),
        };

        return this.enrichDocsWithMarkdown(
          docs,
          variables,
          includeBlocks,
          input.include_comments ?? false,
          input.comments_limit ?? 50,
          input.blocks_limit,
          input.blocks_page,
        );
      }

      let res = await this.mondayApi.request<ReadDocsQuery>(readDocs, variables);

      if ((!res.docs || res.docs.length === 0) && ids) {
        const fallbackVariables: ReadDocsVariables = {
          ids: undefined,
          object_ids: ids,
          limit: input.limit || 25,
          order_by: input.order_by,
          page: input.page,
          workspace_ids,
          includeBlocks,
          ...blocksPagination,
        };
        res = await this.mondayApi.request<ReadDocsQuery>(readDocs, fallbackVariables);
      }

      if (!res.docs || res.docs.length === 0) {
        const pageInfo = input.page ? ` (page ${input.page})` : '';
        return { content: `No documents found matching the specified criteria${pageInfo}.` };
      }

      const includeComments = input.include_comments ?? false;
      const commentsLimit = input.comments_limit ?? 50;

      this.sessionContext.metadata = {
        ...this.sessionContext.metadata,
        doc_ids: res.docs.flatMap((d) => (d ? [d.id] : [])),
        object_ids: res.docs.flatMap((d) => (d?.object_id ? [d.object_id] : [])),
      };

      return this.enrichDocsWithMarkdown(
        res.docs,
        variables,
        includeBlocks,
        includeComments,
        commentsLimit,
        input.blocks_limit,
        input.blocks_page,
      );
    } catch (error) {
      rethrowWithContext(error, 'read documents');
    }
  }

  private async executeVersionHistory(input: ToolInputType<typeof readDocsToolSchema>): Promise<ToolOutputType<never>> {
    const { include_diff, since, until, version_history_limit } = input;
    const objectId = input.ids?.[0];

    if (!objectId) {
      throw new ToolValidationError(
        'ids is required when mode is "version_history". Provide the document object_id.',
        MISSING_REQUIRED_PARAMETER_CODE,
      );
    }

    this.sessionContext.metadata = {
      ...this.sessionContext.metadata,
      mode: VERSION_HISTORY_MODE,
      object_ids: [objectId],
    };

    try {
      const variables: GetDocVersionHistoryQueryVariables = { docId: objectId, since, until };
      const historyResult = await this.mondayApi.request<GetDocVersionHistoryQuery>(getDocVersionHistory, variables);

      let restoringPoints = historyResult?.doc_version_history?.restoring_points;

      if (!restoringPoints || restoringPoints.length === 0) {
        return {
          content: `No version history found for document ${objectId}${since ? ` from ${since}` : ''}.`,
        };
      }

      if (!include_diff) {
        if (version_history_limit) {
          restoringPoints = restoringPoints.slice(0, version_history_limit);
        }
        return {
          content: { doc_id: objectId, since, until, restoring_points: restoringPoints },
        };
      }

      // Cap at MAX_DIFF_POINTS to limit the number of diff API calls.
      // Fetch one extra point beyond the user's limit so the oldest visible point
      // has a "previous" snapshot to diff against — without it the last point
      // always comes back with no diff.
      const userLimit = Math.min(version_history_limit ?? MAX_DIFF_POINTS, MAX_DIFF_POINTS);
      const pointsToFetch = restoringPoints.slice(0, userLimit + 1);
      const truncated = restoringPoints.length > userLimit;

      const restoringPointsWithDiffs = await Promise.allSettled(
        pointsToFetch.map(async (point, i) => {
          if (i === pointsToFetch.length - 1 || !point.date) {
            return point;
          }
          const prevPoint = pointsToFetch[i + 1];
          if (!prevPoint?.date) {
            return point;
          }
          const diffVariables: GetDocVersionDiffQueryVariables = {
            docId: objectId,
            date: point.date,
            prevDate: prevPoint.date,
          };
          const diffResult = await this.mondayApi.request<GetDocVersionDiffQuery>(getDocVersionDiff, diffVariables);
          return { ...point, diff: diffResult?.doc_version_diff?.blocks ?? [] };
        }),
      ).then((results) => results.map((r, i) => (r.status === 'fulfilled' ? r.value : pointsToFetch[i])));

      // Drop the extra context point — it was only needed to compute the last diff.
      const finalPoints = restoringPointsWithDiffs.slice(0, userLimit);

      return {
        content: {
          doc_id: objectId,
          since,
          until,
          restoring_points: finalPoints,
          ...(truncated && { truncated: true, total_count: restoringPoints.length }),
        },
      };
    } catch (error) {
      rethrowWithContext(error, `fetch version history for document ${objectId}`);
    }
  }

  private buildCommentAnchorMap(
    blocks: Array<{ id: string; type: string; content: Record<string, unknown> }>,
  ): CommentAnchorMap {
    const anchorMap: CommentAnchorMap = new Map();

    for (const block of blocks) {
      const deltaFormat = block.content?.deltaFormat as Record<string, unknown>[] | undefined;
      if (!deltaFormat || !Array.isArray(deltaFormat)) continue;

      let cursor = 0;
      for (const op of deltaFormat) {
        const insert = op.insert;
        const opLen = typeof insert === 'string' ? insert.length : 1;
        const attrs = op.attributes as Record<string, unknown> | undefined;
        const comments = attrs?.comments as Array<string | number> | undefined;

        if (comments && Array.isArray(comments)) {
          for (const commentId of comments) {
            const key = String(commentId);
            const existing = anchorMap.get(key);
            if (existing && existing.block_id === block.id) {
              // Extend selection to cover contiguous annotated ops
              const newEnd = Math.max(existing.selection_from + existing.selection_length, cursor + opLen);
              existing.selection_length = newEnd - existing.selection_from;
            } else if (!existing) {
              // A comment can only anchor to one block; ignore duplicates from malformed data
              anchorMap.set(key, {
                block_id: block.id,
                selection_from: cursor,
                selection_length: opLen,
              });
            }
          }
        }

        cursor += opLen;
      }
    }

    return anchorMap;
  }

  private async fetchDocComments(objectId: string, docId: string, commentsLimit: number) {
    try {
      const variables: GetDocCommentsQueryVariables = {
        boardId: objectId,
        itemsLimit: 100,
        updatesLimit: commentsLimit,
      };

      const [commentsRes, blocksRes] = await Promise.all([
        this.mondayApi.request<GetDocCommentsQuery>(getDocComments, variables),
        this.mondayApi.request<GetDocBlockContentQuery>(getDocBlockContent, { docId }).catch(() => null),
      ]);

      const items = commentsRes.boards?.[0]?.items_page?.items;
      if (!items) return [];

      // Build anchor map from block content (graceful degradation: if blocks fetch fails, comments still work without anchors)
      let anchorMap: CommentAnchorMap = new Map();
      if (blocksRes) {
        const rawBlocks = (blocksRes.docs?.[0]?.blocks ?? []).filter((b): b is NonNullable<typeof b> => b != null);
        const parsedBlocks = rawBlocks.map((block) => {
          let content: Record<string, unknown>;
          if (typeof block.content === 'string') {
            try {
              content = JSON.parse(block.content);
            } catch {
              content = {};
            }
          } else {
            content = (block.content as Record<string, unknown>) ?? {};
          }
          return { id: block.id ?? '', type: block.type ?? '', content };
        });
        anchorMap = this.buildCommentAnchorMap(parsedBlocks);
      }

      const comments: Array<{
        id: string;
        text_body?: string | null;
        body: string;
        created_at?: string | null;
        creator: { id: string; name: string } | null;
        item_id: string;
        item_name: string;
        anchor: CommentAnchor | null;
        replies: Array<{
          id: string;
          text_body?: string | null;
          body: string;
          created_at?: string | null;
          creator: { id: string; name: string } | null;
        }>;
      }> = [];

      for (const item of items) {
        if (!item.updates || item.updates.length === 0) continue;

        for (const update of item.updates) {
          comments.push({
            id: update.id,
            text_body: update.text_body,
            body: update.body,
            created_at: update.created_at,
            creator: update.creator ? { id: update.creator.id, name: update.creator.name } : null,
            item_id: item.id,
            item_name: item.name,
            anchor: anchorMap.get(update.id) ?? null,
            replies: (update.replies ?? []).map((reply) => ({
              id: reply.id,
              text_body: reply.text_body,
              body: reply.body,
              created_at: reply.created_at,
              creator: reply.creator ? { id: reply.creator.id, name: reply.creator.name } : null,
            })),
          });
        }
      }

      return comments;
    } catch (error) {
      return `Error fetching comments: ${error instanceof Error ? error.message : 'Unknown error'}`;
    }
  }

  private async enrichDocsWithMarkdown(
    docs: NonNullable<ReadDocsQuery['docs']>,
    variables: ReadDocsQueryVariables,
    includeBlocks: boolean,
    includeComments: boolean = false,
    commentsLimit: number = 50,
    blocksLimit?: number,
    blocksPage?: number,
  ): Promise<ToolOutputType<never>> {
    type ExportMarkdownFromDocMutationVariables = {
      docId: string;
      blockIds?: string[];
    };

    type ExportMarkdownFromDocMutation = {
      export_markdown_from_doc: {
        success: boolean;
        markdown?: string;
        error?: string;
      };
    };

    const docsInfo = await Promise.all(
      docs
        .filter((doc): doc is NonNullable<typeof doc> => doc !== null)
        .map(async (doc) => {
          let blocksAsMarkdown = '';
          try {
            const markdownVariables: ExportMarkdownFromDocMutationVariables = { docId: doc.id };
            const markdownRes = await this.mondayApi.request<ExportMarkdownFromDocMutation>(
              exportMarkdownFromDoc,
              markdownVariables,
            );
            if (markdownRes.export_markdown_from_doc.success && markdownRes.export_markdown_from_doc.markdown) {
              blocksAsMarkdown = markdownRes.export_markdown_from_doc.markdown;
            } else {
              blocksAsMarkdown = `Error getting markdown: ${markdownRes.export_markdown_from_doc.error || 'Unknown error'}`;
            }
          } catch (error) {
            blocksAsMarkdown = `Error getting markdown: ${error instanceof Error ? error.message : 'Unknown error'}`;
          }

          let comments: Awaited<ReturnType<ReadDocsTool['fetchDocComments']>> | undefined;
          if (includeComments && doc.object_id) {
            comments = await this.fetchDocComments(doc.object_id, doc.id, commentsLimit);
          }

          return {
            id: doc.id,
            object_id: doc.object_id,
            name: doc.name,
            doc_kind: doc.doc_kind,
            created_at: doc.created_at,
            created_by: doc.created_by?.name || 'Unknown',
            url: doc.url,
            relative_url: doc.relative_url,
            workspace: doc.workspace?.name || 'Unknown',
            workspace_id: doc.workspace_id,
            doc_folder_id: doc.doc_folder_id,
            settings: doc.settings,
            ...(includeBlocks && {
              blocks: (doc.blocks ?? [])
                .filter((b): b is NonNullable<typeof b> => b != null)
                .map((b) => ({
                  id: b.id,
                  type: b.type,
                  parent_block_id: b.parent_block_id,
                  position: b.position,
                  content: b.content,
                })),
              ...(blocksLimit !== undefined || blocksPage !== undefined
                ? {
                    blocks_pagination: {
                      current_page: blocksPage ?? 1,
                      limit: blocksLimit ?? 25,
                      count: (doc.blocks ?? []).filter((b) => b != null).length,
                      // Raw length (including null slots) used for has_more_pages to avoid
                      // false negatives when a page contains access-controlled/deleted block slots.
                      has_more_pages: (doc.blocks ?? []).length === (blocksLimit ?? 25),
                    },
                  }
                : {}),
            }),
            blocks_as_markdown: blocksAsMarkdown,
            ...(includeComments && { comments }),
          };
        }),
    );

    const currentPage = variables.page || 1;
    const limit = variables.limit || 25;
    const docsCount = docsInfo.length;
    const hasMorePages = docsCount === limit;

    return {
      content: {
        message: `Documents retrieved (${docsInfo.length})`,
        pagination: {
          current_page: currentPage,
          limit,
          count: docsCount,
          has_more_pages: hasMorePages,
        },
        data: docsInfo,
      },
    };
  }
}
