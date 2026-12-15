-- One row per JSON-RPC call to the public MCP endpoint (/api/mcp), written by
-- the server with the service role. RLS is on with no policies, so anon and
-- authenticated cannot read or write it. caller_month_hash is a salted hash
-- of IP + UTC year-month: callers can be matched within a month only.

CREATE TABLE public."AI_Atlas_Mcp_Calls" (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  method text NOT NULL,
  tool text,
  args jsonb,
  result_count int,
  status text NOT NULL CHECK (status IN ('ok', 'not_found', 'error')),
  duration_ms int,
  client_name text,
  client_version text,
  protocol_version text,
  user_agent text,
  country text,
  caller_month_hash text
);

CREATE INDEX ai_atlas_mcp_calls_at_idx ON public."AI_Atlas_Mcp_Calls" (at);

ALTER TABLE public."AI_Atlas_Mcp_Calls" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."AI_Atlas_Mcp_Calls" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public."AI_Atlas_Mcp_Calls_id_seq" FROM PUBLIC, anon, authenticated;

-- Retention: keep 180 days.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ai_atlas_mcp_calls_retention') THEN
    PERFORM cron.unschedule('ai_atlas_mcp_calls_retention');
  END IF;
END
$$;

SELECT cron.schedule(
  'ai_atlas_mcp_calls_retention',
  '23 3 * * *',
  $$DELETE FROM public."AI_Atlas_Mcp_Calls" WHERE at < now() - interval '180 days'$$
);
