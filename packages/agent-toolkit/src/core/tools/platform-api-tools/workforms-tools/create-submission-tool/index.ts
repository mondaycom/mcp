import axios from 'axios';
import {
  CreateFormSubmissionMutation,
  CreateFormSubmissionMutationVariables,
} from '../../../../../monday-graphql/generated/graphql.dev/graphql';
import { ToolInputType, ToolOutputType, ToolType } from '../../../../tool';
import { BaseMondayApiTool, createMondayApiAnnotations } from '../../base-monday-api-tool';
import { rethrowWithContext } from '../../../../../utils';
import { createSubmissionMutationDev } from './create-submission-tool.graphql.dev';
import { createSubmissionToolSchema } from './schema';
import { formTokenSchema } from '../form-token.schema';

const SHORT_LINK_HOST = 'wkf.ms';
const SHORT_LINK_TIMEOUT_MS = 5000;

export class CreateSubmissionTool extends BaseMondayApiTool<typeof createSubmissionToolSchema, never> {
  name = 'create_form_submission';
  type = ToolType.WRITE;
  annotations = createMondayApiAnnotations({
    title: 'Create WorkForm Submission',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
  });

  getDescription(): string {
    return (
      'Submit a response to a monday.com WorkForm. Use get_form first to retrieve the WorkForm, then:\n' +
      "- Inspect each question's showIfRules to determine which questions are conditionally shown based on previous answers.\n" +
      "- Inspect each question's settings for any answer constraints (e.g. rating limits, select options, label limits).\n" +
      '- Take note of any titles, descriptions, and content blocks to present the form naturally as you walk the user through it.\n' +
      '- Take note of pages and question order to present questions in the correct sequence.\n' +
      'Gather all answers upfront before calling this tool — do not submit one question at a time. ' +
      'Accepts a bare form token, a full WorkForm URL (e.g. https://forms.monday.com/forms/{form_token}?r=use1), or a shortened https://wkf.ms URL ' +
      '(e.g. https://wkf.ms/4tqP28t) — a wkf.ms link is resolved by reading its redirect target without following it. No other host is contacted. ' +
      'Returns the submission ID.'
    );
  }

  getInputSchema(): typeof createSubmissionToolSchema {
    return createSubmissionToolSchema;
  }

  private parseUrl(value: string, base?: URL): URL | null {
    try {
      return new URL(value, base);
    } catch {
      return null;
    }
  }

  private extractTokenFromUrl(url: URL): string | null {
    const match = url.pathname.match(/^\/forms\/([^/]+)/);
    return match ? match[1] : null;
  }

  // The only URL we ever send a request to: https://wkf.ms/<path>, no credentials, no explicit port.
  private isShortLink(url: URL): boolean {
    return (
      url.protocol === 'https:' &&
      url.hostname.toLowerCase() === SHORT_LINK_HOST &&
      !url.username &&
      !url.password &&
      !url.port
    );
  }

  private async resolveRawToken(formTokenOrUrl: string): Promise<string | null> {
    const input = formTokenOrUrl.trim();

    // Bare token. The pattern has no ':' or '/', so it can never be mistaken for a URL.
    if (formTokenSchema.safeParse(input).success) {
      return input;
    }

    const url = this.parseUrl(input);
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      return null;
    }

    // Any URL that is not a plain https://wkf.ms short link (other hosts, http, explicit port, credentials):
    // read the token from /forms/<token> only. No request is made.
    if (!this.isShortLink(url)) {
      return this.extractTokenFromUrl(url);
    }

    // Short link: read the redirect target from the Location header. Redirects are not followed
    // and the Location value is only parsed (relative values resolve against the short link), never requested.
    const response = await axios.head(url.toString(), {
      maxRedirects: 0,
      timeout: SHORT_LINK_TIMEOUT_MS,
      validateStatus: (s) => s < 400,
    });
    const location = response.headers['location'];
    if (!location) {
      return null;
    }
    const locationUrl = this.parseUrl(String(location), url);
    return locationUrl ? this.extractTokenFromUrl(locationUrl) : null;
  }

  private async resolveFormToken(formTokenOrUrl: string): Promise<string | null> {
    const token = await this.resolveRawToken(formTokenOrUrl);
    return token && formTokenSchema.safeParse(token).success ? token : null;
  }

  protected async executeInternal(
    input: ToolInputType<typeof createSubmissionToolSchema>,
  ): Promise<ToolOutputType<never>> {
    const formToken = await this.resolveFormToken(input.form_token);

    if (!formToken) {
      return {
        content:
          `Could not resolve a WorkForm token from "${input.form_token}". ` +
          `Please provide a valid WorkForm token or full WorkForm URL (e.g. https://forms.monday.com/forms/abc123).`,
      };
    }

    const variables: CreateFormSubmissionMutationVariables = {
      form_token: formToken,
      answers: input.answers,
      form_timezone_offset: input.form_timezone_offset,
      tags: input.tags,
    };

    try {
      const res = await this.mondayApi.request<CreateFormSubmissionMutation>(createSubmissionMutationDev, variables, {
        versionOverride: 'dev',
      });

      if (!res.create_form_submission) {
        return {
          content:
            `WorkForm with token ${formToken} was not found or is not accepting submissions. ` +
            `Verify the WorkForm token is correct and the WorkForm is active. ` +
            `Password-protected forms cannot be submitted through this tool; ask the user to open the form link instead.`,
        };
      }

      return {
        content: {
          message: 'WorkForm submitted successfully',
          submission_id: res.create_form_submission.id,
        },
      };
    } catch (error) {
      rethrowWithContext(error, 'submit form');
    }
  }
}
