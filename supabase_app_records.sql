-- FrostGuard: trucks, trips, warehouses and accounts that people add in the browser, and each space's alerts.
-- Run once in Supabase -> SQL Editor, after supabase_schema.sql. Safe to re-run.
--
-- The app's Supabase key is public, so it must not be able to read or change these rows by itself.
-- The table has Row Level Security with NO policies, and the three functions below only work for a
-- caller that also knows APP_STORE_SECRET, which lives in Render's environment. Only its SHA-256
-- hash is stored here. To set or change it:
--   INSERT INTO private.app_secret (id, hash) VALUES (1, '<sha256 hex of the secret>')
--   ON CONFLICT (id) DO UPDATE SET hash = excluded.hash;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS private.app_secret (
    id INT PRIMARY KEY CHECK (id = 1),
    hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.app_records (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, id)
);
ALTER TABLE public.app_records DROP CONSTRAINT IF EXISTS app_records_kind_check;
ALTER TABLE public.app_records ADD CONSTRAINT app_records_kind_check CHECK (kind IN ('truck', 'trip', 'warehouse', 'account', 'alerts'));
ALTER TABLE public.app_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_records FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.check_app_secret(p_secret TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF p_secret IS NULL OR NOT EXISTS (
        SELECT 1 FROM private.app_secret s
        WHERE s.hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_secret, 'UTF8')), 'hex')
    ) THEN
        RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
    END IF;
END $$;
REVOKE ALL ON FUNCTION private.check_app_secret(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_records_list(p_secret TEXT)
RETURNS TABLE (kind TEXT, id TEXT, data JSONB)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    RETURN QUERY SELECT r.kind, r.id, r.data FROM public.app_records r;
END $$;

CREATE OR REPLACE FUNCTION public.app_records_put(p_secret TEXT, p_kind TEXT, p_id TEXT, p_data JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    INSERT INTO public.app_records (kind, id, data) VALUES (p_kind, p_id, p_data)
    ON CONFLICT ON CONSTRAINT app_records_pkey DO UPDATE SET data = excluded.data, updated_at = pg_catalog.now();
END $$;

CREATE OR REPLACE FUNCTION public.app_records_delete(p_secret TEXT, p_kind TEXT, p_id TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    DELETE FROM public.app_records r WHERE r.kind = p_kind AND r.id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.app_records_list(TEXT) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.app_records_put(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.app_records_delete(TEXT, TEXT, TEXT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.app_records_list(TEXT) TO anon;
GRANT EXECUTE ON FUNCTION public.app_records_put(TEXT, TEXT, TEXT, JSONB) TO anon;
GRANT EXECUTE ON FUNCTION public.app_records_delete(TEXT, TEXT, TEXT) TO anon;
