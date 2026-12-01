-- FrostGuard Cold Chain Monitoring - Supabase PostgreSQL Schema
-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)

-- 1. Vehicles table (stores latest state of each fleet lorry)
CREATE TABLE IF NOT EXISTS vehicles (
    vehicle_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    driver TEXT,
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
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Telemetry logs table (stores historical temperature & GPS readings)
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
    recorded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_vehicle_time
    ON telemetry_logs (vehicle_id, recorded_at DESC);

-- 3. Alerts table (stores temperature excursions and door/battery alerts)
CREATE TABLE IF NOT EXISTS alerts (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE CASCADE,
    alert_level TEXT NOT NULL,
    message TEXT NOT NULL,
    temp_mid NUMERIC,
    resolved BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at
    ON alerts (created_at DESC);
