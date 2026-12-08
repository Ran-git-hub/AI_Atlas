-- Two small database savings.
--
-- 1. ai_atlas_blog_posts_tags_idx has never been used by a query; it only costs
--    writes and disk.
--
-- 2. ai_atlas_visitor_stats() built the 30-day 'daily' series by grouping the
--    whole visits history and then keeping 30 days of it. The inner aggregate
--    now reads only the last 30 days (today - 29 onward), which is exactly the
--    range the series shows. The result is unchanged.
--    This bounds only the daily series: 'total', 'firstDay' and 'filteredSince'
--    still scan the whole table by design.
--
-- Rollback:
--   Index (it had 0 scans since the stats reset on 2026-02-12, verified
--   2026-12-08):
--     CREATE INDEX ai_atlas_blog_posts_tags_idx ON public."AI_Atlas_Blog_Posts" USING gin (tags);
--   Function: re-run the previous definition of public.ai_atlas_visitor_stats()
--   with the inner 'daily' aggregate unfiltered (drop the WHERE day >= ... line).

DROP INDEX IF EXISTS public.ai_atlas_blog_posts_tags_idx;

CREATE OR REPLACE FUNCTION public.ai_atlas_visitor_stats()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH t AS (SELECT (now() AT TIME ZONE 'UTC')::date AS today)
  SELECT jsonb_build_object(
    'total', (SELECT count(DISTINCT visitor_id) FROM "AI_Atlas_Visits"),
    'firstDay', (SELECT min(day) FROM "AI_Atlas_Visits"),
    'filteredSince', (SELECT min(day) FROM "AI_Atlas_Visits" WHERE browser IS NOT NULL),
    'today', (SELECT count(*) FROM "AI_Atlas_Visits", t WHERE day = t.today),
    'last7', (SELECT count(DISTINCT visitor_id) FROM "AI_Atlas_Visits", t WHERE day > t.today - 7),
    'last30', (SELECT count(DISTINCT visitor_id) FROM "AI_Atlas_Visits", t WHERE day > t.today - 30),
    'daily', (
      SELECT jsonb_agg(jsonb_build_object('day', d.day, 'visitors', coalesce(v.n, 0)) ORDER BY d.day)
      FROM t
      CROSS JOIN LATERAL generate_series(t.today - 29, t.today, interval '1 day') AS g(ts)
      CROSS JOIN LATERAL (SELECT g.ts::date AS day) d
      LEFT JOIN (
        SELECT day, count(*) AS n
        FROM "AI_Atlas_Visits"
        WHERE day >= (SELECT today FROM t) - 29
        GROUP BY day
      ) v ON v.day = d.day
    ),
    'countries', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('country', c.country, 'visitors', c.n) ORDER BY c.n DESC, c.country), '[]'::jsonb)
      FROM (
        SELECT country, count(DISTINCT visitor_id) AS n
        FROM "AI_Atlas_Visits", t
        WHERE day > t.today - 30
        GROUP BY country
      ) c
    ),
    'browsers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('name', b.browser, 'visitors', b.n) ORDER BY b.n DESC, b.browser), '[]'::jsonb)
      FROM (
        SELECT browser, count(DISTINCT visitor_id) AS n
        FROM "AI_Atlas_Visits", t
        WHERE day > t.today - 30 AND browser IS NOT NULL
        GROUP BY browser
      ) b
    ),
    'devices', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('name', v.device, 'visitors', v.n) ORDER BY v.n DESC, v.device), '[]'::jsonb)
      FROM (
        SELECT device, count(DISTINCT visitor_id) AS n
        FROM "AI_Atlas_Visits", t
        WHERE day > t.today - 30 AND device IS NOT NULL
        GROUP BY device
      ) v
    )
  )
$function$;
