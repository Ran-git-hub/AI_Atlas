-- Wait longer before purging the app's caches after a write.
--
-- A one-minute quiet window split single runs into several purges: agents write
-- one row at a time with a minute or two between rows, and on 2026-10-24 one
-- pipeline run sent five use-cases purges between 05:20 and 05:30 UTC. Each
-- purge makes the next visit rebuild the home page, /use-cases, /news and the
-- other pages that show the latest-update stamp, and Vercel bills every rebuild
-- as ISR Write Units. 2026-10-23, with no deploy, was the highest day of the
-- month at about 28,000 units.
--
-- Ten quiet minutes folds a run into one purge; a steady stream of writes is
-- still flushed after an hour, so an edit reaches the site within about an hour.

CREATE OR REPLACE FUNCTION cache_purge.flush()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  secret text;
  tags text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cache_purge.pending
    HAVING max(last_changed_at) < now() - interval '10 minutes'
        OR min(first_changed_at) < now() - interval '60 minutes'
  ) THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO secret
  FROM vault.decrypted_secrets
  WHERE name = 'revalidate_secret';
  IF secret IS NULL THEN
    RETURN;
  END IF;

  WITH sent AS (DELETE FROM cache_purge.pending RETURNING tag)
  SELECT array_agg(tag ORDER BY tag) INTO tags FROM sent;

  PERFORM net.http_post(
    url := 'https://ai-atlas.app/api/revalidate',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || secret,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('tags', to_jsonb(tags)),
    timeout_milliseconds := 10000
  );
END;
$$;
