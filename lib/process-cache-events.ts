import { revalidateTag } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import { CACHE_TAG_LIFE } from "@/lib/cache-tags"
import { expandEvents, mergeEventTags, type CacheEvent } from "@/lib/cache-events"
import { getUseCasesCatalogRows } from "@/lib/data"
import type { RelatedIndexRow } from "@/lib/related-index"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

const PAGE_SIZE = 1000
const BATCH_SIZE = 500
const CLAIM_ROWS = 500

export type ProcessCacheEventsResult = { processed: number; tags: string[] }

async function fetchAll<T>(
  supabase: SupabaseClient,
  table: string,
  select: string,
  order: string,
  eq?: [string, string],
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; from < 100000; from += PAGE_SIZE) {
    let query = supabase.from(table).select(select).order(order)
    if (eq) query = query.eq(eq[0], eq[1])
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(`${table} read failed: ${error.message}`)
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) break
  }
  return rows
}

export async function processCacheEvents(): Promise<ProcessCacheEventsResult> {
  const supabase = createServiceRoleClient()
  if (!supabase) throw new Error("service role client unavailable")

  const claimed = await supabase.rpc("cache_purge_claim_events", { max_rows: CLAIM_ROWS })
  if (claimed.error) throw new Error(`claim failed: ${claimed.error.message}`)
  const events = (claimed.data ?? []) as CacheEvent[]
  if (events.length === 0) return { processed: 0, tags: [] }

  const [catalogRows, previousIndex, posts] = await Promise.all([
    getUseCasesCatalogRows({ publishedOnly: true }),
    fetchAll<RelatedIndexRow>(supabase, "AI_Atlas_Related_Index", "use_case_id,related_ids,card_hash", "use_case_id"),
    fetchAll<{ slug: string; related_case_ids: string[] | null }>(
      supabase,
      "AI_Atlas_Blog_Posts",
      "slug,related_case_ids",
      "slug",
      ["post_kind", "article"],
    ),
  ])

  const expansion = expandEvents({
    events,
    catalogRows,
    previousIndex,
    blogPosts: posts
      .map((p) => ({ slug: p.slug, relatedCaseIds: (p.related_case_ids ?? []).map(String) }))
      .filter((p) => p.relatedCaseIds.length > 0),
  })
  const { indexUpserts, indexDeletes } = expansion
  const tags = mergeEventTags(expansion.tags, events)

  const saved = await supabase.rpc("cache_purge_save_event_tags", { event_ids: events.map((e) => e.id), new_tags: tags })
  if (saved.error) throw new Error(`save tags failed: ${saved.error.message}`)

  for (let i = 0; i < indexUpserts.length; i += BATCH_SIZE) {
    const { error } = await supabase
      .from("AI_Atlas_Related_Index")
      .upsert(indexUpserts.slice(i, i + BATCH_SIZE).map((r) => ({ ...r, computed_at: new Date().toISOString() })), {
        onConflict: "use_case_id",
      })
    if (error) throw new Error(`index upsert failed: ${error.message}`)
  }
  for (let i = 0; i < indexDeletes.length; i += BATCH_SIZE) {
    const { error } = await supabase
      .from("AI_Atlas_Related_Index")
      .delete()
      .in("use_case_id", indexDeletes.slice(i, i + BATCH_SIZE))
    if (error) throw new Error(`index delete failed: ${error.message}`)
  }

  for (const tag of tags) revalidateTag(tag, CACHE_TAG_LIFE)

  const acked = await supabase.rpc("cache_purge_ack_events", { event_ids: events.map((e) => e.id) })
  if (acked.error) throw new Error(`ack failed: ${acked.error.message}`)

  return { processed: events.length, tags }
}
