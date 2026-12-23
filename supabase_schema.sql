-- FrostGuard Cold Chain Monitoring - Supabase PostgreSQL Schema
-- Run all of this once in Supabase -> SQL Editor -> New query -> Run. Safe to re-run.
--
-- The key that the app and other dashboards use is public, so with it these tables can only be read.
-- The app also has a secret, and saves through the functions in supabase_fleet.sql.

-- 1. Vehicles: latest state of each lorry ----------------------------------------
CREATE TABLE IF NOT EXISTS vehicles (
    vehicle_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    driver TEXT,                              -- kept empty, as are the phone and cargo value: this table is public
    driver_phone TEXT,
    product TEXT,
    cargo_load_kg NUMERIC,
    cargo_val_inr NUMERIC,
    route_name TEXT,
    status_label TEXT,
    condition TEXT,
    alert_level TEXT,
    temp_front NUMERIC,
    temp_mid NUMERIC,
    temp_rear NUMERIC,
    humidity NUMERIC,
    speed_kmh NUMERIC,
    battery_percent NUMERIC,
    door_status TEXT,
    lat NUMERIC,
    lng NUMERIC,
    source TEXT DEFAULT 'simulated',          -- 'sensor' = real ESP32/Arduino data
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Telemetry logs: every reading over time -------------------------------------
CREATE TABLE IF NOT EXISTS telemetry_logs (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE CASCADE,
    temp_front NUMERIC,
    temp_mid NUMERIC,
    temp_rear NUMERIC,
    humidity NUMERIC,
    speed_kmh NUMERIC,
    battery_percent NUMERIC,
    door_status TEXT,
    lat NUMERIC,
    lng NUMERIC,
    condition TEXT,
    source TEXT DEFAULT 'simulated',
    recorded_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_telemetry_vehicle_time ON telemetry_logs (vehicle_id, recorded_at DESC);

-- 3. Alerts: one row each time a lorry enters Warning / Critical -----------------
CREATE TABLE IF NOT EXISTS alerts (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE CASCADE,
    alert_level TEXT NOT NULL,
    message TEXT NOT NULL,
    temp_mid NUMERIC,
    resolved BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts (created_at DESC);

-- In case the tables already existed from an older version of this file
ALTER TABLE vehicles       ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'simulated';
ALTER TABLE telemetry_logs ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'simulated';

-- 4. Row Level Security -----------------------------------------------------------
ALTER TABLE vehicles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts         ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public read vehicles"     ON vehicles;
DROP POLICY IF EXISTS "public read telemetry"    ON telemetry_logs;
DROP POLICY IF EXISTS "public read alerts"       ON alerts;
DROP POLICY IF EXISTS "app insert vehicles"      ON vehicles;
DROP POLICY IF EXISTS "app update vehicles"      ON vehicles;
DROP POLICY IF EXISTS "app insert telemetry"     ON telemetry_logs;
DROP POLICY IF EXISTS "app insert alerts"        ON alerts;

-- Other dashboards, such as ChillTrack, may read. Nobody can add, change or delete with the public key:
-- the website does that through the functions in supabase_fleet.sql.
CREATE POLICY "public read vehicles"  ON vehicles       FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public read telemetry" ON telemetry_logs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public read alerts"    ON alerts         FOR SELECT TO anon, authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON vehicles, telemetry_logs, alerts FROM anon, authenticated;
REVOKE ALL ON SEQUENCE telemetry_logs_id_seq, alerts_id_seq FROM anon, authenticated;

-- 5. Realtime (lets other dashboards, e.g. ChillTrack, receive changes instantly) --
DO $$ BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE vehicles;       EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE alerts;         EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE telemetry_logs; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;
