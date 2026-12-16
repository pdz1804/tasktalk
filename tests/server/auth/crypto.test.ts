import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../../../src/server/auth/password.ts'
import { hashToken, newToken } from '../../../src/server/auth/tokens.ts'
import { sha256 } from './harness.ts'

describe('password hashing', () => {
  it('writes argon2id with a salt of its own each time', async () => {
    const a = await hashPassword('correct horse battery')
    const b = await hashPassword('correct horse battery')
    expect(a.startsWith('$argon2id$')).toBe(true)
    expect(a).not.toBe(b)
    expect(a).not.toContain('correct horse battery')
  })

  it('verifies the right password and refuses another', async () => {
    const hash = await hashPassword('correct horse battery')
    expect(await verifyPassword(hash, 'correct horse battery')).toBe(true)
    expect(await verifyPassword(hash, 'Correct horse battery')).toBe(false)
  })

  it('treats a damaged hash as a wrong password instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false)
  })
})

describe('session tokens', () => {
  it('are 32 random bytes in URL-safe text', () => {
    const tokens = new Set(Array.from({ length: 50 }, newToken))
    expect(tokens.size).toBe(50)
    for (const token of tokens) {
      expect(token).toMatch(/^[\w-]{43}$/)
      expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    }
  })

  it('are stored as their SHA-256 in hex', () => {
    expect(hashToken('abc')).toBe(sha256('abc'))
    expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken('abc')).not.toBe(hashToken('abd'))
  })
})
