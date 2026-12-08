/**
 * Bearer-token check for callers that are not a browser — the weekly ops cron
 * calling an admin endpoint, for example.
 *
 * Accepts `WEEKLY_OPS_MACHINE_TOKEN`. During the transition it also accepts
 * `REVALIDATE_SECRET`, which the cron still sends: that secret is shared with
 * the database trigger that calls `/api/revalidate`, so it must stop opening
 * `/api/admin/*` once the cron has switched. The old secret is accepted unless
 * `ADMIN_ACCEPTS_REVALIDATE_SECRET` is exactly "0" — the default keeps the cron
 * working on deploy, and setting the flag to "0" ends the transition.
 *
 * An unset or empty secret never matches, so an empty Bearer cannot pass.
 * Runs on the Edge runtime (middleware), so it uses no Node APIs.
 */
export function hasMachineToken(authorization: string | null): boolean {
  const header = authorization ?? ""
  const provided = header.startsWith("Bearer ") ? header.slice(7) : ""
  if (!provided) return false

  const acceptsOldSecret = process.env.ADMIN_ACCEPTS_REVALIDATE_SECRET !== "0"
  // Both are compared every time so the timing does not reveal which matched.
  const newMatch = matchesSecret(provided, process.env.WEEKLY_OPS_MACHINE_TOKEN)
  const oldMatch = matchesSecret(provided, process.env.REVALIDATE_SECRET)
  return newMatch || (acceptsOldSecret && oldMatch)
}

function matchesSecret(provided: string, secret: string | undefined): boolean {
  if (!secret) return false
  if (provided.length !== secret.length) return false

  // Constant-time compare so a wrong secret cannot be found byte by byte.
  let diff = 0
  for (let i = 0; i < secret.length; i++) {
    diff |= secret.charCodeAt(i) ^ provided.charCodeAt(i)
  }
  return diff === 0
}
