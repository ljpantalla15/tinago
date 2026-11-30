import { z } from 'zod';
import { WATER_SOURCES, TOILET_FACILITIES, codesOf } from '../codes.js';
import { residentCreateSchema } from './residents.js';

export const WaterSourceCodeEnum = z.enum(codesOf(WATER_SOURCES));
export const ToiletFacilityCodeEnum = z.enum(codesOf(TOILET_FACILITIES));
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const householdNoRegex = /^[0-9]{6}-[A-Za-z0-9]+-[0-9]{5}$/;

export const householdCreateSchema = z.object({
  household_no: z
    .string()
    .regex(householdNoRegex, 'Household number must match format yyyymm-FacilityCode-00000'),
  date_of_visit: z
    .string()
    .regex(dateRegex, 'Date of visit must be YYYY-MM-DD')
    .refine(
      (d) => new Date(d) <= new Date(),
      { message: 'Date of visit cannot be in the future' }
    ),
  zone_id: z.number().int().positive('Zone ID must be a positive integer'),
  address_line: z.string().max(200).nullable().optional(),
  water_source_code: WaterSourceCodeEnum.nullable().optional(),
  toilet_facility_code: ToiletFacilityCodeEnum.nullable().optional(),
  is_4ps_household: z.boolean().default(false),
  fourps_household_id: z.string().max(100).nullable().optional(),
  reviewed_by_name: z.string().max(150).nullable().optional(),
  notice_given_on: z.string().regex(dateRegex, 'Notice date must be YYYY-MM-DD').refine((d) => new Date(d) <= new Date(), { message: 'Notice date cannot be in the future' }).nullable().optional(),
  members: z
    .array(residentCreateSchema)
    .min(1, 'Household must have at least one member')
    .max(50),
})
.refine(
  (data) => {
    const headCount = data.members.filter((m) => m.relation_to_head === 'HEAD').length;
    return headCount === 1;
  },
  {
    message: 'A household must have exactly one head.',
    path: ['members'],
  }
)
.refine(
  (data) => data.is_4ps_household || !data.fourps_household_id,
  {
    message: 'fourps_household_id is allowed only when is_4ps_household is true',
    path: ['fourps_household_id'],
  }
);
