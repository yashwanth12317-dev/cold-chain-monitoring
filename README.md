# Boomerang Logistics &bull; Kongu Fleet Cold Chain Real-Time Operations Center

**Company / Partner:** Boomerang Cold Chain Logistics  
**Operational Belt:** Kongu Region, Tamil Nadu (Coimbatore, Tirupur, Erode, Salem, Namakkal, Nilgiris/Ooty, Karur)   
**Dashboard URL:** `http://127.0.0.1:5050`  

---

## 1. Owner's Real-Time Operational Overview

Designed exclusively as an **Executive Fleet Owner's Real-Time Control Center**, this interface strips away technical hardware setup clutter to display solely the live operational data the fleet owner needs to know:
- **No historical simulation sliders or past/present toggles** &mdash; a 100% pure real-time data stream updating every 1.5 seconds.
- **Concurrent Multiple Transport Lorries** traversing the Kongu logistics corridor in Tamil Nadu.
- **3 Dedicated Temperature Detectors per Vehicle:**
  1. **Detector 1 ($T_1$) &ndash; Front (Chiller Air Outlet):** Measures refrigeration delivery temperature.
  2. **Detector 2 ($T_2$) &ndash; Middle (Cargo Core Mass):** Measures preservation of the bulk ice cream core.
  3. **Detector 3 ($T_3$) &ndash; Rear (Back Door Zone):** Directly monitors thermal ingress and door seal integrity.

---

## 2. Kongu Region Fleet Lorries

| Vehicle ID | Lorry Name | Route (Kongu Belt) | Status | Driver & Contact |
| :--- | :--- | :--- | :--- | :--- |
| **`TN-38-CC-101`** | Kongu Express 1 | **Coimbatore $\rightarrow$ Tirupur $\rightarrow$ Erode** (NH544) | <span style="color:#10b981">SAFE</span> | M. Senthil Kumar (`+91 94431 22891`) |
| **`TN-33-CC-204`** | Erode Cold Carrier 2 | **Erode Hub $\rightarrow$ Perundurai $\rightarrow$ Salem Depot** (NH544 Bypass) | <span style="color:#ef4444">CRITICAL (Door Open)</span> | K. Murugan (`+91 98422 71045`) |
| **`TN-28-CC-415`** | Namakkal Cold Liner 3 | **Namakkal Dairy Belt $\rightarrow$ Karur Cold Bay** (NH44) | <span style="color:#f59e0b">WARNING</span> | P. Ramesh (`+91 97890 33412`) |
| **`TN-43-CC-309`** | Nilgiris Mountain Vault 4 | **Nilgiris/Ooty $\rightarrow$ Mettupalayam $\rightarrow$ Coimbatore Hub** | <span style="color:#10b981">SAFE</span> | A. Balaji (`+91 99441 55620`) |

---

## 3. Real-Time Graphs Incorporating 3 Temperature Detectors

1. **Graph 1: 3-Detector Real-Time Thermal Multi-Line ($T_1, T_2, T_3$):**
   * Plotted simultaneously with Safe ($-18.0^\circ\text{C}$), Warning ($-15.0^\circ\text{C}$), and Critical Thawing ($-10.0^\circ\text{C}$) reference lines.
2. **Graph 2: Thermal Gradient & Airflow Distribution ($\Delta T = T_3 - T_1$):**
   * Measures thermal disparity between the rear door and front chiller. $\Delta T > 3.0^\circ\text{C}$ flags cargo ventilation blockage or door seal leaks.
3. **Graph 3: Kongu Fleet Comparative Real-Time Temperatures:**
   * Plots the real-time average temperature curves of all 4 Kongu transport lorries concurrently.
4. **Graph 4: Moisture Ingress & Rear Door Influx Correlation:**
   * Real-time physical correlation between door opening events and humidity/rear probe ($T_3$) temperature spikes.

---

## 4. Quick Start Guide

### Launch Dashboard
* Double-click [start_dashboard.bat](file:///c:/Users/Dakshana%20Sri/OneDrive/Desktop/cold%20chain/start_dashboard.bat) or run [run_dashboard.ps1](file:///c:/Users/Dakshana%20Sri/OneDrive/Desktop/cold%20chain/run_dashboard.ps1).
* Opens directly at `http://127.0.0.1:5050`.

### Ingest Data from Hardware
Send live sensor data directly to `POST http://127.0.0.1:5050/api/telemetry` with:
```json
{
  "sensor_id": "FG-SENSOR-01",
  "sensor_key": "copy it from the website",
  "temp_front": -20.5,
  "temp_mid": -19.2,
  "temp_rear": -14.0,
  "humidity": 82.0,
  "door_status": "Open",
  "battery_percent": 95.0,
  "gps_lat": 11.3410,
  "gps_lng": 77.7172,
  "speed_kmh": 0.0
}
```
Give every sensor its own `sensor_id`: on the website choose **Edit truck**, **Sensor in this truck**, **Type a sensor ID**. The form then shows that sensor's `sensor_key` to copy into the device. A reading without the right key is refused (`sensor_keys.py`). If a key leaks, give the device a new ID. The **Sensors** list on the Fleet page shows every sensor that has reported with its key, and there you can move a sensor to another truck. Older sensors that send a number plate as `vehicle_id` still work, with a key: the plate is their ID.

The Waveshare ESP32-S3 SIM7670G device ([arduino/frostguard_supabase](arduino/frostguard_supabase/frostguard_supabase.ino)) writes **straight to Supabase** instead, into the `sensor_readings` table. Its Supabase key may only add readings there, and the website ignores a row without the right `sensor_key`. The website picks up new ones every few seconds and shows them on the truck the sensor was chosen for. It sends temperature, GPS, speed and its battery level. Run [supabase_sensor_readings.sql](supabase_sensor_readings.sql) once to set this up, and again after an update that changes it, **before** loading the new sketch into a device.

---

## 5. Warehouse section

* The **Warehouses** tab of the dashboard, next to Live, Fleet, Trips and Alerts. Every warehouse also has its own address, for example `/warehouse/salem`.
* Click a truck there to open its details, the same panel as in Fleet.
* Add and edit warehouses, rooms, trucks and trips from the page itself. Each account changes and removes only its own.
* There are no warehouse sensors yet. The owner sees **sample data** made in `warehouse.py`; for every other account the rooms say that no sensor is installed. The arriving and departing trucks come from the same live fleet as the truck dashboard.

---

## 6. Accounts and saved entries

* Anyone can create an account at `/signup` with a Gmail address and a FrostGuard password, and is signed in at once. The address is not checked by email. The owner (`DASHBOARD_USERNAME`) sees and removes people on `/people`.
* **Every account has its own private space** (`spaces.py`): its own trucks, trips, warehouses, sensors and alerts, starting empty. The built-in fleet and everything saved before this belong to the owner. A member's sensor IDs start with a code of their own (shown when choosing a sensor), which decides whose readings they are. Run [supabase_spaces.sql](supabase_spaces.sql) once (and again after an update that changes it); it keeps members' readings apart from the owner's.
* **Only the owner's space has made-up readings.** In every other account a value stays empty until a real sensor sends it: no simulated temperature, humidity, door, battery, speed, position, arrival time, chart, alert or CSV row. A sensor with one probe shows one temperature.
* A **truck** holds its plate, name, colour, sensor, temperature limits and where it is parked. A **trip** holds from, to, driver and cargo. A truck has one running trip at a time; ending it parks the truck at its destination.
* **Alerts** (`alerts.py`): a truck has at most one open alert, for a temperature outside its limits, an open door, or a sensor that worked and has been silent for 5 minutes. After it is acknowledged the same trouble stays quiet until it has been over for 2 minutes or gets worse. Open and resolved alerts survive a restart.
* All times on screen are India time (`clock.py`).
* The owner's fleet is saved in `vehicles`, `telemetry_logs` and `alerts`. With the public key these can only be read, and the driver, phone and cargo value are left empty there. The website saves through [supabase_fleet.sql](supabase_fleet.sql), which needs `APP_STORE_SECRET`.
* The owner's login name and password hash are set in Render's Environment page, never in this repository.
* Trucks, trips, warehouses and accounts added in the browser are saved in Supabase. Run `supabase_app_records.sql` once (and again after an update that changes it), then set `APP_STORE_SECRET` in Render to a long random value whose SHA-256 hash is in `private.app_secret`. Without it the site runs, but saving is refused.
* On a laptop without Supabase they go to `app_data.json`.
* Tests: `python -m unittest discover tests`
