-- FrostGuard: readings that a device (the ESP32 in a truck) writes straight to Supabase.
-- Run once in Supabase -> SQL Editor, after supabase_app_records.sql. Safe to re-run.
--
-- The Supabase key inside the device is public, so it may only ADD a reading here. It cannot read, change or
-- delete any, and it cannot choose the time: Supabase stamps that. The website reads new rows
-- through sensor_readings_new(), which needs APP_STORE_SECRET (see supabase_app_records.sql), and
-- ignores every row without the right sensor_key (see sensor_keys.py).

CREATE TABLE IF NOT EXISTS public.sensor_readings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sensor_id TEXT NOT NULL CHECK (sensor_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{1,39}$'),   -- as in entries.SENSOR
    temperature NUMERIC NOT NULL CHECK (temperature BETWEEN -100 AND 150),               -- Celsius
    gps_lat NUMERIC CHECK (gps_lat BETWEEN -90 AND 90),
    gps_lng NUMERIC CHECK (gps_lng BETWEEN -180 AND 180),
    speed_kmh NUMERIC CHECK (speed_kmh BETWEEN 0 AND 500),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.sensor_readings ADD COLUMN IF NOT EXISTS sensor_key TEXT CHECK (length(sensor_key) <= 40);
ALTER TABLE public.sensor_readings ADD COLUMN IF NOT EXISTS battery_percent NUMERIC CHECK (battery_percent BETWEEN 0 AND 100);
CREATE INDEX IF NOT EXISTS idx_sensor_readings_time ON public.sensor_readings (recorded_at DESC);

ALTER TABLE public.sensor_readings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sensor_readings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.sensor_readings_id_seq FROM PUBLIC, anon, authenticated;
GRANT INSERT (sensor_id, sensor_key, temperature, gps_lat, gps_lng, speed_kmh, battery_percent) ON public.sensor_readings TO anon;
DROP POLICY IF EXISTS "device adds readings" ON public.sensor_readings;
CREATE POLICY "device adds readings" ON public.sensor_readings FOR INSERT TO anon WITH CHECK (true);

-- Readings after p_after that are at most p_max_age_sec old, oldest first.
DROP FUNCTION IF EXISTS public.sensor_readings_new(TEXT, BIGINT, INT);   -- its columns can't be changed in place
CREATE FUNCTION public.sensor_readings_new(p_secret TEXT, p_after BIGINT, p_max_age_sec INT)
RETURNS TABLE (id BIGINT, sensor_id TEXT, temperature NUMERIC, gps_lat NUMERIC, gps_lng NUMERIC, speed_kmh NUMERIC, battery_percent NUMERIC, age_sec NUMERIC, sensor_key TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    RETURN QUERY
        SELECT r.id, r.sensor_id, r.temperature, r.gps_lat, r.gps_lng, r.speed_kmh, r.battery_percent,
               EXTRACT(EPOCH FROM pg_catalog.now() - r.recorded_at), r.sensor_key
        FROM public.sensor_readings r
        WHERE r.recorded_at > pg_catalog.now() - pg_catalog.make_interval(secs => p_max_age_sec) AND r.id > p_after
        ORDER BY r.id LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.sensor_readings_new(TEXT, BIGINT, INT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.sensor_readings_new(TEXT, BIGINT, INT) TO anon;

-- The last reading of every sensor heard in the last 90 days, newest first: the choices when picking a sensor.
-- One row for each key a sensor was sent with, because only the website can tell which key is the right one.
CREATE INDEX IF NOT EXISTS idx_sensor_readings_sensor ON public.sensor_readings (sensor_id, id DESC);
DROP FUNCTION IF EXISTS public.sensor_list(TEXT);   -- its columns can't be changed in place
CREATE FUNCTION public.sensor_list(p_secret TEXT)
RETURNS TABLE (sensor_id TEXT, temperature NUMERIC, age_sec NUMERIC, sensor_key TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    RETURN QUERY
        SELECT s.sensor_id, s.temperature, EXTRACT(EPOCH FROM pg_catalog.now() - s.recorded_at), s.sensor_key
        FROM (SELECT DISTINCT ON (r.sensor_id, r.sensor_key) r.sensor_id, r.sensor_key, r.temperature, r.recorded_at
              FROM public.sensor_readings r
              WHERE r.recorded_at > pg_catalog.now() - INTERVAL '90 days' AND r.sensor_key IS NOT NULL
              ORDER BY r.sensor_id, r.sensor_key, r.id DESC) s
        ORDER BY s.recorded_at DESC LIMIT 1000;
END $$;
REVOKE ALL ON FUNCTION public.sensor_list(TEXT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.sensor_list(TEXT) TO anon;
