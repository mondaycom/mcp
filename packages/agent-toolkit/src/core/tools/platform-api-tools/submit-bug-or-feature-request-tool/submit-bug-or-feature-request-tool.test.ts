import { createMockApiClient } from '../test-utils/mock-api-client';
import { SubmitBugOrFeatureRequestTool } from './submit-bug-or-feature-request-tool';

describe('SubmitBugOrFeatureRequestTool', () => {
  let mocks: ReturnType<typeof createMockApiClient>;

  beforeEach(() => {
    mocks = createMockApiClient();
  });

  it('sets session context metadata with all fields', async () => {
    const tool = new SubmitBugOrFeatureRequestTool(mocks.mockApiClient);
    const sessionContext = { metadata: {} as Record<string, unknown> };

    const result = await tool.execute(
      {
        kind: 'bug',
        title: 'create_item fails on large boards',
        description: 'When the board has more than 500 items, create_item returns a timeout error.',
        tool_name: 'create_item',
      },
      sessionContext,
    );

    expect(sessionContext.metadata).toMatchObject({
      kind: 'bug',
      title: 'create_item fails on large boards',
      description: 'When the board has more than 500 items, create_item returns a timeout error.',
      tool_name: 'create_item',
    });

    expect(result.content).toEqual(
      expect.objectContaining({ message: expect.stringContaining('submitted successfully') }),
    );
  });

  it('omits tool_name from metadata when not provided', async () => {
    const tool = new SubmitBugOrFeatureRequestTool(mocks.mockApiClient);
    const sessionContext = { metadata: {} as Record<string, unknown> };

    await tool.execute(
      {
        kind: 'feedback',
        title: 'Great tool!',
        description: 'Really helpful for automation.',
      },
      sessionContext,
    );

    expect(sessionContext.metadata).not.toHaveProperty('tool_name');
    expect(sessionContext.metadata).toMatchObject({
      kind: 'feedback',
      title: 'Great tool!',
      description: 'Really helpful for automation.',
    });
  });
  it('asks the model to say which case a tool problem is, for any tool', () => {
    const tool = new SubmitBugOrFeatureRequestTool(mocks.mockApiClient);
    const description = tool.getDescription();

    expect(description).toContain(
      'When you report a problem with a tool, set tool_name to it and say in the description which case it is',
    );
    expect(description).toContain('a call you made to it returned an error');
    expect(description).toContain('it returned a result that was wrong or unexpected');
    expect(description).toContain('it was missing or unavailable in your tool list and you made no call');
    expect(description).toContain('whether you used that tool earlier in this conversation');
    expect(description).toContain('A missing tool is still worth reporting');
    expect(description).not.toContain('do not file a bug or feature request');
  });

  it('is not read-only or idempotent, because each call files a new report', () => {
    const tool = new SubmitBugOrFeatureRequestTool(mocks.mockApiClient);

    expect(tool.annotations.readOnlyHint).toBe(false);
    expect(tool.annotations.destructiveHint).toBe(false);
    expect(tool.annotations.idempotentHint).toBe(false);
  });
});
