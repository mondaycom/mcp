import { createMockApiClient } from './test-utils/mock-api-client';
import { GetTypeDetailsTool } from './get-type-details-tool';

const field = (name: string) => ({ name, description: null, args: [{ name: 'board_id' }] });

const mutationType = {
  name: 'Mutation',
  kind: 'OBJECT',
  fields: [field('create_board'), field('duplicate_board'), field('duplicate_group')],
};

describe('GetTypeDetailsTool', () => {
  const run = async (type: object, input: { typeName: string; search?: string }) => {
    const mocks = createMockApiClient();
    mocks.setResponse({ __type: type });
    const result = await new GetTypeDetailsTool(mocks.mockApiClient).execute(input);
    return result.content as { message: string; data: Record<string, { name: string }[]> };
  };

  it('returns every field without search', async () => {
    const { message, data } = await run(mutationType, { typeName: 'Mutation' });

    expect(message).toBe('Type details retrieved');
    expect(data.fields).toEqual(mutationType.fields);
  });

  it.each(['duplicate_board', 'duplicateBoard', 'Duplicate Board'])(
    'returns only the field matching %s',
    async (search) => {
      const { message, data } = await run(mutationType, { typeName: 'Mutation', search });

      expect(message).toBe(`Type details retrieved: 1 of 3 names match "${search}"`);
      expect(data.fields).toEqual([field('duplicate_board')]);
    },
  );

  it('filters input fields and enum values', async () => {
    const input = await run(
      { name: 'BoardInput', kind: 'INPUT_OBJECT', inputFields: [{ name: 'board_id' }, { name: 'title' }] },
      { typeName: 'BoardInput', search: 'title' },
    );
    const enumType = await run(
      { name: 'BoardKind', kind: 'ENUM', enumValues: [{ name: 'public' }, { name: 'private' }] },
      { typeName: 'BoardKind', search: 'private' },
    );

    expect(input.data.inputFields).toEqual([{ name: 'title' }]);
    expect(enumType.data.enumValues).toEqual([{ name: 'private' }]);
  });

  it('says when nothing matches and suggests a shorter keyword', async () => {
    const { message, data } = await run(mutationType, { typeName: 'Mutation', search: 'webhook' });

    expect(message).toBe(
      'Type details retrieved: 0 of 3 names match "webhook". Try a shorter keyword (e.g. "item" or "board").',
    );
    expect(data.fields).toEqual([]);
  });

  it.each(['*', '___'])('returns no matches for non-alphanumeric search %s', async (search) => {
    const { message, data } = await run(mutationType, { typeName: 'Mutation', search });

    expect(message).toBe(
      `Type details retrieved: 0 of 3 names match "${search}". Try a shorter keyword (e.g. "item" or "board").`,
    );
    expect(data.fields).toEqual([]);
  });

  it.each(['', '   '])('ignores an empty or blank search %j', async (search) => {
    const { message, data } = await run(mutationType, { typeName: 'Mutation', search });

    expect(message).toBe('Type details retrieved');
    expect(data.fields).toHaveLength(3);
  });
});
