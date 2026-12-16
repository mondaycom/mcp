import axios from 'axios';
import { MondayAgentToolkit } from 'src/mcp/toolkit';
import { callToolByNameRawAsync, createMockApiClient, parseToolResult } from '../../test-utils/mock-api-client';
import { createSubmissionToolSchema } from './schema';
import { z, ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

jest.mock('axios');

type inputType = z.objectInputType<typeof createSubmissionToolSchema, ZodTypeAny>;

const BASE_ARGS: inputType = {
  form_token: 'test_form_token',
  answers: [{ question_id: 'q1', short_text: 'Hello' }],
  form_timezone_offset: 0,
};

const mockAxiosHead = axios.head as jest.Mock;

describe('CreateSubmissionTool', () => {
  let mocks: ReturnType<typeof createMockApiClient>;

  beforeEach(() => {
    jest.clearAllMocks();
    mocks = createMockApiClient();
    jest.spyOn(MondayAgentToolkit.prototype as any, 'createApiClient').mockReturnValue(mocks.mockApiClient);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Token parsing', () => {
    it('should pass a bare token through unchanged', async () => {
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      await callToolByNameRawAsync('create_form_submission', BASE_ARGS);

      const mockCall = mocks.getMockRequest().mock.calls[0];
      expect(mockCall[1]).toMatchObject({ form_token: 'test_form_token' });
    });

    it('should extract the token from a full form URL', async () => {
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      const args: inputType = {
        ...BASE_ARGS,
        form_token: 'https://forms.monday.com/forms/test_form_token?r=use1&foo=bar',
      };

      await callToolByNameRawAsync('create_form_submission', args);

      const mockCall = mocks.getMockRequest().mock.calls[0];
      expect(mockCall[1]).toMatchObject({ form_token: 'test_form_token' });
    });

    it('should resolve a wkf.ms shortened URL and extract the token', async () => {
      mockAxiosHead.mockResolvedValue({
        headers: { location: 'https://forms.monday.com/forms/test_form_token?r=use1' },
      });
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      const args: inputType = {
        ...BASE_ARGS,
        form_token: 'https://wkf.ms/4tqP28t',
      };

      await callToolByNameRawAsync('create_form_submission', args);

      expect(mockAxiosHead).toHaveBeenCalledTimes(1);
      expect(mockAxiosHead).toHaveBeenCalledWith(
        'https://wkf.ms/4tqP28t',
        expect.objectContaining({ maxRedirects: 0, timeout: 5000 }),
      );
      const mockCall = mocks.getMockRequest().mock.calls[0];
      expect(mockCall[1]).toMatchObject({ form_token: 'test_form_token' });
    });

    it('should return an error when wkf.ms redirect does not resolve to a form URL', async () => {
      mockAxiosHead.mockResolvedValue({ headers: {} });

      const args: inputType = {
        ...BASE_ARGS,
        form_token: 'https://wkf.ms/4tqP28t',
      };

      const result = await callToolByNameRawAsync('create_form_submission', args);

      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    });

    it('should return an error for an unrecognized URL without /forms/ path', async () => {
      const args: inputType = {
        ...BASE_ARGS,
        form_token: 'https://bit.ly/somelink',
      };

      const result = await callToolByNameRawAsync('create_form_submission', args);

      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    });
  });

  describe('form_token host validation', () => {
    const expectRejected = async (form_token: string) => {
      const result = await callToolByNameRawAsync('create_form_submission', { ...BASE_ARGS, form_token });
      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mockAxiosHead).not.toHaveBeenCalled();
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    };

    it.each([
      'https://evil.com/wkf.ms',
      'https://wkf.ms.evil.com/x',
      'http://169.254.169.254/?wkf.ms',
      'https://wkf.ms@evil.com/x',
      'http://wkf.ms/abc',
      'https://wkf.ms:8443/abc',
      'https://user:pass@wkf.ms/abc',
      'ftp://wkf.ms/abc',
      'not a url',
    ])('should not send a request and should reject %s', async (form_token) => {
      await expectRejected(form_token);
    });

    it('should treat the wkf.ms hostname case-insensitively', async () => {
      mockAxiosHead.mockResolvedValue({ headers: { location: 'https://forms.monday.com/forms/abc123' } });
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      await callToolByNameRawAsync('create_form_submission', { ...BASE_ARGS, form_token: 'https://WKF.MS/4tqP28t' });

      expect(mockAxiosHead).toHaveBeenCalledTimes(1);
      expect(mocks.getMockRequest().mock.calls[0][1]).toMatchObject({ form_token: 'abc123' });
    });

    it('should reject a short link whose Location has no /forms/ path', async () => {
      mockAxiosHead.mockResolvedValue({ headers: { location: 'https://forms.monday.com/other/abc123' } });

      const result = await callToolByNameRawAsync('create_form_submission', {
        ...BASE_ARGS,
        form_token: 'https://wkf.ms/4tqP28t',
      });

      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    });

    it('should resolve a relative Location against the short link without requesting it', async () => {
      mockAxiosHead.mockResolvedValue({ headers: { location: '/forms/abc123' } });
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      await callToolByNameRawAsync('create_form_submission', { ...BASE_ARGS, form_token: 'https://wkf.ms/4tqP28t' });

      expect(mockAxiosHead).toHaveBeenCalledTimes(1);
      expect(mocks.getMockRequest().mock.calls[0][1]).toMatchObject({ form_token: 'abc123' });
    });

    it('should reject a Location that cannot be parsed even against the short link', async () => {
      mockAxiosHead.mockResolvedValue({ headers: { location: 'http://[bad' } });

      const result = await callToolByNameRawAsync('create_form_submission', {
        ...BASE_ARGS,
        form_token: 'https://wkf.ms/4tqP28t',
      });

      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    });

    it('should extract the token from a full forms URL with a query string without a HEAD request', async () => {
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      await callToolByNameRawAsync('create_form_submission', {
        ...BASE_ARGS,
        form_token: 'https://forms.monday.com/forms/abc123?r=use1',
      });

      expect(mockAxiosHead).not.toHaveBeenCalled();
      expect(mocks.getMockRequest().mock.calls[0][1]).toMatchObject({ form_token: 'abc123' });
    });

    it('should pass a bare token through without a HEAD request', async () => {
      mocks.setResponse({ create_form_submission: { id: 'sub_1' } });

      await callToolByNameRawAsync('create_form_submission', { ...BASE_ARGS, form_token: 'abc123' });

      expect(mockAxiosHead).not.toHaveBeenCalled();
      expect(mocks.getMockRequest().mock.calls[0][1]).toMatchObject({ form_token: 'abc123' });
    });

    it('should reject a resolved token with illegal characters', async () => {
      await expectRejected('https://forms.monday.com/forms/abc%20123');
      await expectRejected('https://forms.monday.com/forms/abc.123');
    });

    it('should reject a short-link Location token with illegal characters', async () => {
      mockAxiosHead.mockResolvedValue({ headers: { location: 'https://forms.monday.com/forms/abc%3Bdrop' } });

      const result = await callToolByNameRawAsync('create_form_submission', {
        ...BASE_ARGS,
        form_token: 'https://wkf.ms/4tqP28t',
      });

      expect(result.content[0].text).toContain('Could not resolve a WorkForm token');
      expect(mocks.getMockRequest()).not.toHaveBeenCalled();
    });
  });

  describe('Success cases', () => {
    it('should return the submission ID on success', async () => {
      mocks.setResponse({ create_form_submission: { id: 'sub_42' } });

      const result = await callToolByNameRawAsync('create_form_submission', BASE_ARGS);
      const parsed = parseToolResult(result);

      expect(parsed.message).toBe('WorkForm submitted successfully');
      expect(parsed.submission_id).toBe('sub_42');
    });
  });

  describe('password handling', () => {
    it('should not expose a password property in the JSON schema', () => {
      const jsonSchema = zodToJsonSchema(z.object(createSubmissionToolSchema)) as any;
      expect(jsonSchema.properties).not.toHaveProperty('password');
    });

    it('should not send a password to the API and should not mention asking for one', async () => {
      mocks.setResponse({ create_form_submission: null });

      const result = await callToolByNameRawAsync('create_form_submission', {
        ...BASE_ARGS,
        password: 'secret',
      } as any);

      const mockCall = mocks.getMockRequest().mock.calls[0];
      expect(mockCall[1]).not.toHaveProperty('password');
      expect(mockCall[0]).not.toContain('password');
      expect(result.content[0].text).toContain('Password-protected forms cannot be submitted through this tool');
    });
  });

  describe('Error cases', () => {
    it('should return a not-found message when create_form_submission is null', async () => {
      mocks.setResponse({ create_form_submission: null });

      const result = await callToolByNameRawAsync('create_form_submission', BASE_ARGS);

      expect(result.content[0].text).toContain('not found or is not accepting submissions');
    });

    it('should surface API errors via rethrowWithContext', async () => {
      const errorMessage = 'Network error: Connection timeout';
      mocks.setError(errorMessage);

      const result = await callToolByNameRawAsync('create_form_submission', BASE_ARGS);

      expect(result.content[0].text).toContain('Failed to execute tool create_form_submission');
      expect(result.content[0].text).toContain(errorMessage);
    });
  });
});
