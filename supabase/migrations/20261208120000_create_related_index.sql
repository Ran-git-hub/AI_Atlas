-- Store each published case's "related cases" list so the case page can read it
-- by id instead of rebuilding the whole catalogue index on every render.
--
-- One row per published use case: its ordered related ids (at most 6) and a
-- hash of the fields a related card shows for that case. Comparing the old and
-- new rows tells us which case pages actually changed when a case is added or
-- edited, so only those pages need purging instead of every case page.
--
-- The table is derived data. It is computed from the published use cases by
-- the related-case algorithm, and rebuilding it from scratch is always safe.
-- RLS is on with no policies and anon/authenticated have no grants: only the
-- service role reads or writes it.

CREATE TABLE public."AI_Atlas_Related_Index" (
  use_case_id uuid PRIMARY KEY REFERENCES public."AI_Atlas_Use_Cases"(id) ON DELETE CASCADE,
  related_ids uuid[] NOT NULL DEFAULT '{}',
  card_hash text NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public."AI_Atlas_Related_Index" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."AI_Atlas_Related_Index" FROM anon, authenticated;

COMMENT ON TABLE public."AI_Atlas_Related_Index" IS
  'Derived product data computed from published use cases (not facts). Safe to truncate and rebuild. Excluded from data-quality checks and dataset backups.';
