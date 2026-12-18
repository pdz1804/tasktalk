import { z } from 'zod'

const weekdaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .max(7)
  .refine((days) => new Set(days).size === days.length, 'Choose distinct weekdays.')
  .transform((days) => days.toSorted((left, right) => left - right))

export const recurrenceRuleSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('daily') }),
  z.strictObject({ kind: z.literal('weekdays') }),
  z.strictObject({ kind: z.literal('weekly'), weekdays: weekdaysSchema }),
  z.strictObject({ kind: z.literal('monthly'), day: z.number().int().min(1).max(31) }),
  z.strictObject({ kind: z.literal('interval'), days: z.number().int().min(1).max(365) }),
])
export type RecurrenceRule = z.infer<typeof recurrenceRuleSchema>
