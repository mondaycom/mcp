import { createMockApiClient } from './test-utils/mock-api-client';
import { GetGraphQLSchemaTool } from './get-graphql-schema-tool';

const schema = {
  __schema: {
    types: [
      { name: 'Board', kind: 'OBJECT' },
      { name: 'DuplicateBoardType', kind: 'ENUM' },
      { name: '__Type', kind: 'OBJECT' },
    ],
  },
  queryType: { fields: [{ name: 'boards' }, { name: 'users' }] },
  mutationType: { fields: [{ name: 'create_board' }, { name: 'duplicate_board' }] },
};

describe('GetGraphQLSchemaTool', () => {
  const run = async (input: { operationType?: 'read' | 'write'; search?: string }) => {
    const mocks = createMockApiClient();
    mocks.setResponse(schema);
    return (await new GetGraphQLSchemaTool(mocks.mockApiClient).execute(input)).content;
  };

  it('returns everything without search', async () => {
    expect(await run({})).toEqual({
      message: 'GraphQL schema retrieved',
      query_fields: [
        { name: 'boards', description: null },
        { name: 'users', description: null },
      ],
      mutation_fields: [
        { name: 'create_board', description: null },
        { name: 'duplicate_board', description: null },
      ],
      types: [
        { name: 'Board', kind: 'OBJECT' },
        { name: 'DuplicateBoardType', kind: 'ENUM' },
      ],
    });
  });

  it('returns only matching names, together with operationType', async () => {
    expect(await run({ operationType: 'write', search: 'duplicate_board' })).toEqual({
      message: 'GraphQL schema retrieved: only names matching "duplicate_board"',
      mutation_fields: [{ name: 'duplicate_board', description: null }],
      types: [{ name: 'DuplicateBoardType', kind: 'ENUM' }],
    });
  });
});
