// Pixoo-Editor – Kernlogik ohne Oberfläche (auch in Node testbar).
//
// 1. Zeichnen wie die Integration divoom_pixoo 1.24.0 (Schriften, Rechtecke, templatable).
// 2. Editor-Modell (Seiten, Elemente, Icons) -> pages_data der Integration.
// 3. pages_data -> Editor-Modell (Import).
// 4. YAML-Ausgabe.

import { FONTS, CSS_COLORS } from './fonts.js?v=1';

export const SIZE = 64;
export const DEFAULT_THEME_ENTITY = 'input_select.pixoo_farbe';
export const themeTemplate = (entity) => `{{ states('${entity}').split('|')[1].split(',') | map('int') | list }}`;

// ============================================================================
// Schriften
// ============================================================================

const TYPO = { '’': "'", '‘': "'", '“': '"', '”': '"', '—': '-', '–': '-', '…': '...', '→': '->', '←': '<-', '↑': '^', '↓': 'v' };

export const FONT_LIST = Object.entries(FONTS).map(([key, f]) => ({ key, display: f.display, kind: f.kind }));

/** FontManager.get_font(): Name ohne Groß/Klein, "font_" wird entfernt, unbekannt -> pico_8. */
export function getFont(name) {
  if (typeof name !== 'string' || !name.trim()) return FONTS.pico_8;
  const clean = name.trim().toLowerCase().replaceAll('font_', '');
  if (FONTS[clean]) return FONTS[clean];
  const alt = clean.replaceAll('-', '_');
  if (FONTS[alt]) return FONTS[alt];
  return FONTS.pico_8;
}
export function fontExists(name) {
  if (typeof name !== 'string' || !name.trim()) return true;
  const clean = name.trim().toLowerCase().replaceAll('font_', '');
  return !!(FONTS[clean] || FONTS[clean.replaceAll('-', '_')]);
}

function bdfGlyph(font, ch) {
  const g = font.glyphs;
  if (g[ch]) return g[ch];
  if (TYPO[ch] && g[TYPO[ch]]) return g[TYPO[ch]];
  const up = ch.toUpperCase();
  if (g[up]) return g[up];
  return g['?'] || null;
}
function bdfCharWidth(font, ch) {
  if (ch === ' ') return font.glyphs[' '] ? font.glyphs[' '][0] : 2;
  const g = bdfGlyph(font, ch);
  return g ? g[0] : 3;
}
function matrixGlyph(font, ch) {
  const g = font.glyphs;
  if (g[ch]) return g[ch];
  if (TYPO[ch] && g[TYPO[ch]]) return g[TYPO[ch]];
  const up = ch.toUpperCase();
  if (g[up]) return g[up];
  return null;
}
function matrixLineHeight(font) {
  const d = font.glyphs['0'] || font.glyphs['A'];
  const h = d && d.length > 1 && d[d.length - 1] > 0 ? Math.trunc((d.length - 1) / d[d.length - 1]) : 5;
  return h + 1;
}

export function textWidth(text, font) {
  text = String(text);
  if (font.kind === 'bdf') { let w = 0; for (const c of text) w += bdfCharWidth(font, c); return w; }
  let w = 0;
  for (const c of text) { const g = matrixGlyph(font, c); w += (g ? g[g.length - 1] : 0) + 1; }
  return Math.max(0, w - 1);
}

/** Zeichnet Text wie BdfFont.draw_text / BitMatrixFont.draw_text. */
export function drawText(frame, text, xy, rgb, font, align, owner) {
  const lines = String(text).split('\n');
  let yOff = 0;
  const lh = font.kind === 'bdf' ? font.lineHeight : matrixLineHeight(font);
  for (const line of lines) {
    let xOff = 0;
    if (align === 'center') xOff = -Math.trunc(textWidth(line, font) / 2);
    else if (align === 'right') xOff = -textWidth(line, font);
    let cx = xy[0] + xOff;
    const cy = xy[1] + yOff;
    for (const ch of line) {
      if (font.kind === 'bdf') {
        if (ch === ' ') { cx += bdfCharWidth(font, ' '); continue; }
        const g = bdfGlyph(font, ch);
        if (!g) { cx += bdfCharWidth(font, '?'); continue; }
        const [adv, w, h, xoff, yoff] = g;
        const top = cy + font.baseline - yoff - h + 1;
        const left = cx + xoff;
        for (let r = 0; r < h; r++) {
          const row = g[5 + r] || '';
          for (let c = 0; c < row.length; c++) if (row[c] === '1') frame.set(left + c, top + r, rgb, owner);
        }
        cx += adv;
      } else {
        const g = matrixGlyph(font, ch);
        if (!g) continue; // Integration: unbekanntes Zeichen, kein Vorschub
        const w = g[g.length - 1];
        for (let i = 0; i < g.length - 1; i++) if (g[i] === 1) frame.set(cx + (i % w), cy + Math.trunc(i / w), rgb, owner);
        cx += w + 1;
      }
    }
    yOff += lh;
  }
}

// ============================================================================
// Bildpuffer
// ============================================================================

export class Frame {
  constructor() { this.px = new Uint8ClampedArray(SIZE * SIZE * 3); this.owner = new Int32Array(SIZE * SIZE).fill(-1); }
  set(x, y, rgb, owner = -1) {
    x = Math.trunc(x); y = Math.trunc(y);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const i = x + y * SIZE;
    const c = rgb.map(v => Math.max(0, Math.min(255, Number(v) || 0)));
    this.px[i * 3] = c[0]; this.px[i * 3 + 1] = c[1]; this.px[i * 3 + 2] = c[2];
    this.owner[i] = owner;
  }
}

// ============================================================================
// Vorlagen-Werte wie in HA (Template.async_render mit parse_result)
// ============================================================================

export const isTemplate = (s) => typeof s === 'string' && /\{\{|\{%|\{#/.test(s);

/** Ergebnis-Parsing statischer Strings wie Template._parse_result (vereinfacht). */
export function pyLiteral(s) {
  const t = s.trim();
  if (/^-?\d+$/.test(t) && !/^-?0\d/.test(t)) return parseInt(t, 10);
  if (/^-?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return parseFloat(t);
  if (t === 'True') return true;
  if (t === 'False') return false;
  if (t === 'None') return null;
  if (/^[[(].*[\])]$/s.test(t)) {
    try {
      const js = t.replace(/^\(/, '[').replace(/\)$/, ']').replace(/'/g, '"').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null');
      const v = JSON.parse(js); if (Array.isArray(v)) return v;
    } catch (e) { /* bleibt String */ }
  }
  return s;
}

/** str() von Python für gerenderte Werte. */
export function pyStr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (Array.isArray(v)) return '[' + v.map(x => typeof x === 'string' ? `'${x}'` : pyStr(x)).join(', ') + ']';
  if (typeof v === 'object') return '{' + Object.entries(v).map(([k, x]) => `'${k}': ${typeof x === 'string' ? `'${x}'` : pyStr(x)}`).join(', ') + '}';
  return String(v);
}
const pyBool = (v) => !(v === false || v === 0 || v === '' || v === null || v === undefined || (Array.isArray(v) && v.length === 0));

/**
 * Wert so auflösen, wie die Integration Template(str(value)).async_render() aufruft.
 * lookup(tpl) liefert {state:'ok', value} | {state:'pending'} | {state:'error', message}.
 */
export function resolveValue(value, lookup) {
  if (typeof value !== 'string') {
    if (value === undefined) return { state: 'ok', value: null };
    return { state: 'ok', value };
  }
  if (!isTemplate(value)) return { state: 'ok', value: pyLiteral(value) };
  return lookup(value);
}

function renderColor(value, lookup) {
  const r = resolveValue(value === undefined ? null : value, lookup);
  if (r.state !== 'ok') return { ...r, rgb: [255, 255, 255] };
  let v = r.value;
  if (Array.isArray(v)) return { state: 'ok', rgb: v };
  if (typeof v === 'string' && CSS_COLORS[v]) { const h = CSS_COLORS[v]; return { state: 'ok', rgb: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) }; }
  return { state: 'ok', rgb: [255, 255, 255] };
}

class PageError extends Error {}

/**
 * Zeichnet eine Komponentenliste wie Pixoo64._render_page (page_type components).
 * Meldet, was auf dem Gerät passieren würde: Template-Fehler (Element fehlt / "Template Error")
 * und Fehler, die die ganze Seite abbrechen (Gerät zeigt dann nichts Neues).
 */
export function renderComponents(components, lookup, frame, owners) {
  const out = { pending: false, issues: [], pageError: null };
  const list = components.map((c, i) => ({ c, owner: owners ? owners[i] : -1 }));
  const issue = (owner, level, msg) => out.issues.push({ owner, level, msg });
  try {
    for (let i = 0; i < list.length; i++) {
      const { c, owner } = list[i];
      if (!c || typeof c !== 'object' || Array.isArray(c)) throw new PageError(`Ungültiger Baustein (${pyStr(c).slice(0, 40)}) – kein Objekt`);
      const type = c.type;
      if (type === undefined) throw new PageError('Baustein ohne "type"');
      if (type === 'text') {
        let text;
        const r = resolveValue(c.content, lookup);
        if (r.state === 'pending') { out.pending = true; continue; }
        if (r.state === 'error') { text = 'Template Error'; issue(owner, 'error', 'Text: ' + r.message); }
        else text = pyStr(r.value);
        if (!Array.isArray(c.position) || c.position.length < 2) throw new PageError('Text ohne gültige "position"');
        const pos = c.position.map(Number);
        if (pos.some(v => !Number.isFinite(v))) throw new PageError('Text-Position muss aus Zahlen bestehen');
        if (c.font && !fontExists(c.font)) issue(owner, 'warn', `Unbekannte Schrift "${c.font}", Pixoo nimmt PICO_8`);
        const col = renderColor(c.color, lookup);
        if (col.state === 'pending') { out.pending = true; continue; }
        if (col.state === 'error') issue(owner, 'error', 'Farbe: ' + col.message);
        drawText(frame, text, pos, col.rgb, getFont(c.font), String(c.align || '').toLowerCase(), owner);
      } else if (type === 'rectangle') {
        const col = renderColor(c.color, lookup);
        if (col.state === 'error') { issue(owner, 'error', 'Farbe: ' + col.message); continue; }
        const nums = [];
        let skip = false;
        for (const v of [...(c.position || []), ...(c.size || [])]) {
          const r = resolveValue(typeof v === 'string' ? v : pyStr(v), lookup);
          if (r.state === 'pending') { out.pending = true; skip = true; break; }
          if (r.state === 'error') { issue(owner, 'error', 'Rechteck: ' + r.message); skip = true; break; }
          const n = typeof r.value === 'number' ? Math.trunc(r.value) : (typeof r.value === 'string' && /^\s*-?\d+\s*$/.test(r.value) ? parseInt(r.value, 10) : NaN);
          if (!Number.isFinite(n)) throw new PageError(`Rechteck: "${pyStr(r.value)}" ist keine ganze Zahl`);
          nums.push(n);
        }
        if (skip) continue;
        if (col.state === 'pending') { out.pending = true; continue; }
        if (nums.length < 4) throw new PageError('Rechteck braucht "position" und "size"');
        const [x, y, w, h] = nums;
        const fr = resolveValue(c.filled === undefined ? 'True' : (typeof c.filled === 'string' ? c.filled : pyStr(c.filled)), lookup);
        if (fr.state === 'pending') { out.pending = true; continue; }
        const filled = fr.state === 'ok' ? pyBool(fr.value) : true;
        const x2 = x + w - 1, y2 = y + h - 1;
        for (let yy = Math.min(y, y2); yy <= Math.max(y, y2); yy++) {
          for (let xx = Math.min(x, x2); xx <= Math.max(x, x2); xx++) {
            if (filled || yy === y || yy === y2 || xx === x || xx === x2) frame.set(xx, yy, col.rgb, owner);
          }
        }
      } else if (type === 'image') {
        if (!Array.isArray(c.position)) throw new PageError('Bild ohne "position"');
        const [x, y] = c.position.map(Number);
        const w = Number(c.width) || 8, h = Number(c.height) || 8;
        const src = c.image_path ?? c.image_url ?? c.image_data;
        if (src === undefined) continue;
        if (c.image_path && isTemplate(c.image_path)) issue(owner, 'warn', 'Bildpfad mit Vorlage: Fehlt die Datei, fällt die ganze Seite aus');
        // Platzhalter: Bild wird in der Vorschau nicht geladen
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
          const edge = yy === 0 || xx === 0 || yy === h - 1 || xx === w - 1;
          frame.set(x + xx, y + yy, edge ? [200, 0, 200] : ((xx + yy) % 2 ? [60, 0, 60] : [30, 0, 30]), owner);
        }
      } else if (type === 'templatable') {
        const r = resolveValue(typeof c.template === 'string' ? c.template : pyStr(c.template ?? []), lookup);
        if (r.state === 'pending') { out.pending = true; continue; }
        if (r.state === 'error') { issue(owner, 'error', 'Vorlage: ' + r.message); continue; }
        let items = r.value;
        if (typeof items === 'string') items = [...items];
        else if (!Array.isArray(items)) items = items === null ? [] : [items];
        list.splice(i + 1, 0, ...items.map(it => ({ c: it, owner })));
      }
      // andere Typen ignoriert die Integration stillschweigend
    }
  } catch (e) {
    if (e instanceof PageError) out.pageError = e.message; else throw e;
  }
  return out;
}

// ============================================================================
// Editor-Modell
// ============================================================================

export const uid = () => Math.random().toString(36).slice(2, 10);

export const OPS = [
  ['eq', '='], ['ne', '≠'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'], ['in', 'ist eins von'],
];

const q = (s) => "'" + String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const num = (v) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? String(n) : '0'; };

/** Bedingung -> Jinja-Ausdruck (ohne {{ }}), oder null wenn keine. */
export function condExpr(c) {
  if (!c || !c.mode || c.mode === 'none') return null;
  if (c.mode === 'template') return c.expr && c.expr.trim() ? '(' + c.expr.trim().replace(/^\{\{\s*|\s*\}\}$/g, '') + ')' : null;
  if (!c.entity) return null;
  const e = q(c.entity);
  const src = c.attr ? `state_attr(${e}, ${q(c.attr)})` : `states(${e})`;
  const op = c.op || 'eq';
  if (op === 'eq') return c.attr ? `(${src} | string) == ${q(c.value)}` : `is_state(${e}, ${q(c.value)})`;
  if (op === 'ne') return c.attr ? `(${src} | string) != ${q(c.value)}` : `not is_state(${e}, ${q(c.value)})`;
  if (op === 'in') {
    const vals = String(c.value ?? '').split(',').map(s => s.trim()).filter(Boolean);
    return `(${src} | string) in [${vals.map(q).join(', ')}]`;
  }
  const sym = { gt: '>', lt: '<', ge: '>=', le: '<=' }[op];
  return `(${src} | float(0)) ${sym} ${num(c.value)}`;
}

export function condLabel(c) {
  if (!c || !c.mode || c.mode === 'none') return '';
  if (c.mode === 'template') return c.expr || '';
  const op = (OPS.find(o => o[0] === c.op) || OPS[0])[1];
  return `${c.entity}${c.attr ? '.' + c.attr : ''} ${op} ${c.value ?? ''}`;
}

/** Farbe -> Wert für "color" (Liste, CSS-Name oder Vorlage). */
export function colorValue(color, settings) {
  const base = baseColorValue(color, settings);
  const rules = (color && color.rules || []).filter(r => condExpr(r.cond));
  if (!rules.length) return base;
  const baseText = Array.isArray(base) ? `[${base.join(', ')}]` : base;
  let t = '';
  rules.forEach((r, i) => { t += `{% ${i ? 'elif' : 'if'} ${condExpr(r.cond)} %}[${(r.rgb || [255, 255, 255]).map(v => Math.round(v)).join(', ')}]`; });
  return t + `{% else %}${baseText}{% endif %}`;
}
function baseColorValue(color, settings) {
  const m = color && color.mode || 'rgb';
  if (m === 'theme') return themeTemplate(settings.themeEntity || DEFAULT_THEME_ENTITY);
  if (m === 'css') return color.name || 'white';
  if (m === 'template') return color.tpl || 'white';
  return (color && color.rgb || [255, 255, 255]).map(v => Math.round(v));
}

const rawText = (s) => /\{\{|\{%|\{#/.test(s) ? `{% raw %}${s}{% endraw %}` : s;

export const TIME_PRESETS = [
  ['hm', 'Uhrzeit 12:34', "{{ now().strftime('%H:%M') }}"],
  ['hms', 'Uhrzeit 12:34:56', "{{ now().strftime('%H:%M:%S') }}"],
  ['date', 'Datum 29.11.2026', "{{ now().strftime('%d.%m.%Y') }}"],
  ['date_short', 'Datum 29.11.', "{{ now().strftime('%d.%m.') }}"],
  ['wd_date', 'Wochentag + Datum (So 29.11.2026)', "{% set days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] %}{{ days[now().weekday()] }} {{ now().strftime('%d.%m.%Y') }}"],
  ['wd', 'Wochentag (So)', "{% set days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] %}{{ days[now().weekday()] }}"],
];

/** Text-Quelle -> content-Vorlage. */
export function textContent(src) {
  const s = src || { mode: 'static', text: '' };
  if (s.mode === 'template') return s.tpl || '';
  if (s.mode === 'time') {
    if (s.preset === 'custom') return `{{ now().strftime(${q(s.fmt || '%H:%M')}) }}`;
    return (TIME_PRESETS.find(p => p[0] === s.preset) || TIME_PRESETS[0])[2];
  }
  if (s.mode === 'entity') {
    if (!s.entity) return '';
    const src2 = s.attr ? `state_attr(${q(s.entity)}, ${q(s.attr)})` : `states(${q(s.entity)})`;
    const width = Math.max(0, parseInt(s.width, 10) || 0);
    const fb = String(s.fallback ?? '--').padStart(width, ' ');
    let val;
    if (s.format === 'number') {
      const d = Math.max(0, Math.min(6, parseInt(s.decimals, 10) || 0));
      val = `('%${width || ''}.${d}f' | format(v | float)) if is_number(v) else ${q(fb)}`;
    } else if (s.format === 'int') {
      val = `('%${width || ''}d' | format(v | float | round(0) | int)) if is_number(v) else ${q(fb)}`;
    } else {
      val = `v if v not in ['unavailable', 'unknown', None, 'None', ''] else ${q(fb)}`;
    }
    return `{% set v = ${src2} %}${rawText(s.prefix || '')}{{ ${val} }}${rawText(s.suffix || '')}`;
  }
  return rawText(s.text || '');
}

/** Icon -> Rechtecke (zusammenhängende Pixel einer Zeile werden zu einem Rechteck). */
export function iconComponents(icon, x, y, elementColor) {
  const out = [];
  if (!icon) return out;
  icon.rows.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c];
      if (ch === '.' || ch === ' ') { c++; continue; }
      let e = c; while (e < row.length && row[e] === ch) e++;
      const color = ch === '#' ? elementColor : (icon.palette && icon.palette[ch]) || [255, 255, 255];
      out.push({ type: 'rectangle', position: [x + c, y + r], size: [e - c, 1], color });
      c = e;
    }
  });
  return out;
}

/** Jinja-Literal für eine Komponentenliste (JSON ist gültiges Jinja, solange kein null vorkommt). */
const jinjaList = (list) => JSON.stringify(list, (k, v) => (v === null ? undefined : v));

/** Jinja-Literal (Liste, Zahl oder String). */
const jlitFix = (v) => (Array.isArray(v) ? '[' + v.map(jlitFix).join(', ') + ']' : typeof v === 'number' ? String(v) : JSON.stringify(String(v)));

/**
 * Icon als lesbare Vorlage: Pixelraster wie in pages.yaml ('#' = Elementfarbe, Buchstaben = feste
 * Farben, '.' = leer). Jedes Pixel wird ein 1×1-Rechteck. Regeln wählen ein anderes Raster.
 */
function iconTemplate(el, ctx, x, y, vis) {
  const icons = ctx.icons || {};
  const col = colorValue(el.color, ctx.settings);
  const used = [icons[el.iconId], ...(el.rules || []).map(r => icons[r.iconId])].filter(Boolean);
  const pal = { '#': null };
  for (const ic of used) for (const [k, v] of Object.entries(ic.palette || {})) pal[k] = v;
  const rowsLit = (ic, ind) => '[\n' + (ic ? ic.rows : []).map(r => `${ind}  '${r.replace(/[^#.a-zA-Z]/g, '.')}'`).join(',\n') + `]`;
  const names = used.map(i => i.name).filter((v, i, a) => a.indexOf(v) === i).join(' / ');
  let t = `{#- Icon: ${names || '–'} (erzeugt vom Pixoo-Editor) -#}\n`;
  t += `{%- set c = ${jlitFix(col)} -%}\n`;
  t += `{%- set pal = {${Object.entries(pal).map(([k, v]) => `'${k}': ${v ? jlitFix(v) : 'c'}`).join(', ')}} -%}\n`;
  const rules = (el.rules || []).filter(r => condExpr(r.cond) && icons[r.iconId]);
  if (rules.length) {
    rules.forEach((r, i) => { t += `{%- ${i ? 'elif' : 'if'} ${condExpr(r.cond)} -%}\n  {%- set icon = ${rowsLit(icons[r.iconId], '  ')} -%}\n`; });
    t += `{%- else -%}\n  {%- set icon = ${rowsLit(icons[el.iconId], '  ')} -%}\n{%- endif -%}\n`;
  } else {
    t += `{%- set icon = ${rowsLit(icons[el.iconId], '')} -%}\n`;
  }
  if (vis) t += `{%- if not ${vis} -%}{%- set icon = [] -%}{%- endif -%}\n`;
  t += `{%- set ns = namespace(out=[]) -%}
{%- for row in icon -%}
  {%- set y = ${y} + loop.index0 -%}
  {%- for ch in row -%}
    {%- if ch in pal -%}
      {%- set ns.out = ns.out + [{'type': 'rectangle', 'position': [${x} + loop.index0, y], 'size': [1, 1], 'color': pal[ch]}] -%}
    {%- endif -%}
  {%- endfor -%}
{%- endfor -%}
{{ ns.out }}`;
  return t;
}

/** Ein Element -> Komponenten der Integration. */
export function emitElement(el, ctx) {
  const vis = condExpr(el.cond);
  const x = Math.round(Number(el.x) || 0), y = Math.round(Number(el.y) || 0);
  let comps;
  switch (el.type) {
    case 'text': {
      let content = textContent(el.source);
      if (vis) content = `{% if ${vis} %}${content}{% endif %}`;
      const c = { type: 'text', content, font: el.font || 'pico_8', position: [x, y], color: colorValue(el.color, ctx.settings) };
      if (el.align && el.align !== 'left') c.align = el.align;
      return [c];
    }
    case 'rect': {
      const c = { type: 'rectangle', position: [x, y], size: [Math.max(1, el.w | 0), Math.max(1, el.h | 0)], color: colorValue(el.color, ctx.settings) };
      if (el.filled === false) c.filled = false;
      comps = [c];
      break;
    }
    case 'icon':
      return [{ type: 'templatable', template: iconTemplate(el, ctx, x, y, vis) }];
    case 'image': {
      const c = { type: 'image', position: [x, y] };
      if (el.srcMode === 'url') c.image_url = el.src || ''; else c.image_path = el.src || '';
      if (el.w) c.width = el.w | 0;
      if (el.h) c.height = el.h | 0;
      if (el.resample) c.resample_mode = el.resample;
      comps = [c];
      break;
    }
    case 'code': {
      let t = el.tpl || '{{ [] }}';
      if (vis) t = `{% if ${vis} %}${t}{% endif %}`;
      return [{ type: 'templatable', template: t }];
    }
    case 'raw':
      comps = [JSON.parse(JSON.stringify(el.component))];
      break;
    default:
      return [];
  }
  if (vis && comps.length) return [{ type: 'templatable', template: `{% if ${vis} %}{{ ${jinjaList(comps)} }}{% endif %}` }];
  return comps;
}

export function emitPage(page, ctx) {
  if (page.kind === 'raw') return { page: JSON.parse(JSON.stringify(page.data)), owners: [] };
  const comps = [];
  const owners = [];
  for (const el of page.elements) {
    if (el.off) continue;
    for (const c of emitElement(el, ctx)) { comps.push(c); owners.push(el.id); }
  }
  const p = { page_type: 'components', components: comps };
  if (page.duration !== undefined && page.duration !== '' && page.duration !== null) {
    const d = String(page.duration).trim();
    if (isTemplate(d)) p.duration = d;
    else if (Number.isFinite(Number(d.replace(',', '.')))) p.duration = Math.round(Number(d.replace(',', '.')));
  }
  const en = condExpr(page.enabled);
  if (en) p.enabled = `{{ ${en} }}`;
  return { page: p, owners };
}

export function emitProject(project) {
  const ctx = projectCtx(project);
  return project.pages.map(p => emitPage(p, ctx).page);
}

export function projectCtx(project) {
  return { settings: project.settings || {}, icons: Object.fromEntries((project.icons || []).map(i => [i.id, i])) };
}

// ============================================================================
// Import: pages_data -> Editor-Modell
// ============================================================================

function importColor(v, settings) {
  if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(n => typeof n === 'number')) return { mode: 'rgb', rgb: v.slice(0, 3) };
  if (typeof v === 'string') {
    const theme = themeTemplate(settings.themeEntity || DEFAULT_THEME_ENTITY);
    if (v.trim() === theme) return { mode: 'theme' };
    if (CSS_COLORS[v.trim()]) return { mode: 'css', name: v.trim() };
    const lit = pyLiteral(v);
    if (Array.isArray(lit) && lit.length >= 3) return { mode: 'rgb', rgb: lit.slice(0, 3).map(Number) };
    return { mode: 'template', tpl: v };
  }
  return { mode: 'rgb', rgb: [255, 255, 255] };
}

/** Sprechender Name für importierte Vorlagen: Kommentar am Anfang, sonst Text vor dem Wert, sonst erste Entität. */
function nameFromTemplate(t, fallback) {
  const s = String(t);
  const c = s.match(/^\s*\{#-?\s*([^\n#]+)/);
  if (c) return c[1].replace(/[-\s]*#\}.*$/, '').trim().slice(0, 40);
  const literal = s.replace(/\{%.*?%\}|\{\{.*?\}\}|\{#.*?#\}/gs, ' ').replace(/\s+/g, ' ').trim();
  const ent = s.match(/states\(\s*['"]([a-z_]+\.[a-z0-9_]+)['"]/);
  if (literal && ent) return `${literal} (${ent[1].split('.')[1]})`.slice(0, 40);
  if (ent) return (ent[1].startsWith('weather.') ? 'Wetter ' : '') + ent[1].split('.')[1].slice(0, 40);
  if (/now\(\)/.test(s)) return 'Datum/Zeit';
  return literal.slice(0, 40) || fallback;
}

export function importComponent(c, settings) {
  const isNum = (a) => Array.isArray(a) && a.length >= 2 && a.every(v => typeof v === 'number');
  if (c && c.type === 'text' && isNum(c.position)) {
    const content = String(c.content ?? '');
    const preset = TIME_PRESETS.find(p => p[2] === content);
    const source = preset ? { mode: 'time', preset: preset[0] } : (isTemplate(content) ? { mode: 'template', tpl: content } : { mode: 'static', text: content });
    return { id: uid(), type: 'text', name: preset ? preset[1].split(' ')[0] : (isTemplate(content) ? nameFromTemplate(content, 'Text') : content.slice(0, 20) || 'Text'), x: c.position[0], y: c.position[1], font: c.font || 'pico_8', align: c.align || 'left', color: importColor(c.color, settings), source };
  }
  if (c && c.type === 'rectangle' && isNum(c.position) && isNum(c.size) && (c.filled === undefined || typeof c.filled === 'boolean')) {
    return { id: uid(), type: 'rect', name: 'Rechteck', x: c.position[0], y: c.position[1], w: c.size[0], h: c.size[1], filled: c.filled !== false, color: importColor(c.color, settings) };
  }
  if (c && c.type === 'image' && isNum(c.position)) {
    return { id: uid(), type: 'image', name: 'Bild', x: c.position[0], y: c.position[1], srcMode: c.image_url ? 'url' : 'path', src: c.image_url || c.image_path || '', w: c.width || 0, h: c.height || 0, resample: c.resample_mode || '' };
  }
  if (c && c.type === 'templatable' && typeof c.template === 'string') {
    return { id: uid(), type: 'code', name: nameFromTemplate(c.template, 'Vorlage'), x: 0, y: 0, tpl: c.template };
  }
  return { id: uid(), type: 'raw', name: 'Baustein ' + (c && c.type || '?'), x: 0, y: 0, component: c };
}

export function importPages(pagesData, settings) {
  return (pagesData || []).map((p, i) => {
    if (p && ['components', 'custom'].includes(String(p.page_type).toLowerCase()) && Array.isArray(p.components) && !p.variables) {
      const page = { id: uid(), name: 'Seite ' + (i + 1), elements: p.components.map(c => importComponent(c, settings)) };
      if (p.duration !== undefined) page.duration = p.duration;
      if (p.enabled !== undefined) page.enabled = { mode: 'template', expr: String(p.enabled) };
      return page;
    }
    return { id: uid(), kind: 'raw', name: `Seite ${i + 1} (${p && p.page_type})`, data: p };
  });
}

// ============================================================================
// YAML
// ============================================================================

const YAML_PLAIN = /^[A-Za-z_][A-Za-z0-9_ .\/-]*$/;
const YAML_RESERVED = /^(true|false|yes|no|on|off|null|y|n|~)$/i;

function yamlString(s, indent) {
  if (s.includes('\n')) {
    const lines = s.split('\n');
    const ind = ' '.repeat(indent);
    // Indikator ist relativ zum übergeordneten Schlüssel; der Inhalt steht immer 2 Spalten tiefer
    const indicator = /^\s/.test(lines[0]) ? '2' : '';
    const chomp = s.endsWith('\n') ? '' : '-';
    const body = (s.endsWith('\n') ? lines.slice(0, -1) : lines).map(l => (l ? ind + l : '')).join('\n');
    return `|${indicator}${chomp}\n${body}`;
  }
  if (s !== '' && YAML_PLAIN.test(s) && !YAML_RESERVED.test(s) && !s.endsWith(' ')) return s;
  return JSON.stringify(s);
}

function yamlScalar(v, indent) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  return yamlString(String(v), indent);
}

const isScalar = (v) => v === null || typeof v !== 'object';

export function toYaml(v, indent = 0) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(v)) {
    if (!v.length) return pad + '[]';
    return v.map(item => {
      if (isScalar(item)) return pad + '- ' + yamlScalar(item, indent + 2);
      if (Array.isArray(item)) return pad + '- ' + flowOrBlock(item, indent + 2);
      const body = toYaml(item, indent + 2);
      return pad + '- ' + body.slice(indent + 2);
    }).join('\n');
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return pad + '{}';
    return keys.map(k => {
      const val = v[k];
      if (isScalar(val)) return `${pad}${k}: ${yamlScalar(val, indent + 2)}`;
      if (Array.isArray(val) && val.every(isScalar) && val.length <= 8) return `${pad}${k}: [${val.map(x => yamlScalar(x, 0)).join(', ')}]`;
      if (Array.isArray(val) && !val.length) return `${pad}${k}: []`;
      return `${pad}${k}:\n${toYaml(val, indent + 2)}`;
    }).join('\n');
  }
  return pad + yamlScalar(v, indent);
}
function flowOrBlock(arr, indent) {
  if (arr.every(isScalar)) return '[' + arr.map(x => yamlScalar(x, 0)).join(', ') + ']';
  return '\n' + toYaml(arr, indent);
}

// ============================================================================
// Startprojekt und Standard-Icons (aus pixoo64/pages.yaml)
// ============================================================================

export const DEFAULT_ICONS = [
  { id: 'phone', name: 'Handy', rows: ['.####.', '######', '#....#', '#....#', '#....#', '#....#', '#....#', '######', '##..##', '.####.'], palette: {} },
  { id: 'window_closed', name: 'Fenster zu', rows: ['#######', '#..#..#', '#..#..#', '#..#..#', '#..#..#', '#######', '#..#..#', '#..#..#', '#..#..#', '#######'], palette: {} },
  { id: 'window_open', name: 'Fenster offen', rows: ['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#######'], palette: {} },
  { id: 'dishes', name: 'Geschirrspüler', rows: ['..#########..', '..#.......#..', '..#.......#..', '...#.....#...', '....#####....', '.............', '.#.........#.', '..#########..', '#...........#', '.###########.'], palette: {} },
];

export function newProject() {
  return { version: 1, settings: { themeEntity: DEFAULT_THEME_ENTITY }, icons: JSON.parse(JSON.stringify(DEFAULT_ICONS)), pages: [{ id: uid(), name: 'Seite 1', elements: [] }] };
}

export function newElement(type, project) {
  const base = { id: uid(), x: 2, y: 2, cond: { mode: 'none' } };
  const theme = { mode: 'theme', rules: [] };
  switch (type) {
    case 'text': return { ...base, type, name: 'Text', font: 'pico_8', align: 'left', color: theme, source: { mode: 'static', text: 'Hallo' } };
    case 'sensor': return { ...base, type: 'text', name: 'Sensor', font: 'pico_8', align: 'left', color: theme, source: { mode: 'entity', entity: '', attr: '', format: 'number', decimals: 1, width: 4, prefix: '', suffix: '°', fallback: '--' } };
    case 'time': return { ...base, type: 'text', name: 'Uhrzeit', font: 'clock', align: 'left', color: theme, source: { mode: 'time', preset: 'hm' } };
    case 'rect': return { ...base, type, name: 'Rechteck', w: 10, h: 6, filled: true, color: { mode: 'rgb', rgb: [0, 120, 255], rules: [] } };
    case 'icon': return { ...base, type, name: 'Icon', iconId: (project.icons[0] || {}).id || '', color: theme, rules: [] };
    case 'image': return { ...base, type, name: 'Bild', srcMode: 'path', src: '/config/www/', w: 16, h: 16, resample: 'nearest' };
    case 'code': return { ...base, type, name: 'Vorlage', x: 0, y: 0, tpl: "{{ [{'type': 'text', 'content': 'Hi', 'position': [2, 2], 'color': [255, 0, 0]}] }}" };
    default: throw new Error('Unbekannter Typ ' + type);
  }
}

/** Projekt aus dem Speicher reparieren (fehlende Felder nach Updates des Editors). */
export function normalizeProject(p) {
  if (!p || !Array.isArray(p.pages)) return newProject();
  p.settings = p.settings || { themeEntity: DEFAULT_THEME_ENTITY };
  p.icons = Array.isArray(p.icons) ? p.icons : JSON.parse(JSON.stringify(DEFAULT_ICONS));
  if (!p.pages.length) p.pages.push({ id: uid(), name: 'Seite 1', elements: [] });
  for (const pg of p.pages) if (pg.kind !== 'raw') pg.elements = pg.elements || [];
  return p;
}
