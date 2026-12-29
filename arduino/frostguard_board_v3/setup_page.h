// The small web page the board shows on its own setup Wi-Fi. It needs no internet, so everything is inside this file.
#pragma once
const char SETUP_PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FrostGuard Wi-Fi setup</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F6F5F0;color:#111;font:16px/1.5 system-ui,sans-serif}
main{max-width:460px;margin:0 auto;padding:24px 16px 48px}
h1{margin:0 0 6px;font-size:30px;line-height:1.1;letter-spacing:-.02em}h1:after{content:"";display:block;width:56px;height:7px;margin-top:12px;border-radius:4px;background:#FFD21F}
p{margin:12px 0;color:#4d4d52}section{background:#fff;border-radius:20px;padding:16px;margin-top:16px}
label{display:block;margin:14px 0 6px;font-weight:600;font-size:15px}
input[type=text],input[type=password]{width:100%;height:50px;padding:0 14px;border:1.5px solid transparent;border-radius:13px;background:#F2F1EB;color:#111;font:inherit}
input:focus{outline:0;background:#fff;border-color:#111;box-shadow:0 0 0 4px rgba(255,210,31,.55)}
button{font:inherit;color:#111;cursor:pointer}button:focus-visible,summary:focus-visible{outline:3px solid #111;outline-offset:2px}
.go{width:100%;min-height:54px;margin-top:18px;border:0;border-radius:15px;background:#FFD21F;font-weight:700}.go:disabled{opacity:.5}
#list button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:52px;padding:8px 14px;margin-bottom:6px;border:2px solid transparent;border-radius:13px;background:#F2F1EB;text-align:left;font-weight:600;overflow-wrap:anywhere}
#list button[aria-pressed=true]{border-color:#111;background:#FFF6CC}#list span{flex:none;font-size:13px;font-weight:500;color:#5E5E63}
.head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.head b{font-size:18px}
.link{min-height:44px;border:0;background:none;text-decoration:underline;font-size:15px}
.show{display:flex;align-items:center;gap:9px;min-height:44px;margin:4px 0 0;font-weight:500}.show input{width:20px;height:20px;accent-color:#111}
#msg{display:none;margin-top:16px;padding:14px;border-radius:14px;background:#FFF6CC;font-weight:600}#msg.bad{background:#FFE9E7;color:#A5150D}#msg.ok{background:#DDF5E5;color:#0D5A2B}
summary{min-height:44px;padding-top:12px;margin-top:8px;font-weight:600;cursor:pointer}small{display:block;margin-top:6px;color:#5E5E63}
</style></head><body><main>
<h1>Connect this board to Wi-Fi</h1>
<p>Pick your Wi-Fi and type its password. The password stays on this board.</p>
<form id="f"><section>
<div class="head"><b>Wi-Fi near the board</b><button type="button" class="link" id="again">Search again</button></div>
<div id="list"><p>Searching…</p></div>
<label for="ssid">Wi-Fi name</label><input type="text" id="ssid" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false">
<label for="pass">Password</label><input type="password" id="pass" maxlength="63" autocomplete="off" autocapitalize="none" spellcheck="false">
<label class="show"><input type="checkbox" id="show"> Show password</label>
<small>Only 2.4 GHz Wi-Fi works. A 5 GHz network will not be in this list. On an iPhone hotspot, turn on "Maximise Compatibility".</small>
<details><summary>Sensor ID and key</summary>
<label for="id">Sensor ID</label><input type="text" id="id" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false">
<label for="key">Sensor key</label><input type="text" id="key" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false">
<small id="keyhint">Leave this empty, unless the FrostGuard website gave you a key.</small></details>
<button class="go" id="go">Connect</button></section></form>
<div id="msg" role="status"></div>
</main><script>
var $=function(i){return document.getElementById(i)},nets=[],oldId='',waiting=false,lost=0;
function say(t,c){var m=$('msg');m.textContent=t;m.className=c||'';m.style.display='block';m.scrollIntoView({block:'nearest'})}
function get(u,o){return fetch(u,o).then(function(r){return r.json()})}
function pick(n){$('ssid').value=n;mark();$('pass').value='';$('pass').focus()}
function mark(){var v=$('ssid').value,s=nets.filter(function(n){return n.ssid===v})[0];
[].forEach.call($('list').querySelectorAll('button'),function(b){b.setAttribute('aria-pressed',b.dataset.n===v)});
$('pass').placeholder=s&&s.saved?'Saved. Leave empty to keep it':s&&!s.lock?'No password needed':''}
function draw(){var l=$('list');l.textContent='';if(!nets.length){var p=document.createElement('p');p.textContent='No Wi-Fi found. Move closer to the router, then search again.';l.appendChild(p)}
nets.forEach(function(n){var b=document.createElement('button'),s=document.createElement('span');b.type='button';b.dataset.n=n.ssid;b.appendChild(document.createTextNode(n.ssid));
s.textContent=(n.saved?'Saved, ':'')+(n.login?'needs a login, will not work':(n.rssi>-60?'strong':n.rssi>-75?'good':'weak')+(n.lock?'':', open'));b.appendChild(s);b.onclick=function(){pick(n.ssid)};l.appendChild(b)});mark()}
function scan(fresh){$('list').innerHTML='<p>Searching…</p>';$('again').disabled=true;var tries=0;
(function ask(first){get('/scan'+(first&&fresh?'?fresh=1':'')).then(function(j){if(j.scanning&&tries++<20)return setTimeout(ask,1200);nets=j.networks||[];draw();$('again').disabled=false}).catch(function(){if(tries++<20)setTimeout(ask,1500);else{draw();$('again').disabled=false}})})(true)}
function poll(){if(!waiting)return;get('/status').then(function(j){lost=0;
if(j.state==='trying')return setTimeout(poll,1500);waiting=false;$('go').disabled=false;
if(j.state==='ok')say('Connected to '+j.ssid+'. The board now sends readings by itself. You can close this page and go back to your normal Wi-Fi.','ok');
else say({badpass:'Wrong password. Check capital letters and try again.',notfound:'The board cannot see this Wi-Fi. Check the name, and that it is 2.4 GHz.',noip:'The password is right, but the Wi-Fi gave the board no address. Restart the hotspot or router and try again.'}[j.state]||'Could not connect (reason '+j.reason+'). Move the board closer to the router and try again.','bad')
}).catch(function(){if(++lost<8)return setTimeout(poll,1500);waiting=false;$('go').disabled=false;
say('This page lost the board. That usually means it joined your Wi-Fi. Go back to your normal Wi-Fi and look at the Sensors list on the FrostGuard website.')})}
$('ssid').oninput=mark;$('again').onclick=function(){scan(true)};$('show').onchange=function(){$('pass').type=this.checked?'text':'password'};
$('f').onsubmit=function(e){e.preventDefault();var s=$('ssid').value,p=$('pass').value,n=nets.filter(function(x){return x.ssid===s})[0],b=new URLSearchParams();
if(!s)return say('Pick a Wi-Fi first.','bad');
if(!p&&(!n||(n.lock&&!n.saved)))return say('Type the Wi-Fi password.','bad');
if(p&&p.length<8)return say('A Wi-Fi password has at least 8 characters.','bad');
b.set('ssid',s);if(p||!n.saved)b.set('pass',p);
if($('id').value.trim()&&$('id').value.trim().toUpperCase()!==oldId)b.set('id',$('id').value.trim());if($('key').value.trim())b.set('key',$('key').value.trim());
$('go').disabled=true;say('Connecting to '+s+'. This takes up to 30 seconds.');
get('/save',{method:'POST',body:b}).then(function(j){if(j.error){$('go').disabled=false;return say(j.error,'bad')}waiting=true;lost=0;setTimeout(poll,1500)}).catch(function(){$('go').disabled=false;say('The board did not answer. Try again.','bad')})};
get('/status').then(function(j){oldId=j.id||'';$('id').value=oldId;if(j.has_key)$('keyhint').textContent='A key is saved. Leave this empty to keep it.'}).catch(function(){});
scan(false);
</script></body></html>)HTML";
