/*
  FrostGuard: temperature + GPS + battery level from the Waveshare ESP32-S3-SIM7670G-4G board, straight to Supabase
  GPS and battery level come from the board itself. Readings go out over 4G (SIM card) or Wi-Fi.
  They are saved in the Supabase table "sensor_readings".

  WI-FI IS NOT WRITTEN IN THIS FILE. The board remembers its networks. To add or change one:
    Website: "Change Wi-Fi" on the sensor, while the board is online (link it once over USB).
    USB:   open "Connect a device" on the FrostGuard website in Chrome, with the board plugged in.
    Phone: join the Wi-Fi "FrostGuard-XXXX" that the board opens when it has no internet, or when you hold
           its BOOT button for 3 seconds. A page opens; pick your Wi-Fi there. See wifi_setup.h.
    The code of the setup Wi-Fi is on the website page and in the Serial Monitor when the board starts.

  CONNECT (power off first)
    DHT22 temperature sensor:  VCC -> 3V3,  DATA -> IO4,  GND -> GND
    GNSS antenna -> the connector marked GNSS       (place it with a view of the sky)
    4G antenna   -> the 4G / LTE antenna connector  (needed for 4G)
    SIM card with data, PIN lock turned off         (needed for 4G)
    18650 battery, with the battery switch ON       (4G can need more power than USB gives)

  SMALL SWITCHES ON THE BACK:  CAM = OFF   HUB = ON   4G = ON   USB = OFF

  ARDUINO IDE
    Boards Manager: "esp32" by Espressif Systems
    Library Manager: "DHT sensor library" by Adafruit (press "Install all")
    Tools > Board: ESP32S3 Dev Module    USB CDC On Boot: Disabled    PSRAM: Disabled
    Serial Monitor: 115200
*/

#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <Wire.h>

// ---------- Change these ----------
#define USE_4G 0                               // 1 = send with the SIM card, 0 = send with Wi-Fi
const char* SENSOR_ID     = "FG-SENSOR-01";    // only the first ID; change it later on the setup page
const char* APN           = "YOUR_SIM_APN";    // ask your SIM company; Jio uses "jionet"
// ----------------------------------

// The FrostGuard Supabase project. This key is the public one: it can only add readings.
// Never put a secret or service_role key in a device.
const char* SUPABASE_URL = "https://cnpgxyderzyloujygkhb.supabase.co/rest/v1/sensor_readings";
const char* SUPABASE_KEY = "sb_publishable_iYFP7DJBF31Zn_pwgIOC9Q_fD0WsmZ_";
const unsigned long SEND_EVERY_MS = 10000;

#include "wifi_setup.h"   // needs USE_4G and SENSOR_ID from above
#include "site_link.h"

#define DHT_PIN    4        // IO4, the same pin the older board code uses
#define DHT_TYPE   DHT22    // write DHT11 here if that is what you have
#define MODEM_RX   17       // wired to the SIM7670G on the board
#define MODEM_TX   18
#define modem      Serial1
#define GAUGE_ADDR 0x36     // MAX17048 battery gauge on the board

DHT dht(DHT_PIN, DHT_TYPE);
String reply;                    // the modem's last answer
unsigned long lastSend = 0;
int failed = 0;                  // sends that failed in a row
unsigned long lastModemTry = 0;
unsigned long offlineSince = 0;  // when sending over Wi-Fi started to fail, 0 = working
bool wifiRestarted = false;      // Wi-Fi was already started from scratch during this failure
int skipBattery = 0;             // readings to send without battery after Supabase refused it

// Wait until the modem's answer has `want` in it, and the end of that line. False on ERROR or timeout.
bool waitFor(const char* want, unsigned long ms) {
  unsigned long start = millis();
  while (millis() - start < ms) {
    while (modem.available()) reply += (char)modem.read();
    int at = reply.indexOf(want);
    if (at >= 0 && reply.indexOf('\n', at) >= 0) return true;
    if (reply.indexOf("ERROR") >= 0) return false;
    service();                                  // keep answering the setup page and the cable
    delay(5);
  }
  return false;
}

// Send one AT command to the modem and wait for the answer.
bool at(const String& cmd, const char* want = "OK", unsigned long ms = 3000) {
  while (modem.available()) modem.read();
  reply = "";
  modem.print(cmd + "\r");
  return waitFor(want, ms);
}

// Start the modem. maxWait in ms, 0 = wait for ever (4G can't send without it). False if it did not answer.
bool startModem(unsigned long maxWait) {
  unsigned long start = millis();
  modemReady = false;
  Serial.print("Waiting for the SIM7670G");
  while (!at("AT", "OK", 1000)) {                                    // no answer? check that switch 4G is ON
    if (maxWait > 0 && millis() - start >= maxWait) {
      Serial.println(" no answer, going on without GPS");
      lastModemTry = millis();
      return false;
    }
    Serial.print(".");
    wait(500);
    handleRequests();
  }
  Serial.println(" ready");
  at("ATE0");                                                        // do not repeat my commands back
  if (USE_4G) {
    at("AT+CGDCONT?");
    if (reply.indexOf("\"" + String(APN) + "\"") < 0) {              // set the APN once; the modem remembers it
      at("AT+CFUN=0", "OK", 10000);
      at("AT+CGDCONT=1,\"IP\",\"" + String(APN) + "\"");
      at("AT+CFUN=1", "OK", 10000);
    }
  }
  at("AT+CGNSSPWR=1", "OK", 10000);                                  // GPS on
  modemReady = true;
  return true;
}

// Cut "a,b,c" at the commas and give back part number n.
String part(const String& line, int n) {
  int from = 0;
  while (n-- > 0) { from = line.indexOf(',', from) + 1; if (from == 0) return ""; }
  int to = line.indexOf(',', from);
  return line.substring(from, to < 0 ? line.length() : to);
}

// The modem may write 11 degrees 20.46 minutes as 1120.46. Turn that into 11.341.
double degreesOf(const String& text, const String& side) {
  double v = text.toDouble();
  if (v > 180) { int d = (int)(v / 100); v = d + (v - d * 100) / 60; }
  return (side == "S" || side == "W") ? -v : v;
}

// Ask the board where it is. False while it is still looking for satellites.
bool readGPS(double& lat, double& lng, double& kmh) {
  if (!modemReady) return false;
  if (!at("AT+CGNSSINFO")) {
    if (reply == "") modemReady = false;        // the modem went silent, start it again later
    return false;
  }
  int from = reply.indexOf("+CGNSSINFO:");
  if (from < 0) return false;
  String line = reply.substring(from + 11, reply.indexOf('\n', from));
  line.trim();
  for (int i = 1; i < 9; i++) {                 // find N or S; its place depends on the modem's version
    String ns = part(line, i), ew = part(line, i + 2);
    if ((ns != "N" && ns != "S") || (ew != "E" && ew != "W")) continue;
    if (part(line, i - 1) == "" || part(line, i + 1) == "") return false;
    lat = degreesOf(part(line, i - 1), ns);
    lng = degreesOf(part(line, i + 1), ew);
    kmh = part(line, i + 6).toDouble() * 1.852; // knots to km/h
    return true;
  }
  return false;
}

// Read one number from the battery gauge. False when it does not answer.
bool gaugeRead(uint8_t reg, uint16_t& value) {
  Wire.beginTransmission(GAUGE_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(GAUGE_ADDR, 2) != 2) return false;
  value = Wire.read() << 8;
  value |= Wire.read();
  return true;
}

// The gauge is wired to different pins on version 2 (15, 16) and version 1 (3, 2) of the board. Find it.
bool startGauge() {
  const int pins[2][2] = { {15, 16}, {3, 2} };        // SDA, SCL
  uint16_t raw;
  for (auto& p : pins) {
    Wire.end();
    Wire.begin(p[0], p[1], 100000);
    if (gaugeRead(0x04, raw)) return true;
  }
  return false;
}

// Battery level in percent. False when the gauge can't be read; the reading then goes out without it.
bool readBattery(float& percent) {
  uint16_t raw;
  if (!gaugeRead(0x04, raw) && !(startGauge() && gaugeRead(0x04, raw))) return false;
  percent = min(raw / 256.0f, 100.0f);                // a full battery can read a little over 100
  return true;
}

// Both senders give back Supabase's answer: 201 means saved, anything else is a problem.
int sendBy4G(const String& body) {
  at("AT+CPIN?");
  if (reply.indexOf("READY") < 0) { Serial.println("No SIM card found, or it has a PIN lock"); return 0; }
  at("AT+CEREG?");
  if (reply.indexOf(",1") < 0 && reply.indexOf(",5") < 0) { Serial.println("No 4G network yet, check the antenna and APN"); return 0; }

  at("AT+HTTPTERM");                                  // close anything left open; an ERROR here is normal
  at("AT+CSSLCFG=\"sslversion\",0,4");
  at("AT+CSSLCFG=\"authmode\",0,0");                  // skips the certificate check (fine for a prototype)
  at("AT+CSSLCFG=\"ignorelocaltime\",0,1");
  at("AT+CSSLCFG=\"enableSNI\",0,1");
  if (!at("AT+HTTPINIT", "OK", 20000)) { Serial.println("4G internet did not start, check the APN and data balance"); return 0; }
  int code = 0;
  at("AT+HTTPPARA=\"SSLCFG\",0");
  if (at("AT+HTTPPARA=\"URL\",\"" + String(SUPABASE_URL) + "\"") &&
      at("AT+HTTPPARA=\"CONTENT\",\"application/json\"") &&
      at("AT+HTTPPARA=\"USERDATA\",\"apikey: " + String(SUPABASE_KEY) + "\"") &&
      at("AT+HTTPDATA=" + String(body.length()) + ",10000", "DOWNLOAD", 5000)) {
    reply = "";
    modem.print(body);
    if (waitFor("OK", 10000) && at("AT+HTTPACTION=1", "+HTTPACTION:", 120000)) {
      code = part(reply.substring(reply.indexOf("+HTTPACTION:")), 1).toInt();   // +HTTPACTION: 1,<code>,<size>
    }
  }
  at("AT+HTTPTERM");
  return code;
}

int sendByWiFi(const String& body) {
  if (!connectWiFi()) return 0;
  WiFiClientSecure client;
  client.setInsecure();                               // skips the certificate check (fine for a prototype)
  HTTPClient http;
  http.setTimeout(20000);
  if (!http.begin(client, SUPABASE_URL)) return 0;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_KEY);
  int code = http.POST(body);
  http.end();
  return code;
}

// Why the board started: tells a weak battery (brownout) from a crash or a normal start.
const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:  return "power on";
    case ESP_RST_EXT:      return "reset pin";
    case ESP_RST_SW:       return "restarted by the sketch";
    case ESP_RST_PANIC:    return "crash";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:      return "watchdog, the program hung";
    case ESP_RST_BROWNOUT: return "BROWNOUT, the power was too weak";
    default:               return "unknown";
  }
}

// The DHT22 needs 2 seconds between reads. Try 3 times before giving up.
float readTemperature() {
  float t = dht.readTemperature();
  for (int i = 0; i < 2 && isnan(t); i++) { wait(2100); t = dht.readTemperature(false, true); }
  return t;
}

// Wi-Fi only: after 5 minutes without reaching Supabase start Wi-Fi from scratch, after 10 restart the board.
// An answer such as 400 or 401 means the internet works, so a restart would not help.
void checkWiFi(int code) {
  if (netCount == 0 || pageInUse() || wantJoin) { offlineSince = 0; return; }   // someone is setting it up
  if (code > 0) { offlineSince = 0; wifiRestarted = false; return; }
  if (offlineSince == 0) { offlineSince = max(millis(), 1UL); return; }
  unsigned long offline = millis() - offlineSince;
  if (offline >= 600000UL) {
    Serial.println("Still no internet after 10 minutes, restarting the board");
    Serial.flush();
    ESP.restart();
  } else if (offline >= 300000UL && !wifiRestarted) {
    Serial.println("No internet for 5 minutes, starting Wi-Fi from scratch");
    wifiRestarted = true;
    if (netCount > 1) {                               // joined but no internet? Let another saved network go first
      Net first = nets[0];
      for (int i = 1; i < netCount; i++) nets[i - 1] = nets[i];
      nets[netCount - 1] = first;                     // not written to memory
    }
    closeSetup();                                     // it opens again when the next try fails
    WiFi.disconnect(true);                            // the next send connects again
    WiFi.mode(WIFI_OFF);
    delay(500);
    WiFi.mode(WIFI_STA);
  }
}

void setup() {
  Serial.setRxBufferSize(1024);                       // must come before begin()
  Serial.begin(115200);
  Serial.println();
  Serial.print("Start reason: ");
  Serial.println(resetReason());
  startWiFi();
  startSiteLink();
  Serial.println("Sensor " + sensorId + ", " + String(netCount) + " saved Wi-Fi. Setup Wi-Fi: " + setupName + ", code " + setupCode);
  dht.begin();
  startGauge();
  modem.setRxBufferSize(1024);                        // must come before begin()
  modem.begin(115200, SERIAL_8N1, MODEM_RX, MODEM_TX);
  startModem(USE_4G ? 0 : 20000);
}

void loop() {
  service();
  handleRequests();
  if (!USE_4G && setupOpen && pageInUse()) { delay(2); return; }   // give the setup page all the attention
  if (!sendNow && millis() - lastSend < SEND_EVERY_MS) { if (!USE_4G && syncEvery < 10000) syncWithSite(); delay(2); return; }
  sendNow = false;
  lastSend = millis();

  // 1. Temperature
  float t = readTemperature();                        // Celsius
  lastTemp = t;
  if (isnan(t)) { Serial.println("Temperature read failed, check the DHT22 wiring"); if (!USE_4G) connectWiFi(); return; }
  String body = "{\"sensor_id\":\"" + sensorId + "\",\"temperature\":" + String(t, 1);
  if (sensorKey != "") body += ",\"sensor_key\":\"" + sensorKey + "\"";   // the website gives this key

  // 2. GPS (left out until the board has found satellites)
  if (!modemReady && millis() - lastModemTry >= 60000) startModem(USE_4G ? 20000 : 3000);
  double lat, lng, kmh;
  hasPlace = readGPS(lat, lng, kmh);
  if (hasPlace) {
    body += ",\"gps_lat\":" + String(lat, 6) + ",\"gps_lng\":" + String(lng, 6) + ",\"speed_kmh\":" + String(kmh, 1);
  } else if (!modemReady) {
    Serial.println("No GPS, the modem does not answer");
  } else {
    Serial.println("GPS is still looking for satellites, put the antenna under open sky");
  }

  // 3. Battery (left out when the gauge does not answer)
  float battery;
  String extra = "";
  if (skipBattery > 0) skipBattery--;
  else if (readBattery(battery)) { extra = ",\"battery_percent\":" + String(battery, 1); lastBattery = battery; }
  else Serial.println("Battery level could not be read, check that a battery is in and its switch is ON");

  // 4. Send
  int code = USE_4G ? sendBy4G(body + extra + "}") : sendByWiFi(body + extra + "}");
  Serial.println("Sent " + String(t, 1) + " C" + (hasPlace ? " with GPS" : "") + extra + " -> " + String(code));   // never prints the key
  if (code == 400 && extra != "") {                   // the database has no place for battery yet: send the rest
    Serial.println("Sending again without battery");
    skipBattery = 60;                                 // try battery again in about 10 minutes
    code = USE_4G ? sendBy4G(body + "}") : sendByWiFi(body + "}");
    Serial.println("Sent " + String(t, 1) + " C -> " + String(code));
  }
  lastCode = code;
  if (code == 201) lastSaved = max(millis(), 1UL);
  if (code == 201) Serial.println("OK, saved in Supabase");
  else if (code >= 400) Serial.println("Supabase refused it: 400 = check the sensor ID and key, 401 = check the key, 404 = the table is missing");

  if (!USE_4G) { checkWiFi(code); if (code > 0) syncWithSite(); }

  // 5. If sending keeps failing over 4G for about 5 minutes, restart the modem
  failed = (code == 201) ? 0 : failed + 1;
  if (USE_4G && failed >= 30) {
    Serial.println("Restarting the 4G modem");
    failed = 0;
    at("AT+CRESET");
    delay(10000);
    startModem(0);
  }
}
