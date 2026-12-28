-- FrostGuard: sensor readings of accounts other than the owner, kept apart by the code of their space.
-- Run once in Supabase -> SQL Editor, after supabase_app_records.sql. Safe to re-run.
--
-- telemetry_logs and vehicles can be read with the app's public key, so they must not hold these.
-- This table has Row Level Security with NO policies: only the functions below reach it, and they
-- need APP_STORE_SECRET. The website asks for one space at a time, the one of whoever is signed in.

CREATE TABLE IF NOT EXISTS public.space_readings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    space TEXT NOT NULL,
    vehicle_id TEXT NOT NULL,
    temp_front NUMERIC,
    temp_mid NUMERIC,
    temp_rear NUMERIC,
    speed_kmh NUMERIC,
    lat NUMERIC,
    lng NUMERIC,
    alert_level TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.space_readings ADD COLUMN IF NOT EXISTS battery_percent NUMERIC;   -- empty when the sensor sent none
CREATE INDEX IF NOT EXISTS idx_space_readings_truck_time ON public.space_readings (space, vehicle_id, recorded_at DESC);
ALTER TABLE public.space_readings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.space_readings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.space_readings_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.space_readings_add(p_secret TEXT, p_space TEXT, p_vehicle TEXT, p_data JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    INSERT INTO public.space_readings (space, vehicle_id, temp_front, temp_mid, temp_rear, speed_kmh, battery_percent, lat, lng, alert_level)
    SELECT p_space, p_vehicle, d.temp_front, d.temp_mid, d.temp_rear, d.speed_kmh, d.battery_percent, d.lat, d.lng, d.alert_level
    FROM pg_catalog.jsonb_to_record(p_data) AS d(temp_front NUMERIC, temp_mid NUMERIC, temp_rear NUMERIC,
                                                 speed_kmh NUMERIC, battery_percent NUMERIC, lat NUMERIC, lng NUMERIC, alert_level TEXT);
END $$;

-- The latest 1000 readings of one truck in the last p_minutes, oldest first.
CREATE OR REPLACE FUNCTION public.space_readings_list(p_secret TEXT, p_space TEXT, p_vehicle TEXT, p_minutes INT)
RETURNS TABLE (recorded_at TIMESTAMPTZ, temp_front NUMERIC, temp_mid NUMERIC, temp_rear NUMERIC, source TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    RETURN QUERY
        SELECT l.recorded_at, l.temp_front, l.temp_mid, l.temp_rear, 'sensor'::TEXT
        FROM (SELECT r.* FROM public.space_readings r
              WHERE r.space = p_space AND r.vehicle_id = p_vehicle
                AND r.recorded_at > pg_catalog.now() - pg_catalog.make_interval(mins => p_minutes)
              ORDER BY r.recorded_at DESC LIMIT 1000) l
        ORDER BY l.recorded_at;
END $$;

-- Used when the owner removes an account.
CREATE OR REPLACE FUNCTION public.space_readings_delete(p_secret TEXT, p_space TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    DELETE FROM public.space_readings r WHERE r.space = p_space;
END $$;

REVOKE ALL ON FUNCTION public.space_readings_add(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.space_readings_list(TEXT, TEXT, TEXT, INT) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.space_readings_delete(TEXT, TEXT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.space_readings_add(TEXT, TEXT, TEXT, JSONB) TO anon;
GRANT EXECUTE ON FUNCTION public.space_readings_list(TEXT, TEXT, TEXT, INT) TO anon;
GRANT EXECUTE ON FUNCTION public.space_readings_delete(TEXT, TEXT) TO anon;
