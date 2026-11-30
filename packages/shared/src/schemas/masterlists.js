import { z } from 'zod';
import { MASTERLIST_KEYS } from '../masterlist.js';

export const MasterlistCategoryEnum = z.enum(MASTERLIST_KEYS, {
  required_error: 'Masterlist category is required',
  invalid_type_error: "Category must be one of 'SENIOR_CITIZEN', 'UNDER_FIVE', 'PREGNANT', 'PWD'",
});

export const masterlistQuerySchema = z.object({
  category: MasterlistCategoryEnum,
  zone_id: z.coerce.number().int().positive().optional(),
  round_id: z.coerce.number().int().positive().optional(), // ages and lists as of the round's end date (BUILD_PLAN.md 8.8)
});
