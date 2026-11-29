// Kleiner Browser-Fernsteuerer über das DevTools-Protokoll (für UI-Tests des Editors).
// const b = await Browser.launch(); const page = await b.open(url); await page.eval('1+1'); await page.shot('a.png');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export class Browser {
  static async launch({ width = 1500, height = 950, port = 9333 } = {}) {
    const dir = fs.mkdtempSync(path.join(process.env.CDP_TMP || os.tmpdir(), 'pixoo-cdp-'));
    const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${width},${height}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) break; } catch (e) { /* startet noch */ } await sleep(200); }
    const b = new Browser(); b.proc = proc; b.port = port; b.dir = dir; b.width = width; b.height = height; return b;
  }
  async open(url) {
    const t = await (await fetch(`http://127.0.0.1:${this.port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
    const p = new Page(t.webSocketDebuggerUrl); await p.ready;
    await p.send('Runtime.enable'); await p.send('Page.enable');
    await p.send('Emulation.setDeviceMetricsOverride', { width: this.width, height: this.height, deviceScaleFactor: 1, mobile: false });
    return p;
  }
  close() { try { this.proc.kill(); } catch (e) { /* egal */ } setTimeout(() => { try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch (e) { /* egal */ } }, 1500); }
}

class Page {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 1; this.cbs = new Map(); this.logs = [];
    this.ready = new Promise(r => (this.ws.onopen = r));
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.cbs.has(m.id)) { const c = this.cbs.get(m.id); this.cbs.delete(m.id); m.error ? c.rej(new Error(m.error.message)) : c.res(m.result); }
      if (m.method === 'Runtime.consoleAPICalled') this.logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
      if (m.method === 'Runtime.exceptionThrown') this.logs.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    };
  }
  send(method, params = {}) { const id = this.id++; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => this.cbs.set(id, { res, rej })); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async waitFor(expr, ms = 10000) { const t = Date.now(); while (Date.now() - t < ms) { if (await this.eval(expr).catch(() => false)) return true; await sleep(100); } throw new Error('Zeitüberschreitung: ' + expr); }
  async shot(file) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); }
  async mouse(type, x, y, button = 'left') { await this.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 }); }
  async key(key, code, keyCode) { for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode }); }
}
export { sleep };
