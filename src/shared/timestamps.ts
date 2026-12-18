import { z } from 'zod'

export const utcTimestampSchema = z.iso.datetime({ precision: 3 })
