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

function rankRelated(
  base: PreparedUseCase,
  candidates: PreparedUseCase[],
  limit: number,
): RelatedUseCase[] {
  const scored: { item: PreparedUseCase; reasons: string[]; score: number }[] = []

  for (const candidate of candidates) {
    if (candidate.row.id === base.row.id) continue

    let score = 0
    const reasons: string[] = []

    if (base.company && candidate.company && base.company === candidate.company) {
      score += 10
      reasons.push("Same company")
    }
    if (base.industry && candidate.industry && base.industry === candidate.industry) {
      score += 7
      reasons.push("Same industry")
    }
    if (base.country && candidate.country && base.country === candidate.country) {
      score += 4
      reasons.push("Same country")
    }
    if (base.city && candidate.city && base.city === candidate.city) {
      score += 3
      reasons.push("Same city")
    }

    let sharedTerms = 0
    for (const token of candidate.tokens) {
      if (base.tokens.has(token)) sharedTerms += 1
    }
    if (sharedTerms > 0) {
      score += Math.min(sharedTerms, 8)
      if (reasons.length < 2) reasons.push(`${sharedTerms} shared terms`)
    }

    if (score > 0) scored.push({ item: candidate, reasons, score })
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
  for (const base of prepared) {
    index.set(base.row.id, rankRelated(base, prepared, limit))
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
