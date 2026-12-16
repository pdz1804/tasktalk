import { createHash, randomBytes } from 'node:crypto'

/** 32 random bytes as URL-safe text: this is what the cookie carries. */
export const newToken = (): string => randomBytes(32).toString('base64url')

/** What the `sessions` table stores in place of the token, so a stolen file holds nothing usable. */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')
