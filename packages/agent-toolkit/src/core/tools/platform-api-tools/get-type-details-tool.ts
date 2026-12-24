import { z } from 'zod';
import { GetTypeDetailsQuery } from 'src/monday-graphql/generated/graphql/graphql';
import { generateTypeDetailsQuery } from '../../../monday-graphql/queries.graphql';
import { ToolInputType, ToolOutputType, ToolType } from '../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations, MondayApiToolContext } from './base-monday-api-tool';
import { ApiClient } from '@mondaydotcomorg/api';
import { withPublicSchemaHeader } from './utils/api-client.utils';
import { filterByName, formatSearchMessage } from './utils/schema-search.utils';

export const getTypeDetailsToolSchema = {
  typeName: z.string().describe('The name of the GraphQL type to get details for'),
  search: z
    .string()
    .describe(
      'Return only the fields, input fields and enum values whose name contains this text, for example "duplicate_board". Case and underscores are ignored. Pass this when typeName is Query or Mutation. If you do not know the operation name yet, call get_graphql_schema with search first.',
    )
    .optional(),
};

export class GetTypeDetailsTool extends BaseMondayApiTool<typeof getTypeDetailsToolSchema> {
  name = 'get_type_details';
  type = ToolType.ALL_API;
  annotations = createMondayApiAnnotations({
    title: 'Get Type Details',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  });

  constructor(mondayApi: ApiClient | (() => ApiClient), context?: MondayApiToolContext) {
    super(typeof mondayApi === 'function' ? () => withPublicSchemaHeader(mondayApi()) : withPublicSchemaHeader(mondayApi), context);
  }

  getDescription(): string {
    return 'Get detailed information about a specific GraphQL type from the monday.com API schema, including its fields, input fields, and enum values. Call this with a known type name to confirm its exact fields, arguments, and enum values before referencing that type in an operation for all_monday_api, all_api_read, or all_api_write, so the fields and arguments you send actually exist. Query and Mutation have hundreds of fields, so for those pass search with the operation name you need (or call get_graphql_schema with search first to find it).';
  }

  getInputSchema(): typeof getTypeDetailsToolSchema {
    return getTypeDetailsToolSchema;
  }

  protected async executeInternal(
    input: ToolInputType<typeof getTypeDetailsToolSchema>,
  ): Promise<ToolOutputType<never>> {
    try {
      if (!input.typeName) {
        return {
          content: 'Error: typeName is required. Please provide a valid GraphQL type name.',
        };
      }

      // Generate query with hardcoded type name - it cant be a variable due to a bug in the API so must be generated string.
      const query = generateTypeDetailsQuery(input.typeName);

      const res = await this.mondayApi.request<GetTypeDetailsQuery>(query);

      if (!res.__type) {
        return {
          content: `Type '${input.typeName}' not found in the GraphQL schema. Please check the type name and try again.`,
        };
      }

      const allFields = res.__type.fields ?? [];
      const allInputFields = res.__type.inputFields ?? [];
      const allEnumValues = res.__type.enumValues ?? [];
      const fields = filterByName(allFields, input.search);
      const inputFields = filterByName(allInputFields, input.search);
      const enumValues = filterByName(allEnumValues, input.search);
      const matched = fields.length + inputFields.length + enumValues.length;
      const total = allFields.length + allInputFields.length + allEnumValues.length;

      return {
        content: {
          message: formatSearchMessage('Type details retrieved', input.search, matched, total),
          data: {
            name: res.__type.name,
            kind: res.__type.kind,
            description: res.__type.description ?? null,
            fields,
            inputFields,
            interfaces: res.__type.interfaces ?? [],
            enumValues,
            possibleTypes: res.__type.possibleTypes ?? [],
          },
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const isJsonError = errorMessage.includes('JSON');

      return {
        content: `Error fetching type details: ${errorMessage}${
          isJsonError
            ? '\n\nThis could be because the type name is incorrect or the GraphQL query format is invalid. Please check the type name and try again.'
            : ''
        }`,
      };
    }
  }
}

