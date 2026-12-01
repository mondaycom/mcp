import { ToolOutputType, ToolType } from '../../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations } from '../base-monday-api-tool';
import { getUserContextQuery } from './user-context.graphql.dev';
import { getFavoriteDetailsQuery } from './user-context.graphql';
import { GetUserContextQuery } from '../../../../monday-graphql/generated/graphql.dev/graphql';
import { GetFavoriteDetailsQuery, GraphqlMondayObject } from '../../../../monday-graphql/generated/graphql/graphql';
import { Favorite, RelevantBoard, RelevantDoc, RelevantPerson } from './user-context-tool.types';
import { TYPE_TO_QUERY_VAR, TYPE_TO_RESPONSE_KEY } from './user-context-tool.consts';
import { GraphQLErrorResponse } from '../../../../utils/graphql-error.types';
import {
  GetNotetakerStatusQuery,
  getNotetakerStatusQuery,
  NOTETAKER_STATUS_API_VERSION,
  NOTETAKER_STATUS_TIMEOUT_MS,
  NotetakerStatus,
} from './user-context-notetaker';

export class UserContextTool extends BaseMondayApiTool<undefined> {
  name = 'get_user_context';
  type = ToolType.READ;
  annotations = createMondayApiAnnotations({
    title: 'Get User Context',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  });

  getDescription(): string {
    return `Fetch current user information, account information, and their relevant items (boards, docs, folders, workspaces, dashboards).

    Use this tool to:
    - Get context about who the current user is (id, name, title)
    - Get account info: plan tier, active member count, trial status, and active products
    - Get the number of active members in the account (returns active_members_count)
    - Discover user's favorite boards, folders, workspaces, and dashboards
    - Get user's most relevant boards based on visit frequency and recency
    - Get user's most relevant docs based on load frequency and recency
    - Get user's most relevant people based on interaction frequency and recency
    - Get the user's monday Notetaker setup status and auto-join settings (notetaker.status, notetaker.auto_join). Use it when the user asks to set up monday Notetaker, connect their calendar to Notetaker, turn auto-join on or off, stop Notetaker joining their meetings, or change which meetings it joins. Follow notetaker.instructions, which says what to do next, including how to change auto-join
    - Reduce the need for search requests by knowing user's commonly accessed items
    `;
  }

  getInputSchema(): undefined {
    return undefined;
  }

  protected async executeInternal(): Promise<ToolOutputType<never>> {
    const { me, favorites, intelligence } = await this.fetchUserContext();

    if (!me) {
      return {
        content: 'AUTHENTICATION_ERROR: Unable to fetch current user. Verify API token and user permissions.',
      };
    }

    const [enrichedFavorites, notetaker] = await Promise.all([
      this.fetchFavorites(favorites || []),
      this.fetchNotetakerStatus(),
    ]);
    const relevantBoards = this.extractRelevantBoards(intelligence);
    const relevantDocs = this.extractRelevantDocs(intelligence);
    const relevantPeople = this.extractRelevantPeople(intelligence);

    const { account, ...user } = me;
    const accountContext = account
      ? {
          tier: account.tier,
          active_members_count: account.active_members_count,
          is_during_trial: account.is_during_trial,
          products: account.products?.filter(Boolean).map((p) => ({ kind: p!.kind, tier: p!.tier })) ?? [],
        }
      : null;

    const output = {
      user,
      account: accountContext,
      favorites: enrichedFavorites,
      relevantBoards,
      relevantDocs,
      relevantPeople,
      ...(notetaker && { notetaker }),
    };
    return { content: { message: 'User context', ...output } };
  }

  /**
   * intelligence entries (relevant boards, docs, people) can point at items the API no longer resolves (deleted,
   * moved). GraphQL then returns the full data with NOT_FOUND errors under intelligence, and the client throws. Those
   * entries are optional enrichment, so keep the partial data when every error is a NOT_FOUND under intelligence.
   * Anything else (a timeout, a permission error, an error outside intelligence) still fails the tool.
   */
  private async fetchUserContext(): Promise<GetUserContextQuery> {
    try {
      return await this.mondayApi.request<GetUserContextQuery>(getUserContextQuery, {}, { versionOverride: 'dev' });
    } catch (error) {
      const response = (error as GraphQLErrorResponse)?.response;
      const data = response?.data as GetUserContextQuery | undefined;
      const errors = response?.errors ?? [];
      const onlyUnresolvedIntelligence =
        errors.length > 0 && errors.every((e) => e.path?.[0] === 'intelligence' && e.extensions?.code === 'NOT_FOUND');
      if (!data?.me || !onlyUnresolvedIntelligence) {
        throw error;
      }
      this.context?.deps?.logger?.warn(
        { errorCount: errors.length, paths: [...new Set(errors.map((e) => e.path?.slice(0, 2).join('.')))] },
        'get_user_context: using partial data, dropped unresolved intelligence entries',
      );
      return data;
    }
  }

  private async fetchFavorites(favorites: NonNullable<GetUserContextQuery['favorites']>): Promise<Favorite[]> {
    const idsByType = this.groupByType(favorites);
    const types = Object.keys(idsByType) as GraphqlMondayObject[];

    if (types.length === 0) {
      return [];
    }

    const queryVariables: Record<string, string[]> = {};
    for (const type of types) {
      queryVariables[TYPE_TO_QUERY_VAR[type]] = idsByType[type]!;
    }

    const response = await this.mondayApi.request<GetFavoriteDetailsQuery>(getFavoriteDetailsQuery, queryVariables);

    const result: Favorite[] = [];
    for (const type of types) {
      const responseKey = TYPE_TO_RESPONSE_KEY[type];

      for (const item of response[responseKey] ?? []) {
        if (item?.id) {
          result.push({ id: item.id, name: item.name, type });
        }
      }
    }

    return result;
  }

  /**
   * Optional block: omitted on any failure (timeout, error, field not in the API version yet, feature off for the
   * account) so the rest of the user context is unaffected.
   */
  private async fetchNotetakerStatus(): Promise<NotetakerStatus | null> {
    try {
      const response = await this.mondayApi.request<GetNotetakerStatusQuery>(
        getNotetakerStatusQuery,
        {},
        { versionOverride: NOTETAKER_STATUS_API_VERSION, timeout: NOTETAKER_STATUS_TIMEOUT_MS },
      );
      return response?.notetaker?.settings ?? null;
    } catch {
      return null;
    }
  }

  private extractRelevantBoards(intelligence: GetUserContextQuery['intelligence']): RelevantBoard[] {
    if (!intelligence?.relevant_boards) {
      return [];
    }

    const result: RelevantBoard[] = [];

    for (const rb of intelligence.relevant_boards) {
      if (rb?.id && rb?.board?.name) {
        result.push({ id: rb.id, name: rb.board.name });
      }
    }

    return result;
  }

  private extractRelevantDocs(intelligence: GetUserContextQuery['intelligence']): RelevantDoc[] {
    if (!intelligence?.relevant_docs) {
      return [];
    }

    const result: RelevantDoc[] = [];

    for (const rd of intelligence.relevant_docs) {
      if (rd?.id && rd?.document?.name) {
        result.push({ id: rd.id, name: rd.document.name, objectId: rd.object_id });
      }
    }

    return result;
  }

  private extractRelevantPeople(intelligence: GetUserContextQuery['intelligence']): RelevantPerson[] {
    if (!intelligence?.relevant_people) {
      return [];
    }

    const result: RelevantPerson[] = [];

    for (const rp of intelligence.relevant_people) {
      if (rp?.id && rp?.user?.name) {
        result.push({ id: rp.id, name: rp.user.name });
      }
    }

    return result;
  }

  private groupByType(
    favorites: NonNullable<GetUserContextQuery['favorites']>,
  ): Partial<Record<GraphqlMondayObject, string[]>> {
    const result: Partial<Record<GraphqlMondayObject, string[]>> = {};

    for (const favorite of favorites) {
      const obj = favorite?.object;
      if (obj?.id && obj?.type) {
        (result[obj.type] ??= []).push(obj.id);
      }
    }

    return result;
  }
}
