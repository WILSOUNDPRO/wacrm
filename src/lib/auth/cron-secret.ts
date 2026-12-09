/**
 * Shared-secret extraction for the cron endpoints.
 *
 * Two ways of presenting the secret are accepted:
 *   - `x-cron-secret: <secret>`            (external schedulers, GitHub Actions)
 *   - `Authorization: Bearer <secret>`     (Vercel Cron, which sends this header
 *                                           automatically when a `CRON_SECRET`
 *                                           environment variable exists)
 *
 * Both are compared against `AUTOMATION_CRON_SECRET` by the caller, in constant
 * time. On Vercel, set `CRON_SECRET` to the same value as
 * `AUTOMATION_CRON_SECRET`.
 */
export function suppliedCronSecret(request: Request): string {
  const direct = request.headers.get('x-cron-secret')
  if (direct) return direct
  const auth = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(auth)
  return match ? match[1].trim() : ''
}
