import { COLUMN_VALUES_FORMAT_GUIDE, unwrapDoubleEncodedColumnValues } from './column-values.utils';

describe('COLUMN_VALUES_FORMAT_GUIDE', () => {
  it('suggests an item update or a doc for long_text values over 2,000 characters', () => {
    expect(COLUMN_VALUES_FORMAT_GUIDE).toContain(
      'long_text: {"text": "..."}. Keep text within 2,000 characters. For longer content, consider an item update or a doc.',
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
