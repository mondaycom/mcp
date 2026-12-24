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

  it('returns only matching names, together with operationType write', async () => {
    expect(await run({ operationType: 'write', search: 'duplicate_board' })).toEqual({
      message: 'GraphQL schema retrieved: 2 of 4 names match "duplicate_board"',
      mutation_fields: [{ name: 'duplicate_board', description: null }],
      types: [{ name: 'DuplicateBoardType', kind: 'ENUM' }],
    });
  });

  it('returns only matching names, together with operationType read', async () => {
    expect(await run({ operationType: 'read', search: 'board' })).toEqual({
      message: 'GraphQL schema retrieved: 3 of 4 names match "board"',
      query_fields: [{ name: 'boards', description: null }],
      types: [
        { name: 'Board', kind: 'OBJECT' },
        { name: 'DuplicateBoardType', kind: 'ENUM' },
      ],
    });
  });

  it('says when nothing matches and suggests a shorter keyword', async () => {
    expect(await run({ operationType: 'write', search: 'webhook' })).toEqual({
      message:
        'GraphQL schema retrieved: 0 of 4 names match "webhook". Try a shorter keyword (e.g. "item" or "board").',
      mutation_fields: [],
      types: [],
    });
  });

  it.each(['*', '___'])('returns no matches for non-alphanumeric search %s', async (search) => {
    expect(await run({ operationType: 'write', search })).toEqual({
      message: `GraphQL schema retrieved: 0 of 4 names match "${search}". Try a shorter keyword (e.g. "item" or "board").`,
      mutation_fields: [],
      types: [],
    });
  });
});
