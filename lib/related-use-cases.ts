import type { UseCaseCatalogRow } from "@/lib/types"
import { useCaseDisplayName } from "@/lib/types"

// Lifted verbatim out of components/news/news-feed.tsx so the news path can keep
// its Related sidebar without shipping the whole catalog to the browser. The
// copy in components/use-cases/use-cases-table.tsx is left alone - it runs where
// the rows are already in hand. app/use-cases/[id]/use-case-detail.tsx imports
// this module; buildRelatedIndex tokenizes each row once for the whole catalogue.

export type RelatedUseCase = {
  row: UseCaseCatalogRow
  reasons: string[]
  score: number
}

const RELATED_STOP_WORDS = new Set([
  "about",
  "after",
  "agent",
  "across",
  "also",
  "and",
  "are",
  "artificial",
  "based",
  "case",
  "company",
  "deploy",
  "deployed",
  "deploying",
  "deployment",
  "from",
  "for",
  "into",
  "its",
  "the",
  "this",
  "through",
  "use",
  "uses",
  "using",
  "with",
])

function cleanComparable(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? ""
}

function useCaseTokens(row: UseCaseCatalogRow): Set<string> {
  const text = [useCaseDisplayName(row), row.description, row.sector, row.industry]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()

  const words = text.match(/[a-z0-9]{3,}/g) ?? []
  return new Set(words.filter((word) => !RELATED_STOP_WORDS.has(word)))
}

type PreparedUseCase = {
  row: UseCaseCatalogRow
  company: string
  industry: string
  country: string
  city: string
  tokens: Set<string>
  time: number
}

function prepareUseCase(row: UseCaseCatalogRow): PreparedUseCase {
  return {
    row,
    company: cleanComparable(row.company_name || row.company_id),
    industry: cleanComparable(row.industry),
    country: cleanComparable(row.country),
    city: cleanComparable(row.city),
    tokens: useCaseTokens(row),
    time: Date.parse(row.updated_at ?? row.created_at ?? "") || 0,
  }
}

function attributeScore(base: PreparedUseCase, candidate: PreparedUseCase): number {
  let score = 0
  if (base.company && candidate.company && base.company === candidate.company) score += 10
  if (base.industry && candidate.industry && base.industry === candidate.industry) score += 7
  if (base.country && candidate.country && base.country === candidate.country) score += 4
  if (base.city && candidate.city && base.city === candidate.city) score += 3
  return score
}

function reasonsFor(
  base: PreparedUseCase,
  candidate: PreparedUseCase,
  sharedTerms: number,
): string[] {
  const reasons: string[] = []
  if (base.company && candidate.company && base.company === candidate.company) {
    reasons.push("Same company")
  }
  if (base.industry && candidate.industry && base.industry === candidate.industry) {
    reasons.push("Same industry")
  }
  if (base.country && candidate.country && base.country === candidate.country) {
    reasons.push("Same country")
  }
  if (base.city && candidate.city && base.city === candidate.city) {
    reasons.push("Same city")
  }
  if (sharedTerms > 0 && reasons.length < 2) reasons.push(`${sharedTerms} shared terms`)
  return reasons
}

function rankRelated(
  base: PreparedUseCase,
  candidates: PreparedUseCase[],
  limit: number,
): RelatedUseCase[] {
  const scored: { item: PreparedUseCase; reasons: string[]; score: number }[] = []

  for (const candidate of candidates) {
    if (candidate.row.id === base.row.id) continue

    let sharedTerms = 0
    for (const token of candidate.tokens) {
      if (base.tokens.has(token)) sharedTerms += 1
    }
    const score = attributeScore(base, candidate) + Math.min(sharedTerms, 8)

    if (score > 0) {
      scored.push({ item: candidate, reasons: reasonsFor(base, candidate, sharedTerms), score })
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return b.item.time - a.item.time
    })
    .slice(0, limit)
    .map(({ item, reasons, score }) => ({ row: item.row, reasons, score }))
}

export function buildRelatedIndex(
  rows: UseCaseCatalogRow[],
  limit = 6,
): Map<string, RelatedUseCase[]> {
  const prepared = rows.map(prepareUseCase)
  const index = new Map<string, RelatedUseCase[]>()
  if (limit <= 0) {
    for (const base of prepared) index.set(base.row.id, [])
    return index
  }

  const postings = new Map<string, number[]>()
  prepared.forEach((entry, position) => {
    for (const token of entry.tokens) {
      const list = postings.get(token)
      if (list) list.push(position)
      else postings.set(token, [position])
    }
  })

  const counts = new Uint16Array(prepared.length)
  const touched: number[] = []

  for (const base of prepared) {
    for (const token of base.tokens) {
      const list = postings.get(token)
      if (!list) continue
      for (const position of list) {
        if (counts[position] === 0) touched.push(position)
        counts[position] += 1
      }
    }

    const topPositions: number[] = []
    const topScores: number[] = []
    for (let position = 0; position < prepared.length; position += 1) {
      const candidate = prepared[position]
      if (candidate.row.id === base.row.id) continue
      const score = attributeScore(base, candidate) + Math.min(counts[position], 8)
      if (score <= 0) continue

      let slot = topPositions.length
      while (slot > 0) {
        const prevScore = topScores[slot - 1]
        if (prevScore > score) break
        if (prevScore === score && prepared[topPositions[slot - 1]].time >= candidate.time) break
        slot -= 1
      }
      if (slot >= limit) continue
      topPositions.splice(slot, 0, position)
      topScores.splice(slot, 0, score)
      if (topPositions.length > limit) {
        topPositions.pop()
        topScores.pop()
      }
    }

    index.set(
      base.row.id,
      topPositions.map((position, rank) => ({
        row: prepared[position].row,
        reasons: reasonsFor(base, prepared[position], counts[position]),
        score: topScores[rank],
      })),
    )

    for (const position of touched) counts[position] = 0
    touched.length = 0
  }
  return index
}

export function relatedUseCasesFor(
  row: UseCaseCatalogRow,
  rows: UseCaseCatalogRow[],
  limit = 6,
): RelatedUseCase[] {
  return rankRelated(prepareUseCase(row), rows.map(prepareUseCase), limit)
}
