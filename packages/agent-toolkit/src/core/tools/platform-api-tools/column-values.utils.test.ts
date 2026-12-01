import { COLUMN_VALUES_FORMAT_GUIDE, unwrapDoubleEncodedColumnValues } from './column-values.utils';

describe('COLUMN_VALUES_FORMAT_GUIDE', () => {
  it('states the long_text limit and that longer text is cut with no error', () => {
    expect(COLUMN_VALUES_FORMAT_GUIDE).toContain(
      'long_text: {"text": "..."}, at most 2000 characters: longer text is saved cut short, with no error.',
    );
  });
});

describe('unwrapDoubleEncodedColumnValues', () => {
  it('unwraps a double-encoded JSON object string', () => {
    expect(unwrapDoubleEncodedColumnValues(JSON.stringify('{"status":{"label":"Done"}}'))).toBe(
      '{"status":{"label":"Done"}}',
    );
  });

  it.each([
    ['a JSON object string', '{"status": {"label": "Done"}}'],
    ['malformed JSON', 'not valid json'],
    ['an empty string', ''],
  ])('returns %s unchanged', (_, columnValues) => {
    expect(unwrapDoubleEncodedColumnValues(columnValues)).toBe(columnValues);
  });
});
