// Talks to a FrostGuard board on the USB cable (Web Serial: Chrome and Edge on a computer).
// The board answers lines that start with "@fg "; everything else it prints is its normal log.
// Nothing in here goes to the FrostGuard server: the Wi-Fi password travels only through the cable.
export const usbWorks = () => 'serial' in navigator;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pack = (fields) => Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

export class Board {
  constructor(port, onLost) { this.port = port; this.onLost = onLost; this.waiting = []; this.open = false; }

  // Asks the person to choose the board, then waits until it answers. Throws { message }, or { cancelled }.
  static async connect(onLost) {
    let port;
    try { port = await navigator.serial.requestPort(); } catch (e) { throw { cancelled: true }; }
    const board = new Board(port, onLost);
    try { await port.open({ baudRate: 115200, bufferSize: 4096 }); } catch (e) {
      throw { message: 'Another program is using the board. Close the Arduino Serial Monitor and other FrostGuard tabs, then try again.' };
    }
    board.open = true;
    // RTS first: the other order would restart the board.
    try { await port.setSignals({ requestToSend: false }); await port.setSignals({ dataTerminalReady: false }); } catch (e) { /* not every cable chip has these */ }
    board.reading = board.read();
    for (let i = 0; i < 15 && board.open; i++) {   // the board may be starting or busy sending
      try { board.first = await board.ask('status', 'status', 2000); return board; } catch (e) { /* ask again */ }
    }
    await board.close();
    throw { message: 'The board did not answer. Check that you picked the right one, and that it has the new board program (version 3).' };
  }

  async read() {
    const text = new TextDecoder();
    let rest = '';
    try {
      this.reader = this.port.readable.getReader();
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        const lines = (rest + text.decode(value, { stream: true })).split(/\r?\n/);
        rest = lines.pop().slice(-8000);
        lines.forEach((l) => this.line(l));
      }
    } catch (e) { /* unplugged */ }
    try { this.reader?.releaseLock(); } catch (e) { /* already free */ }
    if (this.open) { this.open = false; this.port.close().catch(() => {}); this.onLost?.(); }
  }

  line(l) {
    if (!l.startsWith('@fg ')) return;
    let msg;
    try { msg = JSON.parse(l.slice(4)); } catch (e) { return; }
    const i = this.waiting.findIndex((w) => w.type === msg.type);
    if (i >= 0) this.waiting.splice(i, 1)[0].done(msg);
  }

  async ask(command, type, ms = 25000) {
    if (!this.open) throw { message: 'The board is not connected.' };
    const answer = new Promise((done, fail) => {
      const w = { type, done: (m) => { clearTimeout(t); done(m); } };
      const t = setTimeout(() => { this.waiting = this.waiting.filter((x) => x !== w); fail({ message: 'The board did not answer. Try again.' }); }, ms);
      this.waiting.push(w);
    });
    answer.catch(() => {});
    const writer = this.port.writable.getWriter();
    try { await writer.write(new TextEncoder().encode(`\n@fg ${command}\n`)); } finally { writer.releaseLock(); }
    return answer;
  }

  status() { return this.ask('status', 'status'); }

  async scan(fresh) {
    let j = await this.ask(fresh ? 'scan fresh' : 'scan', 'scan');
    for (let i = 0; j.scanning && i < 30; i++) { await sleep(1000); j = await this.ask('scan', 'scan'); }
    return j.networks;
  }

  // Gives the board a network and waits until it has tried it. Resolves to its status.
  async join(fields) {
    const j = await this.ask(`save ${pack(fields)}`, 'saved');
    if (j.error) throw { message: j.error };
    for (let i = 0; i < 45; i++) { await sleep(1000); const s = await this.status(); if (s.state !== 'trying') return s; }
    throw { message: 'The board is taking too long. Unplug it, plug it in and try again.' };
  }

  async save(fields) {
    const j = await this.ask(`save ${pack(fields)}`, 'saved');
    if (j.error) throw { message: j.error };
  }

  forget(ssid) { return this.ask(`forget ${pack({ ssid })}`, 'status'); }

  async close() {
    if (!this.open) return;
    this.open = false;
    try { await this.reader?.cancel(); await this.reading; await this.port.close(); } catch (e) { /* already gone */ }
  }
}
