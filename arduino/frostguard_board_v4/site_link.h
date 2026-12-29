// Lets the website change this board's Wi-Fi while the board is online ("Change Wi-Fi" on each sensor).
// The board asks the website every few seconds. Every message is locked with a key that only the website and this
// board have (AES-256-GCM), so nobody else can read a password or send a change. The key comes over the USB cable once,
// from the "Connect a device" page. Without it, this file does nothing.
#pragma once
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <mbedtls/base64.h>
#include <mbedtls/gcm.h>
#include <vector>
#include "wifi_setup.h"

const char* SITE_SYNC_URL = "https://frostguard.onrender.com/api/device/sync?id=";

unsigned long lastSync = 0, syncEvery = 10000;
uint32_t bootNumber = 0, syncCount = 0;         // always going up, so an old message can't be used again
String doneId, doneState;                       // the last change and how it went, until the website knows
int doneReason = 0;
bool tellNetworks = false;
String todoId, todo;                            // the change to do next
Net todoNet;
bool todoHasPass = false;

bool linkBytes(uint8_t* key) {
  if (linkKey.length() != 64) return false;
  for (int i = 0; i < 32; i++) key[i] = strtol(linkKey.substring(i * 2, i * 2 + 2).c_str(), nullptr, 16);
  return true;
}

// Locks a text: 12 random bytes, the text, 16 bytes that prove who wrote it; all in base64.
String lockText(const String& text) {
  uint8_t key[32];
  if (!linkBytes(key)) return "";
  size_t n = text.length(), size = 0;
  std::vector<uint8_t> raw(n + 28);
  for (int i = 0; i < 12; i++) raw[i] = esp_random();
  String about = "board:" + sensorId;
  mbedtls_gcm_context g;
  mbedtls_gcm_init(&g);
  int bad = mbedtls_gcm_setkey(&g, MBEDTLS_CIPHER_ID_AES, key, 256);
  if (!bad) bad = mbedtls_gcm_crypt_and_tag(&g, MBEDTLS_GCM_ENCRYPT, n, raw.data(), 12, (const uint8_t*)about.c_str(), about.length(),
                                            (const uint8_t*)text.c_str(), raw.data() + 12, 16, raw.data() + 12 + n);
  mbedtls_gcm_free(&g);
  if (bad) return "";
  std::vector<uint8_t> out((raw.size() + 2) / 3 * 4 + 1);
  if (mbedtls_base64_encode(out.data(), out.size(), &size, raw.data(), raw.size())) return "";
  return String((const char*)out.data());
}

// Opens a text from the website. False when it was not locked by the website for this board.
bool openText(const String& body, String& text) {
  uint8_t key[32];
  size_t size = 0;
  std::vector<uint8_t> raw(body.length() + 1);
  if (!linkBytes(key) || mbedtls_base64_decode(raw.data(), raw.size(), &size, (const uint8_t*)body.c_str(), body.length()) || size < 28) return false;
  String about = "site:" + sensorId;
  std::vector<uint8_t> out(size - 28 + 1, 0);
  mbedtls_gcm_context g;
  mbedtls_gcm_init(&g);
  int bad = mbedtls_gcm_setkey(&g, MBEDTLS_CIPHER_ID_AES, key, 256);
  if (!bad) bad = mbedtls_gcm_auth_decrypt(&g, size - 28, raw.data(), 12, (const uint8_t*)about.c_str(), about.length(),
                                           raw.data() + size - 16, 16, raw.data() + 12, out.data());
  mbedtls_gcm_free(&g);
  if (bad) return false;
  text = String((const char*)out.data());
  return true;
}

// Tells the website how the board is and asks for a change. True when the website itself has answered.
bool askSite() {
  if (linkKey == "" || !online()) return false;
  lastSync = millis();
  String echo = String(esp_random(), HEX) + String(esp_random(), HEX);
  String j = "{\"boot\":" + String(bootNumber) + ",\"count\":" + String(++syncCount) + ",\"echo\":" + quoted(echo) +
             ",\"ssid\":" + quoted(WiFi.SSID()) + ",\"rssi\":" + String(WiFi.RSSI()) + ",\"saved\":[";
  for (int i = 0; i < netCount; i++) j += (i ? "," : "") + quoted(nets[i].ssid);
  j += "]";
  String telling = doneId;
  if (doneId != "") j += ",\"done\":" + quoted(doneId) + ",\"state\":" + quoted(doneState) + ",\"reason\":" + String(doneReason);
  if (tellNetworks) j += ",\"networks\":" + scanJson;
  j += "}";

  WiFiClientSecure client;
  client.setInsecure();                         // the message is locked by itself, so the certificate does not matter
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(8000);
  int code = 0;
  String body, text, value;
  if (http.begin(client, SITE_SYNC_URL + sensorId)) {
    http.addHeader("Content-Type", "text/plain");
    code = http.POST(lockText(j));
    if (code == 200) body = http.getString();
    http.end();
  }
  syncEvery = doneId != "" ? 10000 : 60000;     // the website is away or does not know this key: ask less often
  if (code != 200 || !openText(body, text) || !field(text, "echo", value) || value != echo) {
    Serial.println("Website link: no answer (" + String(code) + ")");
    return false;
  }
  syncEvery = field(text, "soon", value) ? 3000 : 10000;
  if (telling == doneId) doneId = "";
  tellNetworks = false;
  String id;
  if (field(text, "id", id) && id != "" && id != telling && field(text, "do", todo)) {
    todoId = id;
    todoNet = Net();
    field(text, "ssid", todoNet.ssid);
    todoHasPass = field(text, "pass", todoNet.pass);
  }
  return true;
}

// Moves to another network. It is only kept when the website answers there; otherwise the board goes back.
String moveTo(const Net& n) {
  Net old;
  int at = online() ? findNet(WiFi.SSID()) : -1;
  if (at >= 0) old = nets[at];
  joining = true;
  joinState = "trying";
  bool ok = join(n, 25000), reached = false;
  String state = joinResult(ok);
  for (int i = 0; ok && !reached && i < 3; i++) { if (i) wait(2000); reached = askSite(); }
  todoId = "";                                  // askSite() was offered this same change again
  if (ok && !reached) state = "nointernet";
  int reason = lastReason;
  if (state == "ok") rememberNet(n);
  else {
    WiFi.disconnect();
    Serial.println("Going back to the old Wi-Fi");
    if (old.ssid == "" || !join(old, 20000)) { lastJoinTry = 0; connectWiFi(); }
  }
  joining = false;
  joinState = "idle";
  doneReason = reason;
  return state;
}

void doChange() {
  String id = todoId, state = "ok";
  Net n = todoNet;
  int known = findNet(n.ssid);
  doneReason = 0;
  todoId = "";
  todoNet = Net();
  if (!todoHasPass && known >= 0) n.pass = nets[known].pass;
  if (todo == "scan") { scan(); WiFi.scanDelete(); tellNetworks = true; }
  else if (todo == "join") state = (known < 0 && !todoHasPass) ? String("badpass") : moveTo(n);
  else if (todo == "add") {
    if (known >= 0) { nets[known].pass = n.pass; saveNets(); } else rememberNet(n, 1);
  } else if (todo == "forget") {
    if (online() && WiFi.SSID() == n.ssid) state = "inuse";
    else if (known >= 0) { dropNet(known); saveNets(); }
  } else state = "failed";
  doneId = id;
  doneState = state;
  askSite();                                    // tell the website right away
}

void syncWithSite() {
  if (linkKey == "" || !online() || wantJoin || millis() - lastSync < syncEvery) return;
  if (askSite() && todoId != "") doChange();
}

void startSiteLink() {
  bootNumber = prefs.getUInt("boot", 0) + 1;
  prefs.putUInt("boot", bootNumber);
}
