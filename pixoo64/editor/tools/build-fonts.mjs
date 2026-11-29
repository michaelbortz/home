// Erzeugt www/pixoo-editor/fonts.js aus den Schriften der Integration divoom_pixoo
// (https://github.com/gickowtf/pixoo-homeassistant), damit die Vorschau im Editor
// pixelgenau so zeichnet wie der Pixoo.
//
// Aufruf: node build-fonts.mjs <Pfad zu custom_components/divoom_pixoo>
//
// Nachgebaut aus pixoo64/_font.py (Bitmatrix-Schriften) und pixoo64/_bdf.py (BDF-Parser,
// Version 1.24.0). Ein BDF-Font mit demselben Namen wie eine Bitmatrix-Schrift gewinnt
// (so macht es FontManager.get_font): "pico_8" ist also PICO_8.bdf.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) { console.error('Pfad zur Integration fehlt'); process.exit(1); }
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'www', 'pixoo-editor', 'fonts.js');

// ---------- Bitmatrix-Schriften aus _font.py (nur Daten lesen, nichts ausführen) ----------
const fontPy = fs.readFileSync(path.join(src, 'pixoo64', '_font.py'), 'utf8');
const MATRIX = ['FONT_PICO_8', 'FONT_GICKO', 'FIVE_PIX', 'ELEVEN_PIX', 'CLOCK', 'PIX24'];

function extractDict(name) {
  const start = fontPy.search(new RegExp('^' + name + '\\s*=\\s*\\{', 'm'));
  if (start < 0) throw new Error('Schrift ' + name + ' nicht gefunden');
  let i = fontPy.indexOf('{', start), depth = 0, inStr = null;
  const from = i;
  for (; i < fontPy.length; i++) {
    const c = fontPy[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === '#') { i = fontPy.indexOf('\n', i); continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) break; }
  }
  const body = fontPy.slice(from, i + 1);
  const glyphs = {};
  const re = /(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")\s*:\s*\[([^\]]*)\]/g;
  let m;
  while ((m = re.exec(body))) {
    let key = m[1] !== undefined ? m[1] : m[2];
    key = key.replace(/\\(.)/g, '$1');
    const nums = m[3].split(',').map(s => s.trim()).filter(Boolean).map(Number);
    glyphs[key] = nums;
  }
  return glyphs;
}

// ---------- BDF-Parser, Port von load_bdf_font() ----------
function loadBdf(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const properties = {}; const glyphs = {};
  let bbox = [0, 0, 0, 0], globalDwidth = 0, inProps = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('FONTBOUNDINGBOX')) {
      const p = line.split(/\s+/).slice(1).map(Number); if (p.length >= 4 && p.every(Number.isFinite)) bbox = p.slice(0, 4);
    } else if (line.startsWith('DWIDTH') && !inProps) {
      const v = parseInt(line.split(/\s+/)[1], 10); if (Number.isFinite(v)) globalDwidth = v;
    } else if (line.startsWith('STARTPROPERTIES')) inProps = true;
    else if (line.startsWith('ENDPROPERTIES')) inProps = false;
    else if (inProps) {
      const m = line.match(/^(\S+)\s+(.*)$/);
      if (m) { const val = m[2].replace(/^"+|"+$/g, ''); properties[m[1]] = /^-?\d+$/.test(val) ? parseInt(val, 10) : val; }
    } else if (line.startsWith('STARTCHAR')) {
      const charName = line.length > 9 ? line.slice(9).trim() : '';
      let encoding = null, dwidth = globalDwidth || (bbox[0] > 0 ? bbox[0] : 4), bbx = [0, 0, 0, 0];
      const bitmap = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('ENDCHAR')) {
        const sub = lines[i].trim();
        if (sub.startsWith('ENCODING')) {
          const p = sub.split(/\s+/).slice(1).map(Number);
          if (p[0] >= 0) encoding = p[0]; else if (p.length > 1 && p[1] >= 0) encoding = p[1];
        } else if (sub.startsWith('DWIDTH')) { const v = parseInt(sub.split(/\s+/)[1], 10); if (Number.isFinite(v)) dwidth = v; }
        else if (sub.startsWith('BBX')) { const p = sub.split(/\s+/).slice(1).map(Number); if (p.length >= 4) bbx = p.slice(0, 4); }
        else if (sub === 'BITMAP') {
          i++;
          while (i < lines.length && !lines[i].trim().startsWith('ENDCHAR')) {
            const hex = lines[i].trim();
            if (hex) bitmap.push(BigInt('0x' + hex).toString(2).padStart(hex.length * 4, '0').slice(0, bbx[0]));
            i++;
          }
          break;
        }
        i++;
      }
      let key = null;
      if (encoding !== null && encoding >= 0) key = String.fromCodePoint(encoding);
      if (key === null && charName) {
        if (/^[Uu]\+/.test(charName)) key = String.fromCodePoint(parseInt(charName.slice(2), 16));
        else if (charName.startsWith('uni') && charName.length === 7) key = String.fromCodePoint(parseInt(charName.slice(3), 16));
        else if ([...charName].length === 1) key = charName;
      }
      if (key !== null) glyphs[key] = { width: dwidth, bbx, bitmap };
    }
  }
  // Metriken wie BdfFont.__init__
  const ascent = parseInt(properties.FONT_ASCENT ?? (bbox[1] || 7), 10);
  const descent = parseInt(properties.FONT_DESCENT ?? (bbox[3] < 0 ? Math.abs(bbox[3]) : 2), 10);
  const capHeight = parseInt(properties.CAP_HEIGHT ?? 0, 10);
  let baseline;
  if (capHeight > 0) baseline = capHeight - 1;
  else if (glyphs.A && glyphs.A.bbx[1] > 0) baseline = glyphs.A.bbx[1] + glyphs.A.bbx[3] - 1;
  else if (glyphs['0'] && glyphs['0'].bbx[1] > 0) baseline = glyphs['0'].bbx[1] + glyphs['0'].bbx[3] - 1;
  else baseline = Math.max(0, ascent - 1);
  let lineHeight = ascent + descent;
  if (lineHeight <= 0) lineHeight = bbox[1] > 0 ? bbox[1] : 8;
  // Kompakt: [advance, w, h, xoff, yoff, ...zeilen]
  const g = {};
  for (const [k, v] of Object.entries(glyphs)) g[k] = [v.width, ...v.bbx, ...v.bitmap];
  return { kind: 'bdf', baseline, lineHeight, glyphs: g };
}

const fonts = {};
for (const name of MATRIX) {
  const key = name.toLowerCase().replace('font_', '');
  fonts[key] = { kind: 'matrix', display: name.replace('FONT_', ''), glyphs: extractDict(name) };
}
const fontDir = path.join(src, 'fonts');
for (const f of fs.readdirSync(fontDir)) {
  if (!f.toLowerCase().endsWith('.bdf')) continue;
  const name = path.basename(f, path.extname(f));
  fonts[name.toLowerCase()] = { ...loadBdf(path.join(fontDir, f)), display: name };
}

// CSS4-Farbnamen, die render_color() als Namen akzeptiert (pixoo64/_colors.py)
const colorsPy = fs.readFileSync(path.join(src, 'pixoo64', '_colors.py'), 'utf8');
const colors = {};
const cBlock = colorsPy.slice(colorsPy.indexOf('CSS4_COLORS'));
for (const m of cBlock.slice(0, cBlock.indexOf('}')).matchAll(/['"]([a-z]+)['"]\s*:\s*['"](#[0-9A-Fa-f]{6})['"]/g)) colors[m[1]] = m[2];

const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const header = `// Automatisch erzeugt von tools/build-fonts.mjs aus divoom_pixoo ${manifest.version}. Nicht von Hand ändern.
// Schriften: PICO-8 (CC0), PixelifySans/PressStart2P/Tiny5 (SIL OFL), Bitmatrix-Schriften aus der Integration (MIT).
`;
fs.writeFileSync(out, header + 'export const FONT_SOURCE_VERSION = ' + JSON.stringify(manifest.version) + ';\nexport const CSS_COLORS = ' + JSON.stringify(colors) + ';\nexport const FONTS = ' + JSON.stringify(fonts) + ';\n');
console.log('Farbnamen:', Object.keys(colors).length);
for (const [k, v] of Object.entries(fonts)) console.log(k.padEnd(14), v.kind.padEnd(7), Object.keys(v.glyphs).length, 'Zeichen', v.kind === 'bdf' ? `baseline ${v.baseline} line ${v.lineHeight}` : '');
console.log('->', out, Math.round(fs.statSync(out).size / 1024), 'KB');
