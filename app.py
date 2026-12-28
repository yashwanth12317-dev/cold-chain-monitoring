import os
import json
import time
import math
import random
import threading
import secrets
from datetime import datetime, timedelta, timezone
import requests
from itsdangerous import BadSignature, URLSafeSerializer
import pandas as pd
import numpy as np
from flask import Flask, request, jsonify, render_template, send_file, send_from_directory, session, redirect, url_for
from flask_cors import CORS

app = Flask(__name__, template_folder='templates', static_folder='static')
app.config['TEMPLATES_AUTO_RELOAD'] = True
CORS(app)

os.makedirs('templates', exist_ok=True)
os.makedirs('static', exist_ok=True)

# Load local .env if present
env_file = os.path.join(os.path.dirname(__file__), ".env")
if os.path.exists(env_file):
    try:
        with open(env_file, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except Exception:
        pass

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEOAPIFY_API_KEY = os.environ.get("GEOAPIFY_API_KEY", "")

# ---------------------------------------------------------------------------
# DASHBOARD LOGIN
# One account, configured by environment variables (in Render's Environment page, or .env locally):
#   DASHBOARD_USERNAME       login ID
#   DASHBOARD_PASSWORD_HASH  werkzeug hash — make one with: python scripts/make_password_hash.py
#   FLASK_SECRET_KEY         signs the session cookie (Render generates it)
# If the hash is missing, nobody can log in (fails closed).
# ---------------------------------------------------------------------------
DASHBOARD_USERNAME = os.environ.get("DASHBOARD_USERNAME", "").strip()
DASHBOARD_PASSWORD_HASH = os.environ.get("DASHBOARD_PASSWORD_HASH", "").strip()
app.secret_key = os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=bool(os.environ.get("RENDER")),  # HTTPS on Render
)
# Logins end when the browser closes (session cookie, never "permanent").
# Backstop for browsers that restore cookies on reopen: a login is also only
# valid for SESSION_MAX_AGE_SEC. Bump SESSION_VERSION to sign everyone out.
SESSION_MAX_AGE_SEC = 12 * 3600
SESSION_VERSION = 2

# Paths reachable without logging in. /api/telemetry is for ESP32/Arduino sensors, which
# send their own key instead (sensor_keys.py).
PUBLIC_PATHS = {"/login", "/healthz", "/api/telemetry", "/manifest.json", "/sw.js", "/favicon.ico",
                "/robots.txt", "/sitemap.xml", "/signup", "/api/signup"}
SITE_URL = "https://frostguard.onrender.com"  # keep in step with frontend/index.html
PUBLIC_PREFIXES = ("/static/icons/", "/static/app/")  # built React assets hold no data

# Wrong passwords are counted per visitor and per account, so changing address does not give more tries on
# one account. A browser that signed in to the account before has its own count: strangers can't lock it out.
LOGIN_MAX_FAILS = 5
ACCOUNT_MAX_FAILS = 20
LOGIN_LOCK_SEC = 300
LOGIN_FORGET_SEC = 900
_login_fails = {}  # who -> [fail_count, locked_until, time of the last one]
_login_lock = threading.Lock()
KNOWN_COOKIE = "fg_known"
KNOWN_COOKIE_AGE_SEC = 180 * 86400

from supabase_db import db
import accounts
import alerts
import entries
import sensor_keys
import spaces
import warehouse
from clock import india
from spaces import get_route_position, state_lock
from store import StoreError, store

# ---------------------------------------------------------------------------
# KONGU REGION, TAMIL NADU COLD CHAIN HUBS & ACCURATE HIGHWAY ROAD WAYPOINTS
# ---------------------------------------------------------------------------
KONGU_HUBS = {
    "coimbatore": {"name": "Coimbatore Mega Dairy Hub", "lat": 11.0168, "lng": 76.9558, "city": "Coimbatore", "type": "Origin Plant"},
    "tirupur":    {"name": "Tirupur Cold Distribution Bay", "lat": 11.1085, "lng": 77.3411, "city": "Tirupur", "type": "Waypoint Bay"},
    "perundurai": {"name": "Perundurai SIPCOT Cold Vault", "lat": 11.2750, "lng": 77.5850, "city": "Perundurai", "type": "Transit Depot"},
    "erode":      {"name": "Erode Regional Cold Storage", "lat": 11.3410, "lng": 77.7172, "city": "Erode", "type": "Regional Depot"},
    "salem":      {"name": "Salem Central Refrigerated Terminal", "lat": 11.6643, "lng": 78.1460, "city": "Salem", "type": "Mega Terminal"},
    "namakkal":   {"name": "Namakkal Cold Chain Transfer Base", "lat": 11.2189, "lng": 78.1674, "city": "Namakkal", "type": "Dairy Terminal"},
    "karur":      {"name": "Karur Perishables Bay", "lat": 10.9601, "lng": 78.0766, "city": "Karur", "type": "Regional Hub"},
    "ooty":       {"name": "Nilgiris High-Altitude Cold Vault", "lat": 11.4102, "lng": 76.6950, "city": "Ooty", "type": "Hardening Plant"}
}

# 4 Active Refrigerated Transport Lorries matching FrostGuard Fleet Control
FLEET_LORRIES = {
    "TN-33-CC-204": {
        "vehicle_id": "TN-33-CC-204",
        "name": "Erode Cold Carrier 2",
        "driver": "K. Murugan",
        "driver_phone": "+91 98422 71045",
        "product": "Dairy Soft Ice Cream & Bars",
        "cargo_load_kg": 4800,
        "cargo_val_inr": 432000,
        "route_name": "Erode Hub -> Perundurai -> Salem Depot (NH544 Bypass)",
        "route_color": "#6366f1", # Indigo
        "waypoints": [
            [11.3410, 77.7172], # Erode Depot
            [11.3900, 77.7400], # Chithode
            [11.4450, 77.7780], # Bhavani / Kumarapalayam
            [11.4880, 77.8720], # Sankari Toll
            [11.5300, 77.9600], # Magudanchavadi
            [11.5900, 78.0400], # Ariyanoor
            [11.6643, 78.1460]  # Salem Central Terminal
        ],
        "progress": 0.55,
        "speed_kmh": 48.0,
        "door_status": "Closed",
        "battery_percent": 95.0,
        "temp_front": -21.2,
        "temp_mid": -20.4,
        "temp_rear": -19.6,
        "humidity": 74.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "On Route",
        "eta": "1h 20m",
        "active": True
    },
    "TN-38-CC-181": {
        "vehicle_id": "TN-38-CC-181",
        "name": "Kongu Express 1",
        "driver": "M. Senthil Kumar",
        "driver_phone": "+91 94431 22891",
        "product": "Ice Cream Pints",
        "cargo_load_kg": 5200,
        "cargo_val_inr": 468000,
        "route_name": "Coimbatore -> Tirupur -> Erode (NH544)",
        "route_color": "#3b82f6", # Blue
        "waypoints": [
            [11.0168, 76.9558], # Coimbatore Hub
            [11.0420, 77.0300], # Singanallur
            [11.0650, 77.1050], # Neelambur
            [11.1300, 77.2000], # Karumathampatti
            [11.1900, 77.2700], # Avinashi Bypass
            [11.1085, 77.3411], # Tirupur Cold Bay
            [11.1850, 77.4400], # Kunnathur Rd
            [11.2750, 77.5850], # Perundurai SIPCOT
            [11.3410, 77.7172]  # Erode Depot
        ],
        "progress": 0.15,
        "speed_kmh": 0.0,
        "door_status": "Closed",
        "battery_percent": 98.0,
        "temp_front": -19.8,
        "temp_mid": -18.7,
        "temp_rear": -17.6,
        "humidity": 71.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "At Depot",
        "eta": "2h 10m",
        "active": True
    },
    "TN-43-CC-309": {
        "vehicle_id": "TN-43-CC-309",
        "name": "Nilgiris Mountain Vault 4",
        "driver": "A. Balaji",
        "driver_phone": "+91 99441 55620",
        "product": "Artisanal Ice Cream",
        "cargo_load_kg": 3600,
        "cargo_val_inr": 324000,
        "route_name": "Nilgiris/Ooty -> Mettupalayam -> Coimbatore Hub (NH181)",
        "route_color": "#10b981", # Emerald
        "waypoints": [
            [11.4102, 76.6950], # Ooty Vault
            [11.3700, 76.7500], # Aruvankadu
            [11.3530, 76.7950], # Coonoor Ghats
            [11.3100, 76.8800], # Burliyar
            [11.2995, 76.9427], # Mettupalayam
            [11.2100, 76.9450], # Karamadai
            [11.1200, 76.9500], # Thudiyalur
            [11.0168, 76.9558]  # Coimbatore Hub
        ],
        "progress": 0.35,
        "speed_kmh": 42.0,
        "door_status": "Closed",
        "battery_percent": 96.0,
        "temp_front": -22.5,
        "temp_mid": -21.5,
        "temp_rear": -20.5,
        "humidity": 68.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "On Route",
        "eta": "3h 05m",
        "active": True
    },
    "TN-41-CC-276": {
        "vehicle_id": "TN-41-CC-276",
        "name": "Namakkal Cold Liner 3",
        "driver": "P. Ramesh",
        "driver_phone": "+91 97890 33412",
        "product": "Frozen Dairy Desserts",
        "cargo_load_kg": 4400,
        "cargo_val_inr": 396000,
        "route_name": "Namakkal Dairy Belt -> Karur Cold Bay (NH44)",
        "route_color": "#f59e0b", # Amber
        "waypoints": [
            [11.2189, 78.1674], # Namakkal Base
            [11.1600, 78.1400], # Keerambur
            [11.1000, 78.0800], # Paramathi
            [11.0500, 78.0100], # Velur Cauvery Bridge
            [10.9900, 78.0400], # Vangal Road
            [10.9601, 78.0766]  # Karur Bay
        ],
        "progress": 0.45,
        "speed_kmh": 32.0,
        "door_status": "Closed",
        "battery_percent": 90.0,
        "temp_front": -20.1,
        "temp_mid": -19.2,
        "temp_rear": -18.3,
        "humidity": 75.0,
        "alert_level": "Warning",
        "condition": "Delayed",
        "refreezing_detected": "No",
        "status_label": "Delayed",
        "eta": "4h 30m",
        "active": True
    },
    "TN-38-CC-512": {
        "vehicle_id": "TN-38-CC-512",
        "name": "Pollachi Glacier Runner 5",
        "driver": "S. Karthikeyan",
        "driver_phone": "+91 94878 33201",
        "product": "Kulfi & Frozen Yogurt",
        "cargo_load_kg": 3800,
        "cargo_val_inr": 342000,
        "route_name": "Pollachi -> Palladam -> Tirupur Cold Bay",
        "route_color": "#8b5cf6", # Violet
        "waypoints": [
            [10.6600, 77.0082], # Pollachi Cold Vault
            [10.7200, 77.0800], # Kinathukadavu
            [10.8100, 77.1500], # Madukkarai Bypass
            [10.9200, 77.2200], # Palladam Junction
            [11.0100, 77.2800], # Mangalam Rd
            [11.1085, 77.3411]  # Tirupur Cold Bay
        ],
        "progress": 0.30,
        "speed_kmh": 52.0,
        "door_status": "Closed",
        "battery_percent": 94.5,
        "temp_front": -21.8,
        "temp_mid": -20.6,
        "temp_rear": -19.9,
        "humidity": 70.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "On Route",
        "eta": "1h 45m",
        "active": True
    },
    "TN-33-CC-618": {
        "vehicle_id": "TN-33-CC-618",
        "name": "Salem Express Frost 6",
        "driver": "R. Venkatesh",
        "driver_phone": "+91 98765 41230",
        "product": "Premium Gelato & Sorbet",
        "cargo_load_kg": 2800,
        "cargo_val_inr": 504000,
        "route_name": "Salem -> Attur -> Kallakurichi (SH-79)",
        "route_color": "#ec4899", # Pink
        "waypoints": [
            [11.6643, 78.1460], # Salem Central Terminal
            [11.6000, 78.3000], # Vazhapadi
            [11.5800, 78.4500], # Thalaivasal
            [11.5960, 78.6000], # Attur Cold Hub
            [11.6500, 78.7500], # Gangavalli
            [11.7400, 78.9600]  # Kallakurichi Bay
        ],
        "progress": 0.60,
        "speed_kmh": 55.0,
        "door_status": "Closed",
        "battery_percent": 92.0,
        "temp_front": -20.8,
        "temp_mid": -19.5,
        "temp_rear": -18.4,
        "humidity": 73.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "On Route",
        "eta": "2h 35m",
        "active": True
    },
    "TN-39-CC-735": {
        "vehicle_id": "TN-39-CC-735",
        "name": "Dharapuram Chill Van 7",
        "driver": "V. Manikandan",
        "driver_phone": "+91 90030 67845",
        "product": "Frozen Milk & Butter",
        "cargo_load_kg": 5800,
        "cargo_val_inr": 522000,
        "route_name": "Dharapuram -> Udumalpet -> Palani (SH-83)",
        "route_color": "#14b8a6", # Teal
        "waypoints": [
            [10.7330, 77.5320], # Dharapuram Cold Store
            [10.6200, 77.4000], # Kangeyam
            [10.5800, 77.2500], # Udumalpet Hub
            [10.4500, 77.5200], # Palani Junction
            [10.4300, 77.5500]  # Palani Cold Depot
        ],
        "progress": 0.50,
        "speed_kmh": 44.0,
        "door_status": "Open",
        "battery_percent": 87.5,
        "temp_front": -17.2,
        "temp_mid": -14.8,
        "temp_rear": -9.5,
        "humidity": 88.0,
        "alert_level": "Critical",
        "condition": "Thawing Risk",
        "refreezing_detected": "No",
        "status_label": "Critical",
        "eta": "3h 15m",
        "active": True
    },
    "TN-28-CC-890": {
        "vehicle_id": "TN-28-CC-890",
        "name": "Karur River Cold 8",
        "driver": "J. Suresh Babu",
        "driver_phone": "+91 94432 89012",
        "product": "Ice Cream Cakes & Novelties",
        "cargo_load_kg": 3200,
        "cargo_val_inr": 576000,
        "route_name": "Karur -> Dindigul -> Madurai (NH44 South)",
        "route_color": "#f97316", # Orange
        "waypoints": [
            [10.9601, 78.0766], # Karur Bay
            [10.8500, 78.0300], # Kulithalai
            [10.7000, 77.9800], # Manapparai
            [10.5200, 77.9600], # Natham Cross
            [10.3700, 78.0000], # Dindigul Cold Hub
            [9.9252, 78.1198]   # Madurai Terminal
        ],
        "progress": 0.22,
        "speed_kmh": 58.0,
        "door_status": "Closed",
        "battery_percent": 97.0,
        "temp_front": -22.0,
        "temp_mid": -21.2,
        "temp_rear": -20.1,
        "humidity": 67.0,
        "alert_level": "No Alert",
        "condition": "Safe",
        "refreezing_detected": "No",
        "status_label": "On Route",
        "eta": "5h 10m",
        "active": True
    }
}

# The owner's space: the fleet above and everything the owner adds. Other accounts have their own (spaces.py).
OWNER = spaces.Space("", FLEET_LORRIES, KONGU_HUBS, warehouse.WAREHOUSE_ROOMS)

def _load_spaces():
    OWNER.entries.apply_all()
    with state_lock:
        OWNER.load_alerts()
    accounts.open_spaces()

store.load(_load_spaces)

# Seconds a lorry stays on real sensor data after its last /api/telemetry post;
# after that it falls back to the simulation (e.g. if the Arduino loses Wi-Fi).
SENSOR_TIMEOUT_SEC = 30

def record(space, v, ts_str):
    """Add a lorry's current values to its history (call with state_lock held)."""
    vid, history = v["vehicle_id"], space.history[v["vehicle_id"]]
    new_point = {
        "timestamp": ts_str,
        "temp_front": v["temp_front"],
        "temp_mid": v["temp_mid"],
        "temp_rear": v["temp_rear"],
        "temp_avg": v["temp_avg"],
        "deviation": v["deviation"],
        "gradient": v["thermal_gradient"],
        "humidity": v["humidity"],
        "door_status": v["door_status"],
        "battery": v["battery_percent"]
    }
    history.append(new_point)
    if len(history) > 60:
        history.pop(0)

def battery_is_real(v):
    """True while a sensor is sending this truck's battery level, so it is not simulated."""
    return time.time() - v.get("battery_seen", 0) < SENSOR_TIMEOUT_SEC

def tick(space, ts_str):
    """Move one space on by a step: positions, simulated temperatures, history and alerts (call with state_lock held)."""
    if space.real_only:
        # Nothing is simulated here. Readings arrive in apply_reading(); this only notices when they stop.
        for v in space.fleet.values():
            if v["data_source"] == "sensor" and time.time() - v["sensor_last_seen"] >= SENSOR_TIMEOUT_SEC:
                v.update(data_source="offline", alert_level="No Data", condition="Sensor offline")
            elif v["data_source"] == "sensor":
                alerts.classify(v)      # its limits may have changed
            alerts.watch(space, v)
        return
    for vid, v in space.fleet.items():
        # A lorry with a real sensor (Arduino/ESP32) that reported recently is
        # left alone: no simulated movement or temperature drift. Derived
        # metrics, history and alerts below still run on its real readings.
        sensor_live = (time.time() - v.get("sensor_last_seen", 0)) < SENSOR_TIMEOUT_SEC
        v["data_source"] = "sensor" if sensor_live else "simulated"

        gps_live = (time.time() - v.get("gps_seen", 0)) < SENSOR_TIMEOUT_SEC

        if not v["trip_id"] or v["trip_started"]:
            # Parked, or on a trip someone started: the position follows the clock unless a sensor sends GPS
            if v["trip_id"]:
                entries.trip_clock(v, time.time())
            if not gps_live:
                v["gps_lat"], v["gps_lng"] = get_route_position(v["waypoints"], v["progress"])
            if not sensor_live:
                moving = v["trip_id"] and v["progress"] < 1
                v["speed_kmh"] = round(random.uniform(44.0, 56.0), 1) if moving else 0.0
        elif sensor_live:
            pass
        elif v["door_status"] == "Closed":
            v["progress"] += 0.004
            if v["progress"] > 1.0:
                v["progress"] = 0.02 # Loop along highway
            lat, lng = get_route_position(v["waypoints"], v["progress"])
            v["gps_lat"] = lat
            v["gps_lng"] = lng
            v["speed_kmh"] = round(random.uniform(44.0, 56.0), 1)
        else:
            v["speed_kmh"] = 0.0 # Halted while door open

        # Dynamics of 3 Temperature Detectors per Transport Lorry
        if sensor_live:
            pass
        elif space is OWNER and vid == "TN-33-CC-204" and (v["temp_min"], v["temp_max"]) == alerts.FROZEN:
            # Lorry 2: Incident near Salem Bypass (Rear Door Open)
            if v["door_status"] == "Open":
                v["temp_rear"] = min(-6.8, v["temp_rear"] + round(random.uniform(0.04, 0.15), 2))
                v["temp_mid"]  = min(-13.0, v["temp_mid"]  + round(random.uniform(0.02, 0.08), 2))
                v["temp_front"]= min(-15.8, v["temp_front"]+ round(random.uniform(0.01, 0.04), 2))
                v["humidity"]  = min(93.0, v["humidity"]  + round(random.uniform(0.1, 0.3), 1))
            else:
                v["temp_rear"] = max(-19.5, v["temp_rear"] - 0.15)
                v["temp_mid"]  = max(-20.5, v["temp_mid"]  - 0.10)
                v["temp_front"]= max(-22.0, v["temp_front"]- 0.08)
                v["humidity"]  = max(71.0, v["humidity"]  - 0.3)
        else:
            jitter = (random.random() - 0.5) * 0.15
            v["temp_front"] = round(v["temp_front"] + jitter, 1)
            v["temp_mid"]   = round(v["temp_mid"]   + jitter * 0.8, 1)
            v["temp_rear"]  = round(v["temp_rear"]  + jitter * 1.2, 1)
            v["humidity"]   = round(v["humidity"]   + (random.random() - 0.5) * 0.3, 1)

        v["temp_avg"] = round((v["temp_front"] + v["temp_mid"] + v["temp_rear"]) / 3.0, 2)
        v["thermal_gradient"] = round(v["temp_rear"] - v["temp_front"], 2)
        if not battery_is_real(v):
            v["battery_percent"] = max(10.0, round(v["battery_percent"] - 0.002, 2))

        alerts.classify(v)
        alerts.watch(space, v)
        record(space, v, ts_str)

# Background Real-Time Generator & Streamer
def live_stream_engine():
    while True:
        time.sleep(1.5) # Live tick every 1.5 seconds
        with state_lock:
            ts_str = india()
            for space in (OWNER, *spaces.MEMBERS.values()):
                tick(space, ts_str)
            snapshots = [dict(v) for v in OWNER.fleet.values()]
            for v in snapshots:
                if v["data_source"] == "sensor" and not battery_is_real(v):
                    v["battery_percent"] = None     # never save a made-up battery level as a sensor's
            raised = OWNER.raised[:]
            for space in (OWNER, *spaces.MEMBERS.values()):
                space.raised.clear()    # the alert log in Supabase is only for the owner's fleet

        # Save every lorry of the owner to Supabase (non-blocking; at most once a minute per lorry;
        # real sensor readings are saved instantly in /api/telemetry instead).
        # Runs whether or not anyone has the dashboard open.
        for snap in snapshots:
            db.sync_vehicle_and_telemetry(snap, min_interval_sec=60)
        for alert in raised:
            db.log_alert(alert)

ALERTS_SAVE_SEC = 2
ALERTS_RETRY_SEC = 30

def alerts_saver():
    """Save open and resolved alerts when they change, so a restart doesn't bring acknowledged ones back."""
    while True:
        time.sleep(ALERTS_SAVE_SEC)
        try:
            for space in (OWNER, *list(spaces.MEMBERS.values())):
                space.save_alerts()
        except StoreError:
            time.sleep(ALERTS_RETRY_SEC)

threading.Thread(target=alerts_saver, daemon=True).start()

stream_thread = threading.Thread(target=live_stream_engine, daemon=True)
stream_thread.start()

# ----------------- HTTP APIS -----------------

@app.after_request
def add_header(response):
    # Files of the website hold no data, so browsers may keep them: a second visit then loads almost nothing.
    if request.path.startswith("/static/app/") and not request.path.endswith(".html") and response.status_code in (200, 206, 304):
        named_by_content = request.path.startswith("/static/app/assets/")  # a new build gets new names
        response.headers['Cache-Control'] = ('public, max-age=31536000, immutable' if named_by_content
                                             else 'public, max-age=604800')
        return response
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, post-check=0, pre-check=0, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '-1'
    return response

def _client_ip():
    # A visitor can put anything in X-Forwarded-For. CF-Connecting-IP is set by Cloudflare, which is in front of
    # every Render site, and replaces what a visitor sends. Elsewhere there is no proxy to believe.
    if os.environ.get("RENDER"):
        return request.headers.get("CF-Connecting-IP") or request.headers.get("X-Forwarded-For", "").split(",")[0].strip() or "?"
    return request.remote_addr or "?"

def _known_browsers():
    return URLSafeSerializer(app.secret_key, salt="known-browser")

def _login_counters(username):
    """The counts a wrong password for this name adds to, with how many each allows."""
    name = accounts.login_key(username)
    try:
        known_for, browser = _known_browsers().loads(request.cookies.get(KNOWN_COOKIE, ""))
        if known_for == name:
            return {("browser", browser): LOGIN_MAX_FAILS}
    except (BadSignature, TypeError, ValueError):
        pass
    return {("visitor", _client_ip()): LOGIN_MAX_FAILS, ("account", name): ACCOUNT_MAX_FAILS}

def _locked_until(counters):
    with _login_lock:
        return max(_login_fails.get(who, [0, 0, 0])[1] for who in counters)

def _count_wrong_password(counters, now):
    """Add one to each count; returns when the lock ends, or 0 when there is none."""
    with _login_lock:
        for who in [w for w, f in _login_fails.items() if now - f[2] > LOGIN_FORGET_SEC]:
            del _login_fails[who]
        for who, allowed in counters.items():
            fails = _login_fails.get(who, [0])[0] + 1
            _login_fails[who] = [0, now + LOGIN_LOCK_SEC, now] if fails >= allowed else [fails, 0, now]
        return max(_login_fails[who][1] for who in counters)

def _session_valid():
    return (bool(session.get("user"))
            and session.get("v") == SESSION_VERSION
            and time.time() - session.get("login_at", 0) < SESSION_MAX_AGE_SEC
            and accounts.session_allowed(DASHBOARD_USERNAME))

def _sign_in(user):
    session.clear()
    accounts.start_session(user)
    session["v"] = SESSION_VERSION
    session["login_at"] = time.time()
    session.permanent = False  # cookie is deleted when the browser closes

def _safe_next(target):
    # Only allow redirects back into this site (blocks //evil.com and https://…)
    if target and target.startswith("/") and not target.startswith("//") and "\\" not in target:
        return target
    return url_for("index")

@app.before_request
def require_login():
    path = request.path
    if request.method == "OPTIONS" or path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES):
        return None
    if _session_valid():
        return None
    session.clear()
    if path.startswith("/api/"):
        return jsonify({"status": "error", "message": "Login required"}), 401
    if request.full_path == "/?":
        return redirect(url_for("login"))  # clean address for search engines; login goes to / anyway
    return redirect(url_for("login", next=request.full_path.rstrip("?")))

@app.route('/healthz')
def healthz():
    return jsonify({"status": "ok"})

SPA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "app")
SPA_INDEX = os.path.join(SPA_DIR, "index.html")

def _spa_ready():
    return os.path.exists(SPA_INDEX)

@app.route('/explorer')
def explorer():
    """3D Truck Explorer (React build). Requires sign-in like the rest of the dashboard."""
    if _spa_ready():
        return send_file(SPA_INDEX)
    return redirect(url_for("index"))

def my_space():
    """The only trucks, trips, warehouses, sensors and alerts the signed-in person may see or change."""
    if accounts.is_owner(DASHBOARD_USERNAME):
        return OWNER
    return spaces.open_member(accounts.space_code(store.records["account"][session["user"]]))

def owner_only():
    if not accounts.is_owner(DASHBOARD_USERNAME):
        raise entries.EntryError("Only the owner can use this.", status=403)

def _fleet_snapshot(space):
    with state_lock:
        return [dict(v) for v in space.fleet.values()]

app.register_blueprint(warehouse.create_blueprint(my_space, _fleet_snapshot))

@app.route('/warehouse')
@app.route('/warehouse/<wid>')
def warehouse_page(wid=None):
    """FrostGuard Warehouse (React build): the Warehouses tab of the dashboard, open at one warehouse."""
    if not _spa_ready():
        return redirect(url_for("index"))
    if wid is not None and wid not in my_space().rooms:
        return redirect(url_for("warehouse_page"))
    return send_file(SPA_INDEX)

app.register_blueprint(accounts.create_blueprint(DASHBOARD_USERNAME, _client_ip, _sign_in))
app.register_blueprint(entries.create_blueprint(
    my_space, lambda sensor: sensor_keys.make_key(_sensor_secret(), sensor), lambda sensor: spaces.for_sensor(sensor) is not None))

@app.errorhandler(entries.EntryError)
def entry_error(e):
    return jsonify({"ok": False, "message": e.message, "field": e.field}), e.status

@app.errorhandler(StoreError)
def store_error(e):
    return jsonify({"ok": False, "message": str(e)}), 503

@app.route('/signup')
def signup_page():
    if _session_valid() or not _spa_ready():
        return redirect(url_for("index"))
    return send_file(SPA_INDEX)

@app.route('/people')
def people_page():
    """The owner sees and removes accounts here (React build)."""
    if not _spa_ready() or not accounts.is_owner(DASHBOARD_USERNAME):
        return redirect(url_for("index"))
    return send_file(SPA_INDEX)

@app.route('/login', methods=['GET', 'POST'])
def login():
    next_url = _safe_next(request.values.get("next"))
    as_json = request.method == "POST" and request.is_json
    if request.method == "GET" and _spa_ready() and not request.args.get("classic"):
        if _session_valid():
            return redirect(next_url)
        return send_file(SPA_INDEX)
    if _session_valid():
        return redirect(next_url)

    error = None
    username = ""
    configured = bool(DASHBOARD_USERNAME and DASHBOARD_PASSWORD_HASH)
    info = "You've been logged out." if request.args.get("logged_out") else None

    if request.method == "POST":
        now = time.time()
        if as_json:
            body = request.get_json(silent=True) or {}
            username = str(body.get("username", "")).strip()[:200]
            password = str(body.get("password", ""))[:500]
        else:
            username = request.form.get("username", "").strip()[:200]
            password = request.form.get("password", "")[:500]
        counters = _login_counters(username)
        locked_until = _locked_until(counters)
        if not configured:
            error = "Sign-in is not set up on this server yet."
            status = 503
        elif locked_until > now:
            error = f"Too many attempts. Try again in {int(locked_until - now) // 60 + 1} min."
            status = 429
        else:
            user = accounts.verify(username, password, DASHBOARD_USERNAME, DASHBOARD_PASSWORD_HASH)
            if user:
                with _login_lock:
                    for who in counters:
                        _login_fails.pop(who, None)
                _sign_in(user)
                response = jsonify({"ok": True, "next": next_url}) if as_json else redirect(next_url)
                response.set_cookie(KNOWN_COOKIE, _known_browsers().dumps([accounts.login_key(username), secrets.token_hex(8)]),
                                    max_age=KNOWN_COOKIE_AGE_SEC, httponly=True, samesite="Lax", secure=app.config["SESSION_COOKIE_SECURE"])
                return response
            locked_until = _count_wrong_password(counters, now)
            error = ("Too many attempts. Try again in 5 min." if locked_until
                     else "Incorrect Gmail, login ID or password.")
            status = 429 if locked_until else 401
        time.sleep(0.4)  # slow down guessing a little
        if as_json:
            return jsonify({"ok": False, "message": error}), status

    return render_template("login.html", error=error, info=info, username=username,
                           next_url=next_url, configured=configured,
                           fleet_count=len(FLEET_LORRIES)), (401 if error else 200)

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for("login", logged_out=1))

@app.route('/api/me')
def api_me():
    return jsonify(accounts.me(DASHBOARD_USERNAME))

@app.route('/')
def index():
    """Premium console (React build); the classic dashboard stays at /classic."""
    if _spa_ready():
        return send_file(SPA_INDEX)
    return classic()

@app.route('/classic')
def classic():
    """The older dashboard, for the owner: it expects the built-in fleet."""
    if not accounts.is_owner(DASHBOARD_USERNAME):
        return redirect(url_for("index")) if _spa_ready() else ("Build the frontend first.", 503)
    me = accounts.me(DASHBOARD_USERNAME)
    return render_template('index.html', current_user={
        "name": me["name"],
        "role": me["role"],
        "avatar": me["name"][0].upper(),
    })

@app.route('/api/fleet/state', methods=['GET'])
def get_fleet_state():
    space = my_space()
    with state_lock:
        fleet = space.fleet
        active_vid = request.args.get('vehicle_id', space.active)
        if active_vid not in fleet:
            active_vid = next(iter(fleet), None)   # None while the space has no trucks

        total_lorries = len(fleet)
        lorries_safe = sum(1 for v in fleet.values() if v["alert_level"] == "No Alert")
        lorries_warn = sum(1 for v in fleet.values() if v["alert_level"] == "Warning")
        lorries_crit = sum(1 for v in fleet.values() if v["alert_level"] == "Critical")
        no_data = sum(1 for v in fleet.values() if v["alert_level"] == "No Data")
        door_open_count = sum(1 for v in fleet.values() if v["door_status"] == "Open")

        active_v = fleet.get(active_vid)
        active_hist = space.history.get(active_vid, [])[-45:]

        # Return full history dict for all vehicles so Graph 3 plots real multi-lorry curves!
        all_hist = {vid: hist[-45:] for vid, hist in space.history.items()}

        return jsonify({
            "timestamp": india(fmt="%Y-%m-%d %H:%M:%S"),
            "server_time": time.time(),
            "sensor_timeout_sec": SENSOR_TIMEOUT_SEC,
            "region": "Kongu Region, Tamil Nadu" if space is OWNER else "Your fleet",
            "fleet_summary": {
                "total_transports": total_lorries,
                "safe_count": lorries_safe,
                "warning_count": lorries_warn,
                "critical_count": lorries_crit,
                "no_data_count": no_data,
                "door_open_count": door_open_count
            },
            "hubs": space.hubs,
            "fleet": fleet,
            "active_vehicle_id": active_vid,
            "active_vehicle": active_v,
            "active_history": active_hist,
            "fleet_history": all_hist,
            "geoapify_api_key": GEOAPIFY_API_KEY,
            "past_trips": space.entries.past_trips(),
            "active_alerts": space.alerts,
            "audit_log": space.audit[:10]
        })

HISTORY_RANGES_MIN = {15, 60, 360, 1440}

@app.route('/api/telemetry/history', methods=['GET'])
def get_telemetry_history():
    """Zone temperatures for one lorry over a time range, read from Supabase: telemetry_logs for the
    owner, space_readings (real sensor readings only) for other accounts. Falls back to the in-memory live window when Supabase isn't reachable."""
    space = my_space()
    vid = request.args.get('vehicle_id', space.active)
    if vid not in space.fleet:
        return jsonify({"status": "error", "message": "Unknown vehicle_id"}), 404
    try:
        minutes = int(request.args.get('minutes', 60))
    except ValueError:
        minutes = 60
    if minutes not in HISTORY_RANGES_MIN:
        minutes = 60

    since = datetime.now(timezone.utc) - timedelta(minutes=minutes)
    rows = (db.fetch_history(vid, since.isoformat(), limit=1000) if space is OWNER
            else store.readings(space.code, vid, minutes) or None)
    if rows is not None:
        points = [{
            "t": r.get("recorded_at"),
            "temp_front": r.get("temp_front"),
            "temp_mid": r.get("temp_mid"),
            "temp_rear": r.get("temp_rear"),
            "source": r.get("source"),
        } for r in rows]
        return jsonify({"status": "ok", "source": "supabase", "vehicle_id": vid,
                        "minutes": minutes, "truncated": len(rows) >= 1000, "points": points})

    with state_lock:
        hist = list(space.history.get(vid, []))
    return jsonify({"status": "ok", "source": "memory", "vehicle_id": vid, "minutes": minutes,
                    "truncated": False,
                    "points": [{"t": p["timestamp"], "temp_front": p["temp_front"],
                                "temp_mid": p["temp_mid"], "temp_rear": p["temp_rear"]} for p in hist]})

@app.route('/api/db/status', methods=['GET'])
def get_db_status():
    owner_only()
    return jsonify(db.status())


@app.route('/api/config/geoapify', methods=['GET', 'POST'])
def config_geoapify():
    global GEOAPIFY_API_KEY
    if request.method == 'POST':
        owner_only()   # one key for the whole site
        data = request.get_json() or {}
        key = data.get("api_key", "").strip()
        GEOAPIFY_API_KEY = key
        # Also persist to .env
        try:
            env_path = os.path.join(os.path.dirname(__file__), ".env")
            lines = []
            found = False
            if os.path.exists(env_path):
                with open(env_path, "r", encoding="utf-8") as f:
                    for line in f:
                        if line.startswith("GEOAPIFY_API_KEY="):
                            lines.append(f"GEOAPIFY_API_KEY={key}\n")
                            found = True
                        else:
                            lines.append(line)
            if not found:
                lines.append(f"GEOAPIFY_API_KEY={key}\n")
            with open(env_path, "w", encoding="utf-8") as f:
                f.writelines(lines)
        except Exception:
            pass
        return jsonify({"status": "ok", "api_key": GEOAPIFY_API_KEY})
    return jsonify({"api_key": GEOAPIFY_API_KEY})

@app.route('/api/vehicle/select', methods=['POST'])
def select_vehicle():
    data = request.get_json() or {}
    vid = data.get("vehicle_id")
    alias_map = {"TN-38-CC-101": "TN-38-CC-181", "TN-28-CC-415": "TN-41-CC-276"}
    space = my_space()
    vid = vid if vid in space.fleet else alias_map.get(vid, vid)
    with state_lock:
        if vid in space.fleet:
            space.active = vid
            return jsonify({"status": "ok", "active_vehicle_id": vid})
        return jsonify({"status": "error", "message": "Vehicle not found"}), 404

def ask_gemini(prompt):
    """Gemini's answer, or None."""
    if not GEMINI_API_KEY:
        return None
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key={GEMINI_API_KEY}"
        resp = requests.post(url, json={"contents": [{"parts": [{"text": prompt}]}]}, headers={"Content-Type": "application/json"}, timeout=3)
        if resp.status_code == 200:
            return resp.json()['candidates'][0]['content']['parts'][0]['text']
    except Exception:
        pass
    return None

def real_advisory(v):
    """Advice for a member's truck, from what its sensor really sent and nothing else."""
    if v["data_source"] != "sensor" or v["temp_avg"] is None:
        return jsonify({"status": "no_data", "message": "There is no live temperature from a sensor in this truck, so there is nothing to check."}), 409
    known = [("Front", "temp_front", " C"), ("Rear", "temp_rear", " C"), ("Humidity", "humidity", "%"), ("Door", "door_status", ""), ("Speed", "speed_kmh", " km/h")]
    facts = [f"Temperature: {v['temp_avg']} C (limit {alerts.limit_text(v)})"] + [f"{name}: {v[key]}{unit}" for name, key, unit in known if v[key] is not None]
    if v["trip_id"]:
        facts += [f"Trip: {v['route_name']}", f"Cargo: {v['product']}, {v['cargo_load_kg']} kg", f"Driver: {v['driver']}"]
    text = ask_gemini(f"You advise the owner of refrigerated truck {v['vehicle_id']}. These are the only facts known:\n" + "\n".join(facts)
                      + "\nIn at most 4 short sentences say if the cargo is safe and what to do now. Never state a value that is not listed.")
    if not text:
        over = round(v["temp_avg"] - v["temp_max"], 1)
        under = round(v["temp_min"] - v["temp_avg"], 1) if v["temp_min"] is not None else 0
        text = "\n".join(facts) + "\n" + (f"It is {over} C warmer than the limit. Check the cooling unit and that the doors are shut." if over > 0
                                         else f"It is {under} C colder than the limit. Turn the cooling down before the cargo freezes." if under > 0
                                         else "It is within the limit. Nothing to do.")
    return jsonify({"status": "success", "vehicle_id": v["vehicle_id"], "advisory": text, "generated_at": india()})

@app.route('/api/ai/diagnose', methods=['POST'])
def ai_diagnose():
    space = my_space()
    data = request.get_json() or {}
    vid = data.get("vehicle_id", space.active)
    with state_lock:
        if vid not in space.fleet:
            return jsonify({"status": "error", "message": "Unknown vehicle_id"}), 404
        v = dict(space.fleet[vid])
    if space.real_only:
        return real_advisory(v)
    if not v["trip_id"]:  # parked: there is no driver or cargo to talk about
        v.update(driver="not assigned", driver_phone="truck is parked", product="None (parked)")

    prompt = f"""You are the Boomerang Cold Chain Fleet Intelligence Officer.
Analyze live telemetry for Refrigerated Transport Lorry {v['vehicle_id']} on route {v['route_name']} in India:
- Product: {v['product']} (Safe range: {alerts.limit_text(v)})
- Cargo Value: Rs. {v['cargo_val_inr']:,} ({v['cargo_load_kg']} kg)
- Detector 1 (Front/Chiller Air Delivery): {v['temp_front']} C
- Detector 2 (Middle/Cargo Core Center): {v['temp_mid']} C
- Detector 3 (Rear/Back Door Zone): {v['temp_rear']} C
- Thermal Gradient (Rear - Front): +{v['thermal_gradient']} C
- Compartment Door Status: {v['door_status']}
- Chamber Relative Humidity: {v['humidity']}%
- Transit Speed: {v['speed_kmh']} km/h
- Alert Level: {v['alert_level']} ({v['condition']})

Provide a 4-point executive advisory for the fleet owner:
1. ROOT-CAUSE DIAGNOSIS
2. QUALITY & TEXTURE RISK (Ice crystal coarsening)
3. IMMEDIATE DISPATCHER DIRECTIVE for driver {v['driver']} ({v['driver_phone']})
4. FINANCIAL EXPOSURE (Rs.)"""

    ai_text = ask_gemini(prompt)

    if not ai_text:
        if (v['temp_min'], v['temp_max']) != alerts.FROZEN:     # the texts below are about frozen cargo
            ai_text = (f"Temperature: {v['temp_avg']} C on average. The limit is {alerts.limit_text(v)}.\n"
                       + ("It is within the limit. Nothing to do." if v['alert_level'] == "No Alert"
                          else f"{v['condition']}. Call the driver, {v['driver']} ({v['driver_phone']}), and check the cooling unit and the doors."))
        elif v['temp_rear'] >= -10.0 or v['door_status'] == 'Open':
            ai_text = f"""1. ROOT-CAUSE DIAGNOSIS: Thermal breach in rear zone (+{v['thermal_gradient']}°C gradient). Rear detector heated to {v['temp_rear']}°C while front evaporator is at {v['temp_front']}°C. Direct warm air & moisture influx via unsecured rear door on {v['route_name']}.
2. QUALITY & TEXTURE RISK: High thawing hazard. Bulk core ({v['temp_mid']}°C) is softening. Re-cooling will cause Ostwald ripening (coarse ice crystal lattices), causing gritty mouthfeel and irreversible shelf life reduction.
3. IMMEDIATE DISPATCHER DIRECTIVE: Call driver {v['driver']} ({v['driver_phone']}) immediately. Secure rear door latches, switch Thermo King refrigeration to continuous maximum cooling override, and divert to the nearest cold warehouse if temp remains above -15°C after 15 min.
4. FINANCIAL EXPOSURE: High risk on total shipment value of ₹ {v['cargo_val_inr']:,}. Immediate intervention preserves core cargo."""
        else:
            ai_text = f"""1. ROOT-CAUSE DIAGNOSIS: Normal deep freeze operations. Chamber thermal gradient is balanced at +{v['thermal_gradient']}°C, indicating uniform airflow from front evaporator ({v['temp_front']}°C) across cargo core ({v['temp_mid']}°C) to rear ({v['temp_rear']}°C).
2. QUALITY & TEXTURE RISK: Optimal texture preservation. All 3 detectors maintain temperatures below the critical -18.0°C threshold. Zero recrystallization risk.
3. IMMEDIATE DISPATCHER DIRECTIVE: Lorry is on schedule along {v['route_name']}. Maintain current transit speed ({v['speed_kmh']} km/h). No operational intervention required.
4. FINANCIAL EXPOSURE: Cargo valuation of ₹ {v['cargo_val_inr']:,} (100% compliant and intact)."""

    return jsonify({
        "status": "success",
        "vehicle_id": vid,
        "advisory": ai_text,
        "generated_at": india()
    })

def apply_reading(sensor, payload, seen_at):
    """Show one real reading on the truck this sensor was chosen for, and save it.

    Returns (sensor, truck's vehicle_id), with None when the sensor is in no truck yet.
    A sensor names itself. Which truck it is in is chosen on the website, not in the sensor. A member's
    sensor starts with the code of their space, so it can only reach that space; the rest are the owner's.
    """
    alias_map = {"TN-38-CC-101": "TN-38-CC-181", "TN-28-CC-415": "TN-41-CC-276"}

    def num(key):
        val = payload.get(key)
        try:
            return float(val) if val is not None and math.isfinite(float(val)) else None
        except (TypeError, ValueError):
            return None

    tf, tm, tr = num("temp_front"), num("temp_mid"), num("temp_rear")
    base_t = num("temperature")
    battery = num("battery_percent")
    if battery is not None and not 0 <= battery <= 100:
        battery = None
    with state_lock:
        space = spaces.for_sensor(sensor) or OWNER
        if tf is None and tm is None and tr is None and base_t is not None:
            # Single-probe sensor. The owner's demo fleet spreads it over the three zones like the simulator
            # does; everyone else sees the one real value, kept as the middle zone.
            tf, tm, tr = (None, base_t, None) if space.real_only else (base_t - 1.2, base_t, base_t + 1.4)
        if space is OWNER and not space.entries.truck_with_sensor(sensor):
            sensor = alias_map.get(sensor, sensor)
        space.entries.hear(sensor, round(tm if tm is not None else tf if tf is not None else tr, 1)
                     if (tf, tm, tr) != (None, None, None) else None)
        v = space.entries.truck_with_sensor(sensor)
        if not v:
            return sensor, None
        # Only overwrite what the device actually sent; keep the rest as-is
        if tf is not None: v["temp_front"] = round(tf, 1)
        if tm is not None: v["temp_mid"] = round(tm, 1)
        if tr is not None: v["temp_rear"] = round(tr, 1)
        if num("humidity") is not None: v["humidity"] = round(num("humidity"), 1)
        if battery is not None:
            v["battery_percent"] = round(battery, 1)
            v["battery_seen"] = seen_at
        if num("gps_lat") is not None and num("gps_lng") is not None:
            v["gps_lat"] = round(num("gps_lat"), 5)
            v["gps_lng"] = round(num("gps_lng"), 5)
            v["gps_seen"] = seen_at
        if num("speed_kmh") is not None: v["speed_kmh"] = round(num("speed_kmh"), 1)
        if payload.get("door_status") is not None:
            v["door_status"] = str(payload["door_status"]).capitalize()

        temps = [v[k] for k in ("temp_front", "temp_mid", "temp_rear") if v[k] is not None]
        if temps:
            v["temp_avg"] = round(sum(temps) / len(temps), 2)
        if v["temp_front"] is not None and v["temp_rear"] is not None:
            v["thermal_gradient"] = round(v["temp_rear"] - v["temp_front"], 2)
        alerts.classify(v)
        v["sensor_last_seen"] = seen_at
        v["data_source"] = "sensor"
        alerts.watch(space, v)
        snapshot = dict(v)
        if battery is None:
            snapshot["battery_percent"] = None      # this reading has none: don't save an older or made-up one
        if space.real_only:
            # Save only what this reading holds, not values left over from an earlier one
            sent = {"temp_front": tf, "temp_mid": tm, "temp_rear": tr, "speed_kmh": num("speed_kmh"), "gps_lat": num("gps_lat"), "gps_lng": num("gps_lng")}
            snapshot.update({k: None for k, val in sent.items() if val is None})
            if (tf, tm, tr) != (None, None, None):
                record(space, v, india(seen_at))

    # Store every real sensor reading in Supabase right away (no throttle)
    if space is OWNER:
        db.sync_vehicle_and_telemetry(snapshot, force=True)
    else:
        store.save_reading(space.code, snapshot)
    return sensor, snapshot["vehicle_id"]

def _sensor_secret():
    # On a laptop without either, keys change at every start: set FLASK_SECRET_KEY in .env to keep them
    return store.secret or app.secret_key

def _key_fits(sensor, key):
    return sensor_keys.key_fits(_sensor_secret(), sensor, key)

# Devices can also write straight to Supabase (supabase_sensor_readings.sql); fetch what is new there.
READINGS_POLL_SEC = 3
READINGS_RETRY_SEC = 30

def pull_readings(after):
    """Apply the readings that devices wrote to Supabase after row `after`; returns the last row seen."""
    for r in store.new_readings(after, SENSOR_TIMEOUT_SEC):
        after = r["id"]
        sensor = entries.clean_sensor(r["sensor_id"])
        if sensor and _key_fits(sensor, r.get("sensor_key")):     # anyone can add a row there, but not with the right key
            apply_reading(sensor, r, time.time() - float(r["age_sec"]))
    return after

def remember_sensors():
    """After a restart, list the sensors that reported before it, so they can still be chosen for a truck."""
    latest = {}
    for r in sorted(store.known_sensors(), key=lambda r: -float(r["age_sec"])):
        sensor = entries.clean_sensor(r["sensor_id"])
        if sensor and _key_fits(sensor, r.get("sensor_key")):     # made-up rows must not add or hide a sensor
            latest.pop(sensor, None)
            latest[sensor] = r
    for sensor, r in latest.items():
        with state_lock:
            space = spaces.for_sensor(sensor) or OWNER
            if sensor not in space.entries.heard:
                space.entries.hear(sensor, round(float(r["temperature"]), 1), time.time() - float(r["age_sec"]))

def readings_engine():
    after = 0
    try:
        remember_sensors()
    except StoreError:
        pass    # sensors that are sending still show up below
    while True:
        try:
            after = pull_readings(after)
            time.sleep(READINGS_POLL_SEC)
        except StoreError:
            time.sleep(READINGS_RETRY_SEC)

if store.mode == "supabase":
    threading.Thread(target=readings_engine, daemon=True).start()

@app.route('/api/telemetry', methods=['POST'])
def ingest_telemetry():
    payload = request.get_json(force=True, silent=True)
    if not payload:
        return jsonify({"status": "error", "message": "Invalid JSON"}), 400

    if not isinstance(payload, dict):
        return jsonify({"status": "error", "message": "Send one JSON object"}), 400

    # Sensors set up before sensor_id existed send a truck's number plate as vehicle_id; that is their ID.
    sensor = entries.clean_sensor(payload.get("sensor_id") or payload.get("vehicle_id"))
    if not sensor:
        return jsonify({"status": "error", "message": "sensor_id must be 2 to 40 letters, numbers, dots or dashes"}), 400
    if not _key_fits(sensor, payload.get("sensor_key")):
        return jsonify({"status": "error", "sensor_id": sensor,
                        "message": "Wrong or missing sensor_key. Copy it from the truck's form on the website."}), 401
    sensor, vid = apply_reading(sensor, payload, time.time())
    if not vid:
        return jsonify({"status": "waiting", "sensor_id": sensor,
                        "message": "Reading received. Choose this sensor for a truck on the website to use it."}), 202
    return jsonify({"status": "success", "vehicle_id": vid, "sensor_id": sensor,
                    "sensor_timeout_sec": SENSOR_TIMEOUT_SEC}), 201

@app.route('/api/alerts/acknowledge', methods=['POST'])
def ack_alert():
    data = request.get_json() or {}
    aid = data.get("alert_id")
    op = str(data.get("operator_name") or "Fleet Dispatcher")[:60]
    note = str(data.get("action_note") or "Secured rear door & verified cooling.")[:200]

    space = my_space()
    with state_lock:
        alert = alerts.acknowledge(space, aid, op, note)
        if alert:
            return jsonify({"status": "acknowledged", "alert": alert})
        return jsonify({"status": "not_found"}), 404

@app.route('/api/alerts/history/clear', methods=['POST'])
def clear_alert_history():
    """Delete the resolved-alerts log (hold-to-delete on the Alerts page)."""
    space = my_space()
    with state_lock:
        n = len(space.audit)
        space.audit.clear()
        space.unsaved = True
    return jsonify({"status": "cleared", "removed": n})

@app.route('/manifest.json')
def serve_manifest():
    response = send_from_directory('static', 'manifest.json', mimetype='application/manifest+json')
    response.headers['Access-Control-Allow-Origin'] = '*'
    return response

@app.route('/sw.js')
def serve_sw():
    response = send_from_directory('static', 'sw.js', mimetype='application/javascript')
    response.headers['Service-Worker-Allowed'] = '/'
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    return response

@app.route('/favicon.ico')
def serve_favicon():
    return send_from_directory('static/icons', 'favicon.png', mimetype='image/png')

@app.route('/robots.txt')
def serve_robots():
    body = f"User-agent: *\nDisallow: /api/\n\nSitemap: {SITE_URL}/sitemap.xml\n"
    return app.response_class(body, mimetype='text/plain')

@app.route('/sitemap.xml')
def serve_sitemap():
    # The sign-in page is the only page visitors can open without an account
    body = ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            f'  <url><loc>{SITE_URL}/login</loc></url>\n'
            '</urlset>\n')
    return app.response_class(body, mimetype='application/xml')

@app.route('/api/export/csv', methods=['GET'])
def export_csv():
    space = my_space()
    with state_lock:
        rows = []
        for vid, history in space.history.items():
            for pt in history:
                rows.append({
                    "Vehicle_ID": vid,
                    "Route": space.fleet[vid]["route_name"],
                    "Timestamp": pt["timestamp"],
                    "Temp_Detector_1_Front_C": pt["temp_front"],
                    "Temp_Detector_2_Mid_C": pt["temp_mid"],
                    "Temp_Detector_3_Rear_C": pt["temp_rear"],
                    "Temp_Average_C": pt["temp_avg"],
                    "Thermal_Gradient_Delta_C": pt["gradient"],
                    "Humidity_Percent": pt["humidity"],
                    "Door_Status": pt["door_status"],
                    "Battery_Percent": pt["battery"]
                })
    # Built in memory: a file in static/ could be opened by every other account
    body = pd.DataFrame(rows, columns=["Vehicle_ID", "Route", "Timestamp", "Temp_Detector_1_Front_C", "Temp_Detector_2_Mid_C", "Temp_Detector_3_Rear_C",
                                       "Temp_Average_C", "Thermal_Gradient_Delta_C", "Humidity_Percent", "Door_Status", "Battery_Percent"]).to_csv(index=False)
    return app.response_class(body, mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=frostguard_telemetry.csv"})

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5050))
    print(f"Cold Chain Kongu Fleet Real-Time Server running on http://127.0.0.1:{port}")
    app.run(host='0.0.0.0', port=port, debug=False)
