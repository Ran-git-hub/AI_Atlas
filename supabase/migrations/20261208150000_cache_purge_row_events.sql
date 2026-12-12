-- Queue row-level change events instead of whole-site cache purges.
--
-- APPLY ONLY AFTER the app deploy that contains the {"process":"events"}
-- endpoint of /api/revalidate is live. An older deployment answers 400 to that
-- request, and the events would pile up unprocessed.
--
-- Until now every write to the use case and company tables marked a whole-site
-- tag ('use-cases', 'companies') in cache_purge.pending, and the flush job sent
-- those tags to /api/revalidate. A pending case being edited purged the whole
-- site although nothing public changed, and a published edit rebuilt every page
-- that reads the catalog.
--
-- Now a row trigger records only changes that are publicly visible: an event is
-- written when the old or the new side of the row is published, and an UPDATE
-- that changes only columns the pages never render (is_trending, source_name,
-- confidence_score, published_at on cases; last_ingested_at on companies) writes
-- nothing. /api/revalidate {"process":"events"} claims the events, expands each
-- one into about twenty fine-grained tags (case, industry, sector, country,
-- company, related cases, blog posts) and acks them. The jsonb old/new shapes are
-- fixed by lib/cache-events.ts.
--
-- Flush timing: events are sent once writes have been quiet for 10 minutes, or
-- after 30 minutes of a steady stream. Reviewing a case takes longer than 2
-- minutes, so a shorter quiet window sent one batch per approval; 10 minutes
-- folds a review session into one batch. The remaining pending tags (news) keep
-- the windows they have in production today (20261024085152): 10 minutes quiet
-- or 60 minutes at most, because agents write one row every 1-2 minutes. The job
-- runs every 5 minutes, so a change reaches the site 10-15 minutes after writes
-- stop (it had been inactive since 2026-10-24, which is why changes never
-- reached the site).
--
-- Stale whole-site tags that piled up in cache_purge.pending while the job was
-- off are discarded: sending 'use-cases' or 'companies' now would purge the
-- whole site for nothing. The news pages expire on their own.
--
-- TRUNCATE no longer purges for the two tables (row triggers do not fire on
-- TRUNCATE); their pages fall back to their own expiry. The News trigger is left
-- as it was.
--
-- Rollback, in this order:
--   1. Drop the row triggers on both tables:
--        DROP TRIGGER cache_purge_record_event ON public."AI_Atlas_Use_Cases";
--        DROP TRIGGER cache_purge_record_event ON public."AI_Atlas_Companies";
--   2. Recreate the two statement triggers:
--        CREATE TRIGGER cache_purge_mark
--        AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."AI_Atlas_Use_Cases"
--        FOR EACH STATEMENT EXECUTE FUNCTION cache_purge.mark('use-cases');
--        CREATE TRIGGER cache_purge_mark
--        AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."AI_Atlas_Companies"
--        FOR EACH STATEMENT EXECUTE FUNCTION cache_purge.mark('companies', 'use-cases');
--   3. Restore flush() by re-running the body of
--      20261024085152_lengthen_cache_purge_wait.sql.
--   4. Set the job back to its previous state:
--        SELECT cron.alter_job(
--          job_id := (SELECT jobid FROM cron.job WHERE jobname = 'ai-atlas-cache-purge'),
--          schedule := '* * * * *',
--          active := false
--        );
--   5. Set the log cleanup back to 3 days:
--        SELECT cron.alter_job(
--          job_id := (SELECT jobid FROM cron.job WHERE jobname = 'ai-atlas-cache-purge-log-cleanup'),
--          command := $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '3 days'$$
--        );
-- The cache_purge.events table and cache_purge.record_event() can stay.

DELETE FROM cache_purge.pending;

CREATE OR REPLACE FUNCTION cache_purge.record_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  kind text := TG_ARGV[0];
  old_visible boolean := false;
  new_visible boolean := false;
  o jsonb;
  n jsonb;
  old_row jsonb;
  new_row jsonb;
  ignored text[];
BEGIN
  -- Visibility test first, outside the exception block: rows that are not
  -- published on either side (most pipeline writes, pending edits) cost no
  -- subtransaction and no to_jsonb of the row.
  IF TG_OP <> 'INSERT' THEN
    old_visible := lower(btrim(coalesce(OLD.status, ''))) = 'published';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_visible := lower(btrim(coalesce(NEW.status, ''))) = 'published';
  END IF;
  IF NOT old_visible AND NOT new_visible THEN
    RETURN NULL;
  END IF;

  -- A cache event must never fail the write that triggered it.
  BEGIN
    IF TG_OP <> 'INSERT' THEN
      o := to_jsonb(OLD);
    END IF;
    IF TG_OP <> 'DELETE' THEN
      n := to_jsonb(NEW);
    END IF;

    IF kind = 'use_cases' THEN
      ignored := ARRAY['is_trending', 'source_name', 'confidence_score', 'published_at'];
    ELSE
      ignored := ARRAY['last_ingested_at'];
    END IF;

    IF o IS NOT NULL AND n IS NOT NULL AND (o - ignored) = (n - ignored) THEN
      RETURN NULL;
    END IF;

    IF kind = 'use_cases' THEN
      IF o IS NOT NULL THEN
        old_row := jsonb_build_object(
          'status', o -> 'status',
          'title', o -> 'title',
          'summary', o -> 'summary',
          'industry', o -> 'industry',
          'country', o -> 'country',
          'city', o -> 'city',
          'company_id', o -> 'company_id',
          'created_at', o -> 'created_at',
          'updated_at', 'null'::jsonb
        );
      END IF;
      IF n IS NOT NULL THEN
        new_row := jsonb_build_object(
          'status', n -> 'status',
          'title', n -> 'title',
          'summary', n -> 'summary',
          'industry', n -> 'industry',
          'country', n -> 'country',
          'city', n -> 'city',
          'company_id', n -> 'company_id',
          'created_at', n -> 'created_at',
          'updated_at', 'null'::jsonb
        );
      END IF;
    ELSE
      IF o IS NOT NULL THEN
        old_row := jsonb_build_object(
          'status', o -> 'status',
          'name', o -> 'name',
          'logo_url', o -> 'logo_url',
          'latitude', o -> 'latitude',
          'longitude', o -> 'longitude'
        );
      END IF;
      IF n IS NOT NULL THEN
        new_row := jsonb_build_object(
          'status', n -> 'status',
          'name', n -> 'name',
          'logo_url', n -> 'logo_url',
          'latitude', n -> 'latitude',
          'longitude', n -> 'longitude'
        );
      END IF;
    END IF;

    INSERT INTO cache_purge.events (tbl, row_id, old, new)
    VALUES (kind, coalesce((n ->> 'id')::uuid, (o ->> 'id')::uuid), old_row, new_row);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'cache_purge.record_event failed: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION cache_purge.record_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER cache_purge_mark ON public."AI_Atlas_Use_Cases";
DROP TRIGGER cache_purge_mark ON public."AI_Atlas_Companies";

CREATE TRIGGER cache_purge_record_event
AFTER INSERT OR UPDATE OR DELETE ON public."AI_Atlas_Use_Cases"
FOR EACH ROW EXECUTE FUNCTION cache_purge.record_event('use_cases');

CREATE TRIGGER cache_purge_record_event
AFTER INSERT OR UPDATE OR DELETE ON public."AI_Atlas_Companies"
FOR EACH ROW EXECUTE FUNCTION cache_purge.record_event('companies');

CREATE OR REPLACE FUNCTION cache_purge.flush()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  secret text;
  tags text[];
  events_ready boolean;
  pending_ready boolean;
BEGIN
  -- Same reclaim rule as public.cache_purge_claim_events.
  SELECT EXISTS (
    SELECT 1 FROM cache_purge.events
    WHERE claimed_at IS NULL OR claimed_at < now() - interval '10 minutes'
    HAVING max(created_at) < now() - interval '10 minutes'
        OR min(created_at) < now() - interval '30 minutes'
  ) INTO events_ready;

  SELECT EXISTS (
    SELECT 1 FROM cache_purge.pending
    HAVING max(last_changed_at) < now() - interval '10 minutes'
        OR min(first_changed_at) < now() - interval '60 minutes'
  ) INTO pending_ready;

  IF NOT events_ready AND NOT pending_ready THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO secret
  FROM vault.decrypted_secrets
  WHERE name = 'revalidate_secret';
  IF secret IS NULL THEN
    RETURN;
  END IF;

  -- The endpoint acks the events it processes; they are not deleted here.
  IF events_ready THEN
    PERFORM net.http_post(
      url := 'https://ai-atlas.app/api/revalidate',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || secret,
        'Content-Type', 'application/json'
      ),
      body := jsonb_build_object('process', 'events'),
      timeout_milliseconds := 60000
    );
  END IF;

  IF pending_ready THEN
    WITH sent AS (DELETE FROM cache_purge.pending RETURNING tag)
    SELECT array_agg(tag ORDER BY tag) INTO tags FROM sent;

    IF tags IS NOT NULL THEN
      PERFORM net.http_post(
        url := 'https://ai-atlas.app/api/revalidate',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || secret,
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object('tags', to_jsonb(tags)),
        timeout_milliseconds := 10000
      );
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION cache_purge.flush() FROM PUBLIC, anon, authenticated;

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'ai-atlas-cache-purge'),
  schedule := '*/5 * * * *',
  active := true
);

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'ai-atlas-cache-purge-log-cleanup'),
  command := $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day'$$
);
