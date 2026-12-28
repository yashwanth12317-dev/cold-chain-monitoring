-- FrostGuard: how the website saves and reads the owner's fleet.
-- Run in Supabase -> SQL Editor, after supabase_schema.sql and supabase_app_records.sql. Safe to re-run.
--
-- The app's Supabase key is public, so it must not be able to change vehicles, telemetry_logs or alerts by
-- itself. These functions do it, and they only work for a caller that also knows APP_STORE_SECRET.

-- Saves the latest state of one lorry and adds it as a reading.
CREATE OR REPLACE FUNCTION public.fleet_save(p_secret TEXT, p_vehicle TEXT, p_data JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d RECORD;
BEGIN
    PERFORM private.check_app_secret(p_secret);
    SELECT * INTO d FROM pg_catalog.jsonb_to_record(p_data) AS x(
        name TEXT, product TEXT, cargo_load_kg NUMERIC, route_name TEXT, status_label TEXT, condition TEXT, alert_level TEXT,
        temp_front NUMERIC, temp_mid NUMERIC, temp_rear NUMERIC, humidity NUMERIC, speed_kmh NUMERIC, battery_percent NUMERIC,
        door_status TEXT, lat NUMERIC, lng NUMERIC, source TEXT, at TIMESTAMPTZ);
    -- driver, driver_phone and cargo_val_inr are emptied: other websites may read this table
    INSERT INTO public.vehicles AS v (vehicle_id, name, driver, driver_phone, product, cargo_load_kg, cargo_val_inr, route_name, status_label,
        condition, alert_level, temp_front, temp_mid, temp_rear, humidity, speed_kmh, battery_percent, door_status, lat, lng, source, updated_at)
    VALUES (p_vehicle, d.name, NULL, NULL, d.product, d.cargo_load_kg, NULL, d.route_name, d.status_label,
        d.condition, d.alert_level, d.temp_front, d.temp_mid, d.temp_rear, d.humidity, d.speed_kmh, d.battery_percent, d.door_status, d.lat, d.lng, d.source, d.at)
    ON CONFLICT (vehicle_id) DO UPDATE SET
        name = excluded.name, driver = NULL, driver_phone = NULL, product = excluded.product, cargo_load_kg = excluded.cargo_load_kg,
        cargo_val_inr = NULL, route_name = excluded.route_name, status_label = excluded.status_label, condition = excluded.condition,
        alert_level = excluded.alert_level, temp_front = excluded.temp_front, temp_mid = excluded.temp_mid, temp_rear = excluded.temp_rear,
        humidity = excluded.humidity, speed_kmh = excluded.speed_kmh, battery_percent = excluded.battery_percent,
        door_status = excluded.door_status, lat = excluded.lat, lng = excluded.lng, source = excluded.source, updated_at = excluded.updated_at;
    INSERT INTO public.telemetry_logs (vehicle_id, temp_front, temp_mid, temp_rear, humidity, speed_kmh, battery_percent, door_status,
        lat, lng, condition, source, recorded_at)
    VALUES (p_vehicle, d.temp_front, d.temp_mid, d.temp_rear, d.humidity, d.speed_kmh, d.battery_percent, d.door_status,
        d.lat, d.lng, d.condition, d.source, d.at);
END $$;

CREATE OR REPLACE FUNCTION public.fleet_alert(p_secret TEXT, p_vehicle TEXT, p_level TEXT, p_message TEXT, p_temp NUMERIC) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    INSERT INTO public.alerts (vehicle_id, alert_level, message, temp_mid) VALUES (p_vehicle, p_level, p_message, p_temp);
END $$;

-- The latest p_limit readings of one lorry since p_since, oldest first.
CREATE OR REPLACE FUNCTION public.fleet_history(p_secret TEXT, p_vehicle TEXT, p_since TIMESTAMPTZ, p_limit INT)
RETURNS TABLE (recorded_at TIMESTAMPTZ, temp_front NUMERIC, temp_mid NUMERIC, temp_rear NUMERIC, source TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.check_app_secret(p_secret);
    RETURN QUERY
        SELECT l.recorded_at, l.temp_front, l.temp_mid, l.temp_rear, l.source
        FROM (SELECT t.* FROM public.telemetry_logs t
              WHERE t.vehicle_id = p_vehicle AND t.recorded_at >= p_since
              ORDER BY t.recorded_at DESC LIMIT p_limit) l
        ORDER BY l.recorded_at;
END $$;

REVOKE ALL ON FUNCTION public.fleet_save(TEXT, TEXT, JSONB) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.fleet_alert(TEXT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.fleet_history(TEXT, TEXT, TIMESTAMPTZ, INT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_save(TEXT, TEXT, JSONB) TO anon;
GRANT EXECUTE ON FUNCTION public.fleet_alert(TEXT, TEXT, TEXT, TEXT, NUMERIC) TO anon;
GRANT EXECUTE ON FUNCTION public.fleet_history(TEXT, TEXT, TIMESTAMPTZ, INT) TO anon;
