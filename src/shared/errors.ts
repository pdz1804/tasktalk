import { z } from 'zod'

/** Every error code the API can answer, with the HTTP status it travels with. */
export const errorStatus = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN_ORIGIN: 403,
  PROTECTED: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  LIMIT_REACHED: 409,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  MODEL_ERROR: 502,
  MODEL_NOT_CONFIGURED: 503,
} as const

export type ErrorCode = keyof typeof errorStatus
export type ErrorStatus = (typeof errorStatus)[ErrorCode]

export const errorCodes = Object.keys(errorStatus) as [ErrorCode, ...ErrorCode[]]

/** Field name to a message the person can read, for the form field it belongs to. */
export const fieldErrorsSchema = z.record(z.string(), z.string())
export type FieldErrors = z.infer<typeof fieldErrorsSchema>

/** The body of every error response: `{ error: { code, message, fields? } }`. */
export const errorBodySchema = z.object({
  error: z.object({
    code: z.enum(errorCodes),
    message: z.string(),
    fields: fieldErrorsSchema.optional(),
  }),
})
export type ErrorBody = z.infer<typeof errorBodySchema>

/** An error that already knows its code, so a route or service never picks a status by hand. */
export class AppError extends Error {
  readonly code: ErrorCode
  readonly fields: FieldErrors | undefined

  constructor(code: ErrorCode, message: string, fields?: FieldErrors) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.fields = fields
  }

  get status(): ErrorStatus {
    return errorStatus[this.code]
  }

  toBody(): ErrorBody {
    return errorBody(this.code, this.message, this.fields)
  }
}

export function errorBody(code: ErrorCode, message: string, fields?: FieldErrors): ErrorBody {
  return { error: fields ? { code, message, fields } : { code, message } }
}
