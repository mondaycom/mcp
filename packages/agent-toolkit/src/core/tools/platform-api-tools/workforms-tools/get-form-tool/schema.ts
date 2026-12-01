import { z } from 'zod';
import { formTokenSchema } from '../form-token.schema';

export const getFormToolSchema = {
  formToken: formTokenSchema,
};
