import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Argon2 from '@node-rs/argon2'
import { createHarness, PASSWORD, signUp } from './harness.ts'

const verifySpy = vi.hoisted(() => vi.fn())

vi.mock('@node-rs/argon2', async (importOriginal) => {
  const original = await importOriginal<typeof Argon2>()
  verifySpy.mockImplementation((hashed: string, password: string) =>
    original.verify(hashed, password),
  )
  return { ...original, verify: verifySpy }
})

describe('sign-in work for an unknown email', () => {
  beforeEach(() => {
    verifySpy.mockClear()
  })

  it('hashes a dummy password so it costs about the same as a wrong password', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    verifySpy.mockClear()

    await h.send('/auth/sign-in', {
      body: { email: 'ann@example.com', password: 'wrong password' },
    })
    expect(verifySpy).toHaveBeenCalledTimes(1)

    verifySpy.mockClear()
    await h.send('/auth/sign-in', {
      body: { email: 'nobody@example.com', password: 'wrong password' },
    })
    expect(verifySpy).toHaveBeenCalledTimes(1)
    const [dummyHash] = verifySpy.mock.calls[0] as [string]
    expect(dummyHash.startsWith('$argon2id$')).toBe(true)
  })

  it('refuses an unknown email even with a password that is right for another account', async () => {
    const h = createHarness()
    await signUp(h, 'ann@example.com')
    expect(
      (await h.send('/auth/sign-in', { body: { email: 'nobody@example.com', password: PASSWORD } }))
        .status,
    ).toBe(401)
  })
})
