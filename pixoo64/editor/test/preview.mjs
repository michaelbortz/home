// Test gegen das echte HA: node test/preview.mjs <pages.json>
// - Import -> Export muss die Live-Seite unverändert lassen.
// - Neue Elementtypen erzeugen Vorlagen, die HA fehlerfrei auswertet.
// - Ausgabe der Vorschau als Text-Grafik.
// Braucht HA_TOKEN in der Umgebung.
import fs from 'node:fs';
import * as core from '../www/pixoo-editor/core.js';

const pages = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'FEHLER ') + msg); if (!ok) fail++; };

// ---- Round-Trip ----
const project = core.newProject();
project.pages = core.importPages(pages, project.settings);
const out = core.emitProject(project);
const canon = (v) => Array.isArray(v) ? v.map(canon) : (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
check(JSON.stringify(canon(out)) === JSON.stringify(canon(pages)), 'Import -> Export identisch mit Live-Seite');
console.log('     Elemente:', project.pages[0].elements.map(e => `${e.type}:${e.name}`).join(' | '));

// ---- Neue Elemente ----
const p2 = { id: 'p2', name: 'Test', elements: [] };
const add = (t, patch) => { const e = Object.assign(core.newElement(t, project), patch); p2.elements.push(e); return e; };
add('time', { x: 6, y: 5 });
add('sensor', { x: 6, y: 21, source: { mode: 'entity', entity: 'sensor.aqara_sensor_6_temperature', format: 'number', decimals: 1, width: 4, prefix: 'IN ', suffix: '°', fallback: '--' } });
add('sensor', { x: 6, y: 28, source: { mode: 'entity', entity: 'sensor.gibt_es_nicht', format: 'number', decimals: 1, width: 4, prefix: 'XX ', suffix: '°', fallback: '--' } });
add('icon', { x: 2, y: 40, iconId: 'window_closed', rules: [{ cond: { mode: 'entity', entity: 'binary_sensor.0x54ef44100142bf54_contact', op: 'eq', value: 'on' }, iconId: 'window_open' }] });
add('rect', { x: 12, y: 40, w: 8, h: 4, cond: { mode: 'entity', entity: 'input_boolean.thermostat_sommermodus', op: 'eq', value: 'off' }, color: { mode: 'rgb', rgb: [0, 120, 255], rules: [{ cond: { mode: 'entity', entity: 'sensor.aqara_sensor_6_temperature', op: 'gt', value: '30' }, rgb: [255, 0, 0] }] } });
add('text', { x: 40, y: 40, align: 'center', source: { mode: 'static', text: 'Hi {{x}}' }, color: { mode: 'css', name: 'red' } });
add('icon', { x: 30, y: 50, iconId: 'dishes', cond: { mode: 'template', expr: "states('input_select.geschirrspuler_status') != 'xyz'" } });
project.icons.push({ id: 'smile', name: 'Smiley bunt', rows: ['.aaa.', 'a#.#a', 'aaaaa', 'a.b.a', '.aaa.'], palette: { a: [255, 200, 0], b: [255, 0, 0] } });
add('icon', { x: 50, y: 55, iconId: 'smile', color: { mode: 'rgb', rgb: [0, 0, 255], rules: [{ cond: { mode: 'entity', entity: 'sensor.aqara_sensor_6_temperature', op: 'lt', value: '100' }, rgb: [0, 255, 0] }] } });
add('icon', { x: 56, y: 2, iconId: 'smile', cond: { mode: 'entity', entity: 'input_boolean.thermostat_sommermodus', op: 'eq', value: 'on' } });
project.pages.push(p2);

// ---- HA-Vorlagen auswerten ----
const ws = new WebSocket('ws://homeassistant.local:8123/api/websocket');
let nextId = 1; const pend = new Map(); const cache = new Map();
await new Promise((res, rej) => {
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: process.env.HA_TOKEN }));
    else if (m.type === 'auth_ok') res();
    else if (m.type === 'auth_invalid') rej(new Error('auth'));
    else if (pend.has(m.id)) {
      const { tpl, done } = pend.get(m.id);
      if (m.type === 'result' && !m.success) { cache.set(tpl, { state: 'error', message: m.error.message }); pend.delete(m.id); done(); }
      else if (m.type === 'event') {
        cache.set(tpl, m.event.error ? { state: 'error', message: m.event.error } : { state: 'ok', value: m.event.result });
        pend.delete(m.id); done();
      }
    }
  };
});
const resolveAll = (tpls) => Promise.all(tpls.map(tpl => new Promise(done => { const id = nextId++; pend.set(id, { tpl, done }); ws.send(JSON.stringify({ id, type: 'render_template', template: tpl, report_errors: true })); })));

async function render(page) {
  const ctx = core.projectCtx(project);
  const { page: p, owners } = core.emitPage(page, ctx);
  for (let pass = 0; pass < 6; pass++) {
    const need = new Set();
    const lookup = (t) => { if (cache.has(t)) return cache.get(t); need.add(t); return { state: 'pending' }; };
    const frame = new core.Frame();
    const res = core.renderComponents(p.components, lookup, frame, owners);
    if (!need.size) return { frame, res };
    await resolveAll([...need]);
  }
  throw new Error('Vorlagen werden nicht fertig');
}

function ascii(frame) {
  const lines = [];
  for (let y = 0; y < core.SIZE; y++) {
    let l = '';
    for (let x = 0; x < core.SIZE; x++) { const i = (x + y * core.SIZE) * 3; l += frame.px[i] + frame.px[i + 1] + frame.px[i + 2] > 0 ? '█' : '·'; }
    lines.push(String(y).padStart(2) + ' ' + l);
  }
  return lines.join('\n');
}

for (const pg of project.pages) {
  const { frame, res } = await render(pg);
  console.log(`\n== ${pg.name} ==  Fehler: ${res.issues.length ? JSON.stringify(res.issues) : 'keine'}  Seitenabbruch: ${res.pageError || 'nein'}`);
  check(!res.pageError && !res.issues.some(i => i.level === 'error'), `${pg.name}: HA wertet alle Vorlagen fehlerfrei aus`);
  console.log(ascii(frame));
}
const yaml = core.toYaml([core.emitPage(p2, core.projectCtx(project)).page]);
fs.writeFileSync(new URL('./out-test-page.yaml', import.meta.url), yaml);
console.log('\nYAML-Auszug (Testseite):\n' + yaml.split('\n').slice(0, 75).join('\n'));
// Farbe prüfen: Smiley-Auge (#) muss grün sein (Regel greift), Rand gelb, Mund rot
{
  const { frame } = await render(p2);
  const px = (x, y) => { const i = (x + y * 64) * 3; return [frame.px[i], frame.px[i + 1], frame.px[i + 2]].join(','); };
  check(px(51, 56) === '0,255,0' && px(50, 56) === '255,200,0' && px(52, 58) === '255,0,0', `Icon-Farben: Auge ${px(51, 56)}, Rand ${px(50, 56)}, Mund ${px(52, 58)}`);
  check(px(57, 2) === '0,0,0', 'Icon mit Sichtbarkeit (Sommermodus aus) ist ausgeblendet');
}
ws.close();
process.exit(fail ? 1 : 0);
