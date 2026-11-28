-- Record what kind of browser each visit came from, and break visitors down by
-- it on /admin/visitors.
--
-- The visitor record counted far more browsers than Vercel Web Analytics:
-- 4,032 against about 2,500 over 2026-10-30 to 11-28, almost none of them
-- returning on a second day, and half of them from Singapore. Most of the gap
-- is automated traffic that runs the page's JavaScript under an ordinary
-- browser user agent. /api/visit now drops requests without an
-- Accept-Language header or that Next's userAgent() flags as bots, and the
-- page records a visit only after a scroll, click, key press or ten seconds
-- in view. Browser, OS and device class come from the same userAgent() call;
-- the raw user agent string is not stored.
--
-- Rows from before this change have NULL in the new columns. The breakdowns
-- count only rows that have them, and filteredSince is the first such visit,
-- so the page can say from when the stricter counting applies.

ALTER TABLE "AI_Atlas_Visits"
  ADD COLUMN browser text,
  ADD COLUMN os text,
  ADD COLUMN device text;

CREATE OR REPLACE FUNCTION ai_atlas_visitor_stats() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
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
      LEFT JOIN (SELECT day, count(*) AS n FROM "AI_Atlas_Visits" GROUP BY day) v ON v.day = d.day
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
$$;
REVOKE EXECUTE ON FUNCTION ai_atlas_visitor_stats() FROM PUBLIC, anon, authenticated;
