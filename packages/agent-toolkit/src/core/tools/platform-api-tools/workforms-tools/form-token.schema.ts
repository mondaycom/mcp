import { z } from 'zod';
import { GraphQLDescriptions } from './workforms.consts';

export const formTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, 'formToken must be a bare token (letters, digits, "_" or "-"), not a URL')
  .describe(GraphQLDescriptions.commonArgs.formToken);
