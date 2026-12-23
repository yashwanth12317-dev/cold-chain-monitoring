/*
  FrostGuard sensor node — ESP32 (or ESP8266, see notes)
  Reads temperature + humidity and posts them to the FrostGuard website every 5 s.

  Wiring (DHT22):        Wiring (door reed switch, optional):
    DHT22 VCC  -> 3.3V     one leg  -> GPIO 27
    DHT22 DATA -> GPIO 4   other leg-> GND
    DHT22 GND  -> GND      (closed = magnet near = door closed)

  Arduino IDE libraries:  "DHT sensor library" (Adafruit), "ArduinoJson" (Benoit Blanchon)
  Board: Tools > Board > ESP32 Dev Module
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>

// ---------- Change these ----------
const char* WIFI_SSID     = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL    = "https://frostguard.onrender.com/api/telemetry";
const char* SENSOR_ID     = "FG-SENSOR-01";   // this sensor's own name; give every sensor a different one
const char* SENSOR_KEY    = "YOUR_SENSOR_KEY";
// On the website open the truck, press "Edit truck", type this sensor's ID and copy its key to here.
// ----------------------------------

#define DHT_PIN   4
#define DHT_TYPE  DHT22      // use DHT11 if that's what you have
#define DOOR_PIN  27         // reed switch to GND; leave unconnected if not used
const unsigned long SEND_EVERY_MS = 5000;

DHT dht(DHT_PIN, DHT_TYPE);
unsigned long lastSend = 0;

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting to %s", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) { delay(500); Serial.print("."); }
  Serial.println(WiFi.status() == WL_CONNECTED ? " connected, IP " + WiFi.localIP().toString() : " FAILED");
}

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(DOOR_PIN, INPUT_PULLUP);
  connectWiFi();
}

void loop() {
  if (millis() - lastSend < SEND_EVERY_MS) return;
  lastSend = millis();
  connectWiFi();
  if (WiFi.status() != WL_CONNECTED) return;

  float t = dht.readTemperature();   // °C
  float h = dht.readHumidity();      // %
  if (isnan(t) || isnan(h)) { Serial.println("Sensor read failed — check wiring"); return; }
  bool doorOpen = digitalRead(DOOR_PIN) == HIGH;  // HIGH = magnet away = open

  // Same field names the website expects (see /api/telemetry in app.py)
  StaticJsonDocument<256> doc;
  doc["sensor_id"]   = SENSOR_ID;
  doc["sensor_key"]  = SENSOR_KEY;
  doc["temperature"] = t;            // server derives front/mid/rear from this
  doc["humidity"]    = h;
  doc["door_status"] = doorOpen ? "Open" : "Closed";
  // With a GPS module (e.g. NEO-6M + TinyGPSPlus) also send:
  // doc["gps_lat"] = gps.location.lat();  doc["gps_lng"] = gps.location.lng();
  // doc["speed_kmh"] = gps.speed.kmph();
  String body;
  serializeJson(doc, body);

  WiFiClientSecure client;
  client.setInsecure();              // skip certificate check (fine for a prototype)
  HTTPClient http;
  http.setTimeout(60000);            // free Render site can take ~50 s to wake up
  http.begin(client, SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(body);
  Serial.printf("Sent %.1f C -> HTTP %d %s\n", t, code, http.getString().c_str());
  if (code == 401) Serial.println("Wrong key: copy SENSOR_KEY again from \"Edit truck\" on the website");
  http.end();
}
