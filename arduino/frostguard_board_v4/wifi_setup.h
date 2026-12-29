// Wi-Fi without touching the code: the board remembers up to 5 networks and can be given a new one in three ways.
//   1. Its own setup Wi-Fi "FrostGuard-XXXX" with a small page. It opens when no saved network works,
//      or when the BOOT button is held for 3 seconds while the board is running.
//   2. The USB cable, from the "Connect a device" page of the website (Chrome or Edge on a computer).
//   3. "Change Wi-Fi" on the website, while the board is online. See site_link.h.
// Wi-Fi passwords are kept in the board's own memory. They are never printed and never sent anywhere.
#pragma once
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include "setup_page.h"

#define BOOT_BUTTON 0
const int MAX_NETS = 5;
const IPAddress SETUP_IP(4, 3, 2, 1);           // phones open the page by themselves; by hand it is http://4.3.2.1

struct Net { String ssid, pass; };
Net nets[MAX_NETS];                             // the newest first
int netCount = 0;
String sensorId, sensorKey, setupName, setupCode;
String linkKey;                                 // locks the messages between the website and this board

Preferences prefs;
WebServer web(80);
DNSServer dns;
bool setupOpen = false;
unsigned long setupClosesAt = 0;                // 0 = stays open until the board is connected
unsigned long pageUsedAt = 0;                   // when someone last used the setup page
unsigned long lastJoinTry = 0;

String scanJson = "[]";
bool wantScan = false, scanned = false;
Net wanted;                                     // the network someone just asked for
bool wantJoin = false, joining = false;
const char* joinState = "idle";                 // idle, trying, ok, badpass, notfound, noip, failed
volatile int badPass = 0, notFound = 0, drops = 0;   // counted by the Wi-Fi task during a try
volatile int lastReason = 0;                    // the Wi-Fi chip's own number for why it failed
volatile bool linked = false;                   // the password was right, but there may be no IP address yet
bool sendNow = false;                           // just connected: send a reading without waiting

// The last readings, for the USB status on the website
float lastTemp = NAN, lastBattery = NAN;
bool hasPlace = false, modemReady = false;
int lastCode = 0;
unsigned long lastSaved = 0;                    // when a reading last reached Supabase

bool pageInUse() { return pageUsedAt != 0 && millis() - pageUsedAt < 180000UL; }
bool online() { return WiFi.status() == WL_CONNECTED; }

// ---------- text helpers ----------
String quoted(const String& s) {
  String out = "\"";
  for (unsigned int i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if ((uint8_t)c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); out += b; }
    else out += c;
  }
  return out + "\"";
}

// Finds `name` in "a=1&b=two%20words". False when it is not there; an empty value counts as there.
bool field(const String& text, const char* name, String& value) {
  String want = String(name) + "=";
  int from = 0;
  while (from <= (int)text.length()) {
    int to = text.indexOf('&', from);
    if (to < 0) to = text.length();
    if (text.startsWith(want, from)) {
      value = "";
      for (int i = from + want.length(); i < to; i++) {
        if (text[i] == '%' && i + 2 < to && isxdigit(text[i + 1]) && isxdigit(text[i + 2])) {
          char hex[3] = { text[i + 1], text[i + 2], 0 };
          value += (char)strtol(hex, nullptr, 16);
          i += 2;
        } else value += text[i];
      }
      return true;
    }
    from = to + 1;
  }
  return false;
}

// ---------- the board's memory ----------
void loadSettings() {
  prefs.begin("frostguard", false);
  netCount = 0;
  for (int i = 0; i < MAX_NETS; i++) {
    String s = prefs.getString(("s" + String(i)).c_str(), "");
    if (s == "") continue;
    nets[netCount].ssid = s;
    nets[netCount++].pass = prefs.getString(("p" + String(i)).c_str(), "");
  }
  sensorId = prefs.getString("id", SENSOR_ID);
  sensorKey = prefs.getString("key", "");
  linkKey = prefs.getString("link", "");
  setupCode = prefs.getString("code", "");
  if (setupCode.length() != 8) {                // made once, different for every board
    setupCode = "";
    for (int i = 0; i < 8; i++) setupCode += String(esp_random() % 10);
    prefs.putString("code", setupCode);
  }
  uint8_t mac[6];
  WiFi.macAddress(mac);
  char name[20];
  snprintf(name, sizeof name, "FrostGuard-%02X%02X", mac[4], mac[5]);
  setupName = name;
}

void saveNets() {
  for (int i = 0; i < MAX_NETS; i++) {
    prefs.putString(("s" + String(i)).c_str(), i < netCount ? nets[i].ssid : "");
    prefs.putString(("p" + String(i)).c_str(), i < netCount ? nets[i].pass : "");
  }
}

int findNet(const String& ssid) {
  for (int i = 0; i < netCount; i++) if (nets[i].ssid == ssid) return i;
  return -1;
}

void dropNet(int at) {
  for (int i = at; i < netCount - 1; i++) nets[i] = nets[i + 1];
  netCount--;
}

// The front is used first. `place` 1 keeps the current network in front. The oldest falls off the end.
void rememberNet(const Net& n, int place = 0) {
  int at = findNet(n.ssid);
  if (at >= 0) dropNet(at);
  if (netCount == MAX_NETS) netCount--;
  place = min(place, netCount);
  for (int i = netCount; i > place; i--) nets[i] = nets[i - 1];
  nets[place] = n;
  netCount++;
  saveNets();
}

// ---------- requests, the same for the setup page and the USB cable ----------
// Checks a "save" request and notes what to do. Returns "" or what is wrong with it.
String askSave(const String& form) {
  String ssid, pass, id, key, link;
  bool hasSsid = field(form, "ssid", ssid), hasPass = field(form, "pass", pass), hasId = field(form, "id", id), hasKey = field(form, "key", key), hasLink = field(form, "link", link);
  if (hasId) {
    id.trim(); id.toUpperCase();
    bool good = id.length() >= 2 && id.length() <= 40 && isalnum(id[0]);
    for (unsigned int i = 0; i < id.length(); i++) if (!isalnum(id[i]) && !strchr("_.:-", id[i])) good = false;
    if (!good) return "A sensor ID is 2 to 40 letters, numbers, dots or dashes.";
  }
  if (hasKey) {
    key.trim();
    bool good = key.length() <= 40;
    for (unsigned int i = 0; i < key.length(); i++) if (!isalnum(key[i]) && !strchr("_.-", key[i])) good = false;
    if (!good) return "That is not a sensor key. Copy it from the FrostGuard website.";
  }
  if (hasLink) {
    bool good = link.length() == 64;
    for (unsigned int i = 0; i < link.length(); i++) if (!isxdigit(link[i])) good = false;
    if (!good) return "That is not a link key.";
  }
  if (hasSsid) {
    if (wantJoin || joining) return "The board is still trying the last network. Wait a moment.";
    if (ssid.length() < 1 || ssid.length() > 32) return "A Wi-Fi name has 1 to 32 characters.";
    int known = findNet(ssid);
    if (!hasPass && known < 0) return "Type the Wi-Fi password.";
    if (!hasPass) pass = nets[known].pass;
    if (pass.length() > 0 && (pass.length() < 8 || pass.length() > 63)) return "A Wi-Fi password has 8 to 63 characters.";
  }
  // Everything is fine, so now change things.
  if (hasId && id != sensorId) { sensorId = id; prefs.putString("id", id); linkKey = ""; prefs.putString("link", ""); }   // a link is for one ID
  if (hasKey && key != sensorKey) { sensorKey = key; prefs.putString("key", key); }
  if (hasLink) { linkKey = link; prefs.putString("link", link); }
  if (hasSsid) { wanted.ssid = ssid; wanted.pass = pass; wantJoin = true; joinState = "trying"; }
  return "";
}

String scanAnswer() {
  return "{\"type\":\"scan\",\"scanning\":" + String(wantScan ? "true" : "false") + ",\"networks\":" + scanJson + "}";
}

// The setup code is only told over the USB cable, never over Wi-Fi.
String statusAnswer(bool usb) {
  String j = "{\"type\":\"status\",\"version\":4,\"state\":" + quoted(joinState) + ",\"reason\":" + String(lastReason) + ",\"online\":" + (online() ? "true" : "false") +
             ",\"ssid\":" + quoted(online() ? WiFi.SSID() : String("")) + ",\"id\":" + quoted(sensorId) + ",\"has_key\":" + (sensorKey != "" ? "true" : "false") + ",\"linked\":" + (linkKey != "" ? "true" : "false");
  if (usb) {
    j += ",\"four_g\":" + String(USE_4G ? "true" : "false") + ",\"rssi\":" + String(online() ? WiFi.RSSI() : 0) + ",\"code\":" + String(lastCode) +
         ",\"saved_ago\":" + (lastSaved ? String((millis() - lastSaved) / 1000) : String("null")) +
         ",\"temp\":" + (isnan(lastTemp) ? String("null") : String(lastTemp, 1)) +
         ",\"battery\":" + (isnan(lastBattery) ? String("null") : String(lastBattery, 0)) +
         ",\"gps\":" + (hasPlace ? "\"ok\"" : modemReady ? "\"searching\"" : "\"off\"") +
         ",\"setup_name\":" + quoted(setupName) + ",\"setup_code\":" + quoted(setupCode) + ",\"saved\":[";
    for (int i = 0; i < netCount; i++) j += (i ? "," : "") + quoted(nets[i].ssid);
    j += "]";
  }
  return j + "}";
}

// ---------- USB cable: lines that start with "@fg " ----------
void usbAnswer(const String& json) { Serial.print("\n@fg " + json + "\n"); }

void usbLine(const String& line) {
  if (!line.startsWith("@fg ")) return;
  String cmd = line.substring(4), rest = "";
  int space = cmd.indexOf(' ');
  if (space >= 0) { rest = cmd.substring(space + 1); cmd = cmd.substring(0, space); }
  if (cmd == "status") usbAnswer(statusAnswer(true));
  else if (cmd == "scan") { if (rest == "fresh" || !scanned) wantScan = true; usbAnswer(scanAnswer()); }
  else if (cmd == "save") { String e = askSave(rest); usbAnswer("{\"type\":\"saved\",\"error\":" + quoted(e) + "}"); }
  else if (cmd == "forget") {
    String s;
    int at = field(rest, "ssid", s) ? findNet(s) : -1;
    if (at >= 0) { dropNet(at); saveNets(); }
    usbAnswer(statusAnswer(true));
  }
}

void readUsb() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') { usbLine(line); line = ""; }
    else if (line.length() < 700) line += c;
  }
}

// ---------- the setup Wi-Fi ----------
// The page is only for people on the setup Wi-Fi, not for everyone on the network the board has joined.
bool fromSetupWiFi() {
  if (web.client().localIP() == SETUP_IP) return true;
  web.send(403, "text/plain", "Join the FrostGuard setup Wi-Fi first");
  return false;
}

void startWeb() {
  web.on("/", HTTP_GET, [] { if (!fromSetupWiFi()) return; pageUsedAt = max(millis(), 1UL); web.sendHeader("Cache-Control", "no-store"); web.send_P(200, "text/html", SETUP_PAGE); });
  web.on("/status", HTTP_GET, [] { if (fromSetupWiFi()) web.send(200, "application/json", statusAnswer(false)); });
  web.on("/scan", HTTP_GET, [] {
    if (!fromSetupWiFi()) return;
    pageUsedAt = max(millis(), 1UL);
    if (web.hasArg("fresh") || !scanned) wantScan = true;
    web.send(200, "application/json", scanAnswer());
  });
  web.on("/save", HTTP_POST, [] {
    if (!fromSetupWiFi()) return;
    pageUsedAt = max(millis(), 1UL);
    String form;                                // the server has already decoded the fields; pack them again
    for (int i = 0; i < web.args(); i++) {
      String name = web.argName(i), value = web.arg(i), safe = "";
      if (name == "plain") continue;
      for (unsigned int k = 0; k < value.length(); k++) { char b[4]; snprintf(b, sizeof b, "%%%02X", (uint8_t)value[k]); safe += b; }
      form += (form == "" ? "" : "&") + name + "=" + safe;
    }
    web.send(200, "application/json", "{\"error\":" + quoted(askSave(form)) + "}");
  });
  web.onNotFound([] {                           // phones test for internet: send them to the page, so it opens by itself
    if (!fromSetupWiFi()) return;
    web.sendHeader("Location", "http://4.3.2.1/");
    web.send(302, "text/plain", "");
  });
}

void openSetup() {
  if (setupOpen) return;
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAPConfig(SETUP_IP, SETUP_IP, IPAddress(255, 255, 255, 0));
  WiFi.softAP(setupName.c_str(), setupCode.c_str());
  dns.start(53, "*", SETUP_IP);
  web.begin();
  setupOpen = true;
  setupClosesAt = 0;
  Serial.println("Setup Wi-Fi is open: join " + setupName + " with code " + setupCode + ", then open http://4.3.2.1");
}

void closeSetup() {
  if (!setupOpen) return;
  dns.stop();
  web.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  setupOpen = false;
  setupClosesAt = 0;
  pageUsedAt = 0;
  Serial.println("Setup Wi-Fi is closed");
}

// Hold BOOT for 3 seconds: open the setup Wi-Fi, also when the board is connected.
void readButton() {
  static unsigned long downSince = 0;
  static bool done = false;
  if (digitalRead(BOOT_BUTTON) == HIGH) { downSince = 0; done = false; return; }
  if (downSince == 0) downSince = max(millis(), 1UL);
  if (!done && millis() - downSince >= 3000) {
    done = true;
    openSetup();
    setupClosesAt = millis() + 600000UL;        // 10 minutes
  }
}

// Answers the page, the cable and the button. Called all the time, also while the board waits for something.
void service() {
  readUsb();
  readButton();
  if (!setupOpen) return;
  dns.processNextRequest();
  web.handleClient();
}

void wait(unsigned long ms) {
  unsigned long start = millis();
  do { service(); delay(5); } while (millis() - start < ms);
}

// ---------- joining ----------
void countReasons(WiFiEvent_t, WiFiEventInfo_t info) {
  if (info.wifi_sta_disconnected.reason == WIFI_REASON_ASSOC_LEAVE) return;     // our own disconnect()
  drops++;
  linked = false;
  lastReason = info.wifi_sta_disconnected.reason;
  switch (info.wifi_sta_disconnected.reason) {
    case WIFI_REASON_NO_AP_FOUND: notFound++; break;
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_MIC_FAILURE: badPass++; break;
    default: break;
  }
}

bool join(const Net& n, unsigned long ms) {
  Serial.println("Connecting to Wi-Fi " + n.ssid);
  WiFi.disconnect();
  wait(200);
  badPass = notFound = drops = lastReason = 0;
  linked = false;
  const char* pass = n.pass.length() ? n.pass.c_str() : nullptr;
  WiFi.begin(n.ssid.c_str(), pass);
  unsigned long start = millis();
  int handled = 0;
  while (!(online() && WiFi.SSID() == n.ssid) && millis() - start < ms && badPass < 2 && notFound < 3) {
    wait(100);
    if (drops != handled && !online()) { wait(400); handled = drops; WiFi.begin(n.ssid.c_str(), pass); }   // try again
  }
  if (online() && WiFi.SSID() == n.ssid) { Serial.println("Wi-Fi connected"); return true; }
  Serial.println(String("Wi-Fi FAILED, ") + (badPass ? "wrong password" : notFound ? "network not found (only 2.4 GHz works)" : linked ? "joined, but the router gave no IP address" : "no clear answer") + ", reason " + String(lastReason));
  WiFi.disconnect();                            // stop trying, or the setup Wi-Fi keeps dropping people
  return false;
}

const char* joinResult(bool ok) { return ok ? "ok" : badPass ? "badpass" : notFound ? "notfound" : linked ? "noip" : "failed"; }

void scan() {
  int n = WiFi.scanNetworks();                  // about 3 seconds
  String j = "[", seen = "\n";
  int shown = 0;
  for (int i = 0; i < n && shown < 20; i++) {   // the strongest first
    String s = WiFi.SSID(i);
    if (s == "" || seen.indexOf("\n" + s + "\n") >= 0) continue;
    seen += s + "\n";
    wifi_auth_mode_t a = WiFi.encryptionType(i);
    j += String(shown++ ? "," : "") + "{\"ssid\":" + quoted(s) + ",\"rssi\":" + String(WiFi.RSSI(i)) + ",\"lock\":" + (a == WIFI_AUTH_OPEN ? "false" : "true") +
         ",\"login\":" + (a == WIFI_AUTH_WPA2_ENTERPRISE ? "true" : "false") + ",\"saved\":" + (findNet(s) >= 0 ? "true" : "false") + "}";
  }
  scanJson = j + "]";
  scanned = true;
}

// Does what the page or the cable asked for. Never called from service(), because it takes seconds.
void handleRequests() {
  if (wantScan) { scan(); WiFi.scanDelete(); wantScan = false; }
  if (wantJoin) {
    Net n = wanted;
    wantJoin = false;
    joining = true;
    bool ok = join(n, 25000);
    joining = false;
    if (ok) rememberNet(n);                     // a network that does not work never replaces one that does
    joinState = joinResult(ok);
    lastJoinTry = 0;                            // on failure go back to the saved networks at once
    if (ok) { sendNow = true; pageUsedAt = 0; if (setupOpen) setupClosesAt = millis() + 45000UL; }   // time to show "Connected"
  }
  if (setupOpen && online() && setupClosesAt == 0) setupClosesAt = millis() + 45000UL;
  if (setupOpen && (online() || USE_4G) && setupClosesAt != 0 && (long)(millis() - setupClosesAt) >= 0 && !pageInUse()) closeSetup();
}

// Joins the saved network that was chosen last, if the board can see it. Opens the setup Wi-Fi when none works.
bool connectWiFi() {
  if (online()) return true;
  if (wantJoin || pageInUse()) return false;    // someone is choosing a network, do not pull the page away
  if (netCount == 0) { openSetup(); return false; }
  // While the setup Wi-Fi is open, look for the saved networks less often: every look disturbs a phone on it.
  if (setupOpen && lastJoinTry != 0 && millis() - lastJoinTry < (WiFi.softAPgetStationNum() ? 180000UL : 90000UL)) return false;
  scan();
  int order[MAX_NETS], count = 0, seen = WiFi.scanComplete();
  for (int k = 0; k < netCount; k++) {          // the saved ones the board can see, the last chosen first
    for (int i = 0; i < seen; i++) if (WiFi.SSID(i) == nets[k].ssid) { order[count++] = k; break; }
  }
  WiFi.scanDelete();
  if (count == 0) order[count++] = 0;           // none seen: the newest may be a hidden network
  for (int i = 0; i < count && !wantJoin; i++) {
    Net n = nets[order[i]];
    if (join(n, 15000)) { lastJoinTry = 0; return true; }
  }
  lastJoinTry = max(millis(), 1UL);
  if (!wantJoin) openSetup();
  return false;
}

void startWiFi() {
  pinMode(BOOT_BUTTON, INPUT_PULLUP);
  WiFi.persistent(false);                       // only this file decides what is remembered
  WiFi.setAutoReconnect(false);                 // and when to try again
  WiFi.mode(WIFI_STA);
  WiFi.onEvent(countReasons, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t) { linked = true; }, ARDUINO_EVENT_WIFI_STA_CONNECTED);
  loadSettings();
  startWeb();
}
