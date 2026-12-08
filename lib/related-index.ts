import { createHash } from "node:crypto"
import { buildRelatedIndex } from "@/lib/related-use-cases"
import type { UseCaseCatalogRow } from "@/lib/types"

export type RelatedIndexRow = {
  use_case_id: string
  related_ids: string[]
  card_hash: string
}

// The fields a related card renders (toRelatedCard in use-case-detail.tsx).
export function relatedCardHash(row: UseCaseCatalogRow): string {
  const fields = [
    row.id,
    row.title,
    row.name,
    row.status,
    row.company_name,
    row.industry,
    row.country,
    row.created_at,
    row.updated_at,
  ].map((v) => v ?? null)
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 16)
}

export function computeRelatedIndexRows(rows: UseCaseCatalogRow[]): RelatedIndexRow[] {
  const index = buildRelatedIndex(rows)
  return rows.map((row) => ({
    use_case_id: row.id,
    related_ids: (index.get(row.id) ?? []).map((r) => r.row.id),
    card_hash: relatedCardHash(row),
  }))
}

// Ids of case pages to purge because their related list, or a card in it, changed.
export function relatedIndexChanges(
  previous: RelatedIndexRow[],
  next: RelatedIndexRow[]
): string[] {
  const prev = new Map(previous.map((r) => [r.use_case_id, r]))
  const nextById = new Map(next.map((r) => [r.use_case_id, r]))
  const affected = new Set<string>()

  for (const id of prev.keys()) if (!nextById.has(id)) affected.add(id)

  for (const row of next) {
    const old = prev.get(row.use_case_id)
    if (!old) {
      affected.add(row.use_case_id)
      continue
    }
    const sameList =
      old.related_ids.length === row.related_ids.length &&
      old.related_ids.every((id, i) => id === row.related_ids[i])
    if (!sameList) {
      affected.add(row.use_case_id)
      continue
    }
    for (const rid of row.related_ids) {
      const before = prev.get(rid)
      if (!before || before.card_hash !== nextById.get(rid)?.card_hash) {
        affected.add(row.use_case_id)
        break
      }
    }
  }

  return [...affected].sort()
}
