import type { MiddlewareHandler } from 'hono'
import { AppError } from '../../shared/errors.ts'
import type { Config } from '../config.ts'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function refused(): AppError {
  return new AppError('FORBIDDEN_ORIGIN', 'This request came from another site and was refused.')
}

/**
 * Every request that changes data must name the site it came from. The `Origin` host must equal
 * the `Host` the request was sent to, or the origin must be listed in `APP_ORIGINS`; a missing,
 * unreadable or foreign one gets 403. It does not look at the content type, so forms and JSON are
 * covered alike (Hono's csrf middleware checks form content types only). The scheme is ignored on
 * purpose: a proxy that ends TLS hides it from the server, so only the host can be compared.
 */
export function originGuard(config: Pick<Config, 'appOrigins'>): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next()
    const header = c.req.header('origin')
    if (!header) throw refused()
    let origin: URL
    try {
      origin = new URL(header)
    } catch {
      throw refused()
    }
    const host = c.req.header('host')?.toLowerCase()
    const sameHost = host !== undefined && origin.host === host
    if (!sameHost && !config.appOrigins.includes(origin.origin)) throw refused()
    return next()
  }
}
