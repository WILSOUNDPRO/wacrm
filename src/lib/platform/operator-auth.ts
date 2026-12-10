import { timingSafeEqual } from 'node:crypto'

/**
 * Interim guard for platform-operator endpoints (`/api/platform/*`),
 * until the Super Admin role exists: the caller must send
 * `Authorization: Bearer <PLATFORM_OPERATOR_TOKEN>`. Fails closed when
 * the variable is unset or shorter than 32 characters.
 */
export function isPlatformOperator(request: Request): boolean {
  const expected = process.env.PLATFORM_OPERATOR_TOKEN ?? ''
  if (expected.length < 32) return false
  const header = request.headers.get('authorization') ?? ''
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : ''
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
