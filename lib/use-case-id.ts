const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type UseCaseIdCheck =
  | { kind: "invalid" }
  | { kind: "canonical"; id: string }
  | { kind: "redirect"; id: string }

/**
 * Case ids are stored lowercase, and every cache key and `uc:<id>` tag is built
 * from the id as given. A differently-cased spelling would create a second
 * cache entry that a purge of the lowercase tag never reaches, so it is sent to
 * the lowercase URL before any read, and a non-UUID never reaches the database.
 */
export function checkUseCaseId(raw: string): UseCaseIdCheck {
  if (!UUID_RE.test(raw)) return { kind: "invalid" }
  const lower = raw.toLowerCase()
  return lower === raw ? { kind: "canonical", id: raw } : { kind: "redirect", id: lower }
}
