import { hash, verify } from '@node-rs/argon2'

// The package's defaults are argon2id with the OWASP-recommended memory and time cost; the hash
// string records the parameters, so they can change later without breaking old hashes.
export const hashPassword = (password: string): Promise<string> => hash(password)

/** A damaged or foreign hash counts as a wrong password; it is never worth a 500. */
export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password)
  } catch {
    return false
  }
}

let dummyHash: Promise<string> | undefined

/**
 * A real hash of a password nobody has. Sign-in checks against it when the email is unknown, so
 * that answer takes as long as a wrong password and does not tell the two apart.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('a password that belongs to nobody')
  return dummyHash
}
