import { ToolOutputType, ToolType, ToolInputType } from '../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations } from './base-monday-api-tool';
import { getGraphQLSchema } from '../../../monday-graphql/queries.graphql';
import { GetGraphQlSchemaQuery } from 'src/monday-graphql/generated/graphql/graphql';
import { z } from 'zod';
import { filterByName, formatSearchMessage } from './utils/schema-search.utils';

export const getGraphQLSchemaToolSchema = {
  random_string: z.string().describe('Dummy parameter for no-parameter tools').optional(),
  operationType: z
    .enum(['read', 'write'])
    .describe('Type of operation: "read" for queries, "write" for mutations')
    .optional(),
  search: z
    .string()
    .describe(
      'Return only the queries, mutations and types whose name contains this text, for example "duplicate_board". Case and underscores are ignored.',
    )
    .optional(),
};

export class GetGraphQLSchemaTool extends BaseMondayApiTool<typeof getGraphQLSchemaToolSchema> {
  name = 'get_graphql_schema';
  type = ToolType.ALL_API;
  annotations = createMondayApiAnnotations({
    title: 'Get GraphQL Schema',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  });

  getDescription(): string {
    return 'Fetch the monday.com GraphQL schema structure including query and mutation definitions. This tool returns available query fields, mutation fields, and a list of GraphQL types in the schema. You can filter results by operation type (read/write) to focus on either queries or mutations. The full list is very large, so pass search when you know what you are looking for.';
  }

  getInputSchema(): typeof getGraphQLSchemaToolSchema {
    return getGraphQLSchemaToolSchema;
  }

  protected async executeInternal(
    input?: ToolInputType<typeof getGraphQLSchemaToolSchema>,
  ): Promise<ToolOutputType<never>> {
    try {
      const res = await this.mondayApi.request<GetGraphQlSchemaQuery>(getGraphQLSchema);
      const operationType = input?.operationType;
      const search = input?.search;

      const schemaAny = res.__schema as any;

      const queryFieldsData =
        operationType !== 'write'
          ? (res.queryType?.fields?.map((field) => ({ name: field.name, description: field.description ?? null })) ?? [])
          : undefined;

      const mutationFieldsData =
        operationType !== 'read'
          ? (res.mutationType?.fields?.map((field) => ({ name: field.name, description: field.description ?? null })) ?? [])
          : undefined;

      const typesData =
        schemaAny?.types
          ?.filter((type: any) => type.name && !type.name.startsWith('__'))
          .map((type: any) => ({ name: type.name, kind: type.kind ?? 'unknown' })) ?? [];

      const queryFields = queryFieldsData !== undefined ? filterByName(queryFieldsData, search) : undefined;
      const mutationFields = mutationFieldsData !== undefined ? filterByName(mutationFieldsData, search) : undefined;
      const types = filterByName(typesData, search);
      const matched = (queryFields?.length ?? 0) + (mutationFields?.length ?? 0) + types.length;
      const total = (queryFieldsData?.length ?? 0) + (mutationFieldsData?.length ?? 0) + typesData.length;

      return {
        content: {
          message: formatSearchMessage('GraphQL schema retrieved', search, matched, total),
          ...(queryFields !== undefined && { query_fields: queryFields }),
          ...(mutationFields !== undefined && { mutation_fields: mutationFields }),
          types,
        },
      };
    } catch (error) {
      return {
        content: `Error fetching GraphQL schema: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }
}
