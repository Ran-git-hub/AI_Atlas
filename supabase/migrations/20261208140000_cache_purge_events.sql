-- Change-event queue for fine-grained cache invalidation. Rows are written by the
-- triggers added in a later migration and consumed by POST /api/revalidate
-- {"process":"events"} through the three functions below. Only the service role
-- can touch any of it. The jsonb old/new shapes are fixed by lib/cache-events.ts.
-- Tags computed on a first attempt are stored on the events before anything else
-- is written, so a batch that is reclaimed after a crash still purges them.

CREATE TABLE cache_purge.events (
  id bigserial PRIMARY KEY,
  tbl text NOT NULL CHECK (tbl IN ('use_cases', 'companies')),
  row_id uuid NOT NULL,
  old jsonb,
  new jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  tags text[] NOT NULL DEFAULT '{}'
);

CREATE INDEX events_created_at_idx ON cache_purge.events (created_at);

ALTER TABLE cache_purge.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE cache_purge.events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE cache_purge.events_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cache_purge_claim_events(max_rows int)
RETURNS TABLE (id bigint, tbl text, row_id uuid, old jsonb, new jsonb, tags text[])
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH picked AS (
    SELECT e.id
    FROM cache_purge.events e
    WHERE e.claimed_at IS NULL OR e.claimed_at < now() - interval '10 minutes'
    ORDER BY e.id
    LIMIT least(greatest(coalesce(max_rows, 500), 1), 1000)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE cache_purge.events e
  SET claimed_at = now()
  FROM picked
  WHERE e.id = picked.id
  RETURNING e.id, e.tbl, e.row_id, e.old, e.new, e.tags;
$$;

CREATE OR REPLACE FUNCTION public.cache_purge_save_event_tags(event_ids bigint[], new_tags text[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE cache_purge.events e
  SET tags = (
    SELECT coalesce(array_agg(DISTINCT t ORDER BY t), '{}')
    FROM unnest(e.tags || new_tags) AS t
    WHERE t IS NOT NULL
  )
  WHERE e.id = ANY (event_ids);
$$;

CREATE OR REPLACE FUNCTION public.cache_purge_ack_events(event_ids bigint[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM cache_purge.events WHERE id = ANY (event_ids);
$$;

REVOKE ALL ON FUNCTION public.cache_purge_claim_events(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cache_purge_save_event_tags(bigint[], text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cache_purge_ack_events(bigint[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cache_purge_claim_events(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.cache_purge_save_event_tags(bigint[], text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.cache_purge_ack_events(bigint[]) TO service_role;
