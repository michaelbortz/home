// UI-Test im Edge (headless): node test/ui.mjs <ausgabeordner>
// Voraussetzung: tools/dev-server.mjs läuft auf Port 8765.
import { Browser, sleep } from '../tools/cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';

const out = process.argv[2] || '.';
fs.mkdirSync(out, { recursive: true });
const shot = (p, n) => p.shot(path.join(out, n + '.png'));
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'FEHLER ') + msg); if (!ok) fail++; };

const b = await Browser.launch({ width: 1500, height: 950 });
try {
  const p = await b.open('http://127.0.0.1:8765/#mockpixoo');
  const R = 'document.getElementById("p").shadowRoot';
  await p.waitFor(`${R} && ${R}.querySelector('#modal:not([hidden])')`, 20000);
  await sleep(300);
  await shot(p, '01-willkommen');
  check(true, 'Panel startet, Willkommensdialog sichtbar');

  // Aktuelle Seite vom Pixoo übernehmen
  await p.eval(`${R}.querySelector('[data-act="m-import"]').click()`);
  await p.waitFor(`${R}.querySelectorAll('.el-row').length === 6`, 15000);
  await p.waitFor(`!${R}.querySelector('#issues').textContent.includes('geholt')`, 15000);
  await sleep(500);
  await shot(p, '02-import');
  const lit = await p.eval(`(() => { const f = document.getElementById('p').lastFrame; let n = 0; for (let i = 0; i < f.px.length; i += 3) if (f.px[i] | f.px[i+1] | f.px[i+2]) n++; return n; })()`);
  check(lit > 300, `Vorschau der importierten Seite zeichnet ${lit} Pixel`);
  const issues = await p.eval(`${R}.querySelector('#issues').innerText`);
  check(!issues.trim(), 'Keine Fehlermeldungen in der Vorschau' + (issues.trim() ? ': ' + issues : ''));

  // Uhrzeit anklicken (Pixel bei x 12, y 8) und 3 Pixel nach rechts ziehen
  const cvRect = await p.eval(`(() => { const r = ${R}.querySelector('#cv').getBoundingClientRect(); return [r.left, r.top, r.width]; })()`);
  const z = cvRect[2] / 64;
  const at = (x, y) => [cvRect[0] + (x + 0.5) * z, cvRect[1] + (y + 0.5) * z];
  await p.mouse('mousePressed', ...at(11, 8));
  await p.mouse('mouseMoved', ...at(13, 8));
  await p.mouse('mouseMoved', ...at(14, 9));
  await p.mouse('mouseReleased', ...at(14, 9));
  await sleep(400);
  const sel = await p.eval(`(() => { const e = document.getElementById('p').el; return e && [e.name, e.x, e.y]; })()`);
  check(sel && sel[1] === 9 && sel[2] === 6, 'Uhrzeit per Maus gewählt und um (3,1) verschoben: ' + JSON.stringify(sel));
  await shot(p, '03-uhrzeit-gewaehlt');
  // Rückgängig
  await sleep(500);
  await p.eval(`document.getElementById('p').doUndo()`);
  await sleep(300);
  const after = await p.eval(`(() => { const pg = document.getElementById('p').page; const e = pg.elements.find(x => x.name === 'Uhrzeit'); return [e.x, e.y]; })()`);
  check(after[0] === 6 && after[1] === 5, 'Rückgängig setzt die Uhrzeit zurück: ' + JSON.stringify(after));

  // Neue Seite mit Sensor, Icon und Farbregel
  await p.eval(`${R}.querySelector('[data-act="page-add"]').click()`);
  await p.eval(`${R}.querySelector('[data-act="add"][data-type="sensor"]').click()`);
  const setInput = (sel2, val, ev = 'input') => p.eval(`(() => { const i = ${R}.querySelector('${sel2}'); i.value = ${JSON.stringify(val)}; i.dispatchEvent(new Event('${ev}', { bubbles: true, composed: true })); return !!i; })()`);
  await setInput('[data-bind="source.entity"]', 'sensor.aqara_sensor_6_temperature');
  await setInput('[data-bind="source.entity"]', 'sensor.aqara_sensor_6_temperature', 'change');
  await setInput('[data-bind="source.prefix"]', 'IN ');
  await setInput('[data-bind="x"]', '4'); await setInput('[data-bind="y"]', '10');
  await p.eval(`${R}.querySelector('[data-act="add-color-rule"]').click()`);
  await setInput('[data-bind="color.rules.0.cond.entity"]', 'sensor.aqara_sensor_6_temperature');
  await p.eval(`(() => { const s = ${R}.querySelector('[data-bind="color.rules.0.cond.op"]'); s.value = 'gt'; s.dispatchEvent(new Event('change', { bubbles: true, composed: true })); })()`);
  await setInput('[data-bind="color.rules.0.cond.value"]', '10');
  await sleep(1200);
  const res = await p.eval(`${R}.querySelector('[data-result]').innerText`);
  check(/Ergebnis: IN/.test(res), 'Sensor-Text zeigt Live-Wert: ' + res);
  const col = await p.eval(`(() => { const f = document.getElementById('p').lastFrame; for (let i = 0; i < f.px.length; i += 3) if (f.px[i] | f.px[i+1] | f.px[i+2]) return [f.px[i], f.px[i+1], f.px[i+2]].join(','); })()`);
  check(col === '255,0,0', 'Farbregel (> 10 °C = rot) greift: ' + col);
  await shot(p, '04-sensor-regel');

  // Icon hinzufügen und im Icon-Editor malen
  await p.eval(`${R}.querySelector('[data-act="add"][data-type="icon"]').click()`);
  await setInput('[data-bind="x"]', '40'); await setInput('[data-bind="y"]', '30');
  await p.eval(`${R}.querySelector('[data-act="icon-new"]').click()`);
  await p.waitFor(`${R}.querySelector('#ie-cv')`);
  await p.eval(`(() => { const t = ${R}.querySelector('#ie-text'); t.value = '..##..\\n.####.\\n######\\n.#..#.'; t.dispatchEvent(new Event('input')); })()`);
  await p.eval(`${R}.querySelector('[data-act="m-addcol"]').click()`);
  const ie = await p.eval(`(() => { const r = ${R}.querySelector('#ie-cv').getBoundingClientRect(); return [r.left, r.top, r.width / 6]; })()`);
  await p.mouse('mousePressed', ie[0] + 0.5 * ie[2], ie[1] + 3.5 * ie[2]);
  await p.mouse('mouseReleased', ie[0] + 0.5 * ie[2], ie[1] + 3.5 * ie[2]);
  await setInput('#ie-name', 'Haus');
  await sleep(200);
  await shot(p, '05-icon-editor');
  await p.eval(`${R}.querySelector('[data-act="m-save"]').click()`);
  await p.eval(`(() => { const s = ${R}.querySelector('[data-bind="iconId"]'); s.value = s.options[s.options.length - 1].value; s.dispatchEvent(new Event('change', { bubbles: true, composed: true })); })()`);
  await sleep(900);
  await shot(p, '06-seite2');
  const iconPx = await p.eval(`(() => { const f = document.getElementById('p').lastFrame; const g = (x, y) => { const i = (x + y * 64) * 3; return [f.px[i], f.px[i+1], f.px[i+2]].join(','); }; return [g(42, 30), g(40, 33)]; })()`);
  check(iconPx[0] !== '0,0,0' && iconPx[1] === '255,0,0', 'Neues Icon erscheint mit Element- und fester Farbe: ' + JSON.stringify(iconPx));

  // YAML
  await p.eval(`${R}.querySelector('[data-act="yaml"]').click()`);
  const yaml = await p.eval(`${R}.querySelector('textarea.yaml').value`);
  fs.writeFileSync(path.join(out, 'export.yaml'), yaml);
  check(yaml.startsWith('- page_type: components') && (yaml.match(/page_type/g) || []).length === 2, 'YAML enthält beide Seiten');
  await shot(p, '07-yaml');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click()`);

  // ---- Auf Pixoo übertragen (simulierter Options-Dialog, #mockpixoo) ----
  const P = 'document.getElementById("p")';
  const openPush = async () => {
    await p.eval(`${R}.querySelector('[data-act="push"]').click()`);
    await p.waitFor(`${R}.querySelector('#push-actions [data-act="m-push"]') || ${R}.querySelector('#push-body .issue.fatal')`, 20000);
  };
  await openPush();
  await shot(p, '09-push-pruefung');
  const pushText = await p.eval(`${R}.querySelector('#push-body').innerText`);
  check(/Seite 1/.test(pushText) && /Seite 2/.test(pushText) && /1 Seite\(n\) → neu: 2/.test(pushText), 'Prüfdialog listet beide Seiten und den Live-Stand');
  await p.eval(`${R}.querySelector('[data-act="m-push"]').click()`);
  await p.waitFor(`${R}.querySelector('#push-state') && !${R}.querySelector('#push-state').textContent.includes('Übertrage …')`, 15000);
  const st = await p.eval(`${R}.querySelector('#push-state').innerText`);
  check(/Übertragen\./.test(st), 'Übertragung meldet Erfolg: ' + st.trim());
  const pushed = await p.eval(`JSON.stringify(window.__mock.pushed[0].pages_data)`);
  const expected = await p.eval(`import('/www/pixoo-editor/core.js?v=1').then(c => JSON.stringify(c.emitProject(${P}.project)))`);
  check(pushed === expected, 'Übertragene pages_data = Editor-Stand');
  check(await p.eval(`!!window.__mock.pushed[0].ip_address && typeof window.__mock.pushed[0].scan_interval === 'number'`), 'IP und Intervall bleiben erhalten');
  check(await p.eval(`JSON.parse(localStorage.getItem('pixoo-dev-store')).pixoo_editor_backups.length === 1`), 'Alter Stand wurde als Sicherung abgelegt');
  await shot(p, '10-push-ok');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click()`);

  // Gleicher Stand nochmal -> Knopf gesperrt
  await openPush();
  check(await p.eval(`${R}.querySelector('[data-act="m-push"]').disabled && ${R}.querySelector('#push-body').innerText.includes('bereits genau')`), 'Unveränderter Stand: Übertragen gesperrt');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click()`);

  // Pixoo nicht erreichbar
  await p.eval(`window.__mock.fail = true; ${P}.page.elements[0].x += 1; ${P}.changed()`);
  await openPush();
  await p.eval(`${R}.querySelector('[data-act="m-push"]').click()`);
  await p.waitFor(`${R}.querySelector('#push-state') && ${R}.querySelector('#push-state').textContent.includes('Nicht übertragen')`, 15000);
  check(await p.eval(`${R}.querySelector('#push-state').textContent.includes('nicht erreichbar') && window.__mock.pushed.length === 1`), 'Pixoo nicht erreichbar: klare Meldung, nichts übertragen');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click(); window.__mock.fail = false`);

  // Seite, die auf dem Pixoo abbrechen würde -> gesperrt
  await p.eval(`(() => { const pr = ${P}.project; pr.pages[1].elements.push({ id: 'bad', type: 'code', name: 'Kaputt', x: 0, y: 0, tpl: "{{ 'abc' }}" }); ${P}.changed(); })()`);
  await openPush();
  check(await p.eval(`${R}.querySelector('[data-act="m-push"]').disabled && !!${R}.querySelector('#push-body .issue.fatal')`), 'Seite mit Abbruchfehler: Übertragen gesperrt');
  await shot(p, '11-push-gesperrt');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click()`);
  await p.eval(`(() => { const pg = ${P}.project.pages[1]; pg.elements = pg.elements.filter(e => e.id !== 'bad'); ${P}.changed(); })()`);

  // Wiederherstellen
  await p.eval(`${R}.querySelector('[data-act="history"]').click()`);
  await p.waitFor(`${R}.querySelector('[data-act="m-hist-restore"]')`);
  await p.eval(`window.confirm = () => true; ${R}.querySelector('[data-act="m-hist-restore"]').click()`);
  await p.waitFor(`${R}.querySelector('#hist-state') && ${R}.querySelector('#hist-state').textContent.includes('Wiederhergestellt')`, 15000);
  check(await p.eval(`window.__mock.pushed.length === 2 && window.__mock.pushed[1].pages_data.length === 1`), 'Früheren Stand (1 Seite) wiederhergestellt');
  await sleep(300);
  await shot(p, '12-historie');
  await p.eval(`${R}.querySelector('[data-act="m-close"]').click()`);

  // Gespeichert?
  await sleep(1600);
  check(await p.eval('window.__saved > 0'), 'Projekt wurde gespeichert');

  // Neu laden: Projekt kommt aus dem Speicher
  await p.send('Page.reload');
  await p.waitFor(`document.getElementById("p").shadowRoot && document.getElementById("p").shadowRoot.querySelectorAll('.tab').length === 2`, 20000);
  check(true, 'Nach Neuladen sind beide Seiten wieder da');
  await p.eval(`document.body.classList.add('light')`);
  await sleep(800);
  await shot(p, '08-hell');
  if (p.logs.length) console.log('Konsole:\n  ' + p.logs.join('\n  '));
  check(!p.logs.some(l => /EXCEPTION|error/i.test(l)), 'Keine JS-Fehler in der Konsole');
} catch (e) { console.log('FEHLER ' + e.message); fail++; }
finally { b.close(); }
process.exit(fail ? 1 : 0);
