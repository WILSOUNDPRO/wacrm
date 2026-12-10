-- ============================================================
-- 072_shared_rate_limit.sql
--
-- Rate-limit counters shared by every app instance.
--
-- `src/lib/rate-limit.ts` keeps its counters in process memory, so with
-- several instances (or serverless) each one allows the full budget and
-- the limit stops meaning anything. With RATE_LIMIT_BACKEND=postgres the
-- app counts through `rate_limit_hit()` instead; the in-memory counter
-- remains the default and the fallback if the database call fails.
--
-- Fixed window, same semantics as the in-memory limiter. The table is
-- UNLOGGED (counters are disposable; a crash just resets windows) and
-- only reachable by the service role.
--
-- Additive and idempotent.
-- ============================================================

CREATE UNLOGGED TABLE IF NOT EXISTS rate_limit_buckets (
  key      TEXT PRIMARY KEY CHECK (char_length(key) <= 300),
  count    INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_reset_idx
  ON rate_limit_buckets (reset_at);

ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rate_limit_buckets FROM anon, authenticated;
GRANT ALL ON rate_limit_buckets TO service_role;

-- Counts one hit on `p_key` and says whether it is within `p_limit`
-- for the current window of `p_window_ms` milliseconds.
CREATE OR REPLACE FUNCTION public.rate_limit_hit(
  p_key TEXT,
  p_limit INTEGER,
  p_window_ms INTEGER
) RETURNS TABLE (allowed BOOLEAN, remaining INTEGER, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
  v_reset TIMESTAMPTZ;
BEGIN
  IF p_limit < 1 OR p_window_ms < 1 THEN
    RAISE EXCEPTION 'rate_limit_hit: limit and window must be positive'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO rate_limit_buckets AS b (key, count, reset_at)
  VALUES (p_key, 1, clock_timestamp() + make_interval(secs => p_window_ms / 1000.0))
  ON CONFLICT (key) DO UPDATE
    SET count = CASE WHEN b.reset_at <= clock_timestamp() THEN 1 ELSE b.count + 1 END,
        reset_at = CASE
          WHEN b.reset_at <= clock_timestamp()
            THEN clock_timestamp() + make_interval(secs => p_window_ms / 1000.0)
          ELSE b.reset_at
        END
  RETURNING b.count, b.reset_at INTO v_count, v_reset;

  -- Opportunistic cleanup, about one call in a thousand, so the table
  -- drains without a scheduled job.
  IF random() < 0.001 THEN
    DELETE FROM rate_limit_buckets WHERE rate_limit_buckets.reset_at < clock_timestamp();
  END IF;

  RETURN QUERY SELECT v_count <= p_limit, GREATEST(p_limit - v_count, 0), v_reset;
END;
$$;

ALTER FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) TO service_role;
