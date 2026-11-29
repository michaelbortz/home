// Pixoo-Editor – Home-Assistant-Panel zum grafischen Gestalten der Divoom-Pixoo-64-Seiten.
// Erzeugt pages_data für die Integration divoom_pixoo (gickowtf). Siehe pixoo64/editor/README.md.

import * as core from './core.js?v=1';
import { CSS_COLORS } from './fonts.js?v=1';

const VERSION = '0.2.3';
const STORE_KEY = 'pixoo_editor';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (rgb) => '#' + (rgb || [255, 255, 255]).slice(0, 3).map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0')).join('');
const unhex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const clone = (o) => JSON.parse(JSON.stringify(o));

const TYPE_INFO = {
  text: ['mdi:format-text', 'Text'],
  rect: ['mdi:rectangle-outline', 'Rechteck'],
  icon: ['mdi:grid', 'Pixel-Icon'],
  image: ['mdi:image-outline', 'Bild'],
  code: ['mdi:code-braces', 'Vorlage'],
  raw: ['mdi:puzzle-outline', 'Baustein'],
};

// ---------------------------------------------------------------------------
// Vorlagen live über HA auswerten (render_template-Abos mit Zwischenspeicher)
// ---------------------------------------------------------------------------
class TemplateService {
  constructor(getHass, onUpdate) { this.getHass = getHass; this.onUpdate = onUpdate; this.map = new Map(); this.gen = 0; this.timer = setInterval(() => this.sweep(), 10000); }
  /** Neuer Vorschau-Durchlauf: Abos, die mehrere Durchläufe lang nicht gebraucht wurden, laufen später aus. */
  tick() { this.gen++; }
  lookup = (tpl) => {
    let e = this.map.get(tpl);
    if (!e) { e = { state: 'pending' }; this.map.set(tpl, e); this.subscribe(tpl, e); }
    e.used = Date.now(); e.gen = this.gen;
    if (e.state === 'ok') return { state: 'ok', value: e.value };
    if (e.state === 'error') return { state: 'error', message: e.message };
    return { state: 'pending' };
  };
  subscribe(tpl, e) {
    const hass = this.getHass();
    if (!hass) return;
    e.unsub = hass.connection.subscribeMessage((msg) => {
      if (msg.error) { if (msg.level === 'ERROR' || e.state === 'pending') { e.state = 'error'; e.message = msg.error; } }
      else { e.state = 'ok'; e.value = msg.result; }
      this.onUpdate();
    }, { type: 'render_template', template: tpl, report_errors: true });
    e.unsub.catch((err) => { e.state = 'error'; e.message = err && (err.message || err.code) || String(err); this.onUpdate(); });
  }
  sweep(all = false) {
    const limit = Date.now() - 30000;
    for (const [tpl, e] of this.map) {
      if (all || ((e.used || 0) < limit && (e.gen || 0) < this.gen - 3)) { if (e.unsub) e.unsub.then(u => u && u()).catch(() => {}); this.map.delete(tpl); }
    }
  }
  destroy() { clearInterval(this.timer); this.sweep(true); }
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
class PixooEditorPanel extends HTMLElement {
  set hass(h) { this._hass = h; if (!this._started) this.start(); }
  get hass() { return this._hass; }
  set narrow(n) { this._narrow = n; }
  set panel(p) { this._panel = p; }

  constructor() {
    super();
    // HA legt das Element evtl. an, bevor der Lader diese Klasse definiert hat. Dann liegen hass & Co.
    // als eigene Eigenschaften am Element und verdecken die Setter – hier übernehmen.
    for (const k of ['hass', 'narrow', 'panel', 'route']) {
      if (Object.prototype.hasOwnProperty.call(this, k)) { const v = this[k]; delete this[k]; this[k] = v; }
    }
  }
  connectedCallback() { if (this._hass && !this._started) this.start(); }
  disconnectedCallback() {
    if (this.dirty && this.project) { clearTimeout(this._saveT); this.save(); }
    if (this.tpl) this.tpl.destroy();
    window.removeEventListener('mousemove', this._mm); window.removeEventListener('mouseup', this._mu);
    this._started = false;
  }

  async start() {
    this._started = true;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.zoom = 9;
    this.sel = null;
    this.undo = []; this.redo = [];
    this.lastFrame = null;
    this.tpl = new TemplateService(() => this._hass, () => this.schedulePreview());
    const root = this.shadowRoot || this;
    root.innerHTML = `<style>${STYLE}</style><div class="loading">Pixoo-Editor lädt …</div>`;
    let project = null;
    try {
      const r = await this._hass.callWS({ type: 'frontend/get_user_data', key: STORE_KEY });
      project = r && r.value;
    } catch (e) { console.warn('Pixoo-Editor: gespeichertes Projekt nicht lesbar', e); }
    this.project = core.normalizeProject(project);
    this.firstRun = !project;
    this.pageIdx = 0;
    this.snapshot = JSON.stringify(this.project);
    this.buildLayout();
    this.renderAll();
  }

  get root() { return this.shadowRoot || this; }
  $(sel) { return this.root.querySelector(sel); }
  get page() { return this.project.pages[this.pageIdx] || this.project.pages[0]; }
  get el() { const p = this.page; return p && p.elements ? p.elements.find(e => e.id === this.sel) : null; }
  get icons() { return Object.fromEntries(this.project.icons.map(i => [i.id, i])); }

  // ---------- Grundgerüst ----------
  buildLayout() {
    this.root.innerHTML = `<style>${STYLE}</style>
      <div class="app">
        <header>
          <button class="icon-btn menu" data-act="menu" title="Menü"><ha-icon icon="mdi:menu"></ha-icon></button>
          <div class="title">Pixoo-Editor <span class="ver">${VERSION}</span></div>
          <div class="tabs" id="tabs"></div>
          <div class="spacer"></div>
          <span class="status" id="status"></span>
          <button class="icon-btn" data-act="undo" title="Rückgängig (Strg+Z)"><ha-icon icon="mdi:undo"></ha-icon></button>
          <button class="icon-btn" data-act="redo" title="Wiederholen (Strg+Y)"><ha-icon icon="mdi:redo"></ha-icon></button>
          <button class="btn" data-act="import" title="Seiten vom Pixoo in den Editor laden"><ha-icon icon="mdi:download"></ha-icon><span class="lbl"> Vom Pixoo laden</span></button>
          <button class="btn" data-act="yaml" title="YAML anzeigen"><ha-icon icon="mdi:code-tags"></ha-icon><span class="lbl"> YAML</span></button>
          <button class="btn" data-act="history" title="Frühere Stände auf dem Pixoo wiederherstellen"><ha-icon icon="mdi:history"></ha-icon></button>
          <button class="btn primary" data-act="push"><ha-icon icon="mdi:upload"></ha-icon> Auf Pixoo übertragen</button>
        </header>
        <main>
          <section class="left card">
            <div class="sec-title">Elemente <small>(unten = oben)</small></div>
            <div class="add-row">
              <button class="chip" data-act="add" data-type="text" title="Fester Text"><ha-icon icon="mdi:format-text"></ha-icon>Text</button>
              <button class="chip" data-act="add" data-type="sensor" title="Wert einer Entität"><ha-icon icon="mdi:thermometer"></ha-icon>Sensor</button>
              <button class="chip" data-act="add" data-type="time" title="Uhrzeit / Datum"><ha-icon icon="mdi:clock-outline"></ha-icon>Zeit</button>
              <button class="chip" data-act="add" data-type="icon" title="Pixel-Icon"><ha-icon icon="mdi:grid"></ha-icon>Icon</button>
              <button class="chip" data-act="add" data-type="rect" title="Rechteck / Linie"><ha-icon icon="mdi:rectangle-outline"></ha-icon>Rechteck</button>
              <button class="chip" data-act="add" data-type="image" title="Bilddatei"><ha-icon icon="mdi:image-outline"></ha-icon>Bild</button>
              <button class="chip" data-act="add" data-type="code" title="Freie Jinja-Vorlage (templatable)"><ha-icon icon="mdi:code-braces"></ha-icon>Vorlage</button>
            </div>
            <div id="elements" class="el-list"></div>
            <div class="sec-title">Pixel-Icons</div>
            <div id="icons" class="icon-lib"></div>
            <button class="btn small" data-act="icon-new"><ha-icon icon="mdi:plus"></ha-icon> Neues Icon</button>
          </section>
          <section class="center">
            <div class="canvas-wrap card">
              <canvas id="cv" tabindex="0"></canvas>
              <div class="cv-bar">
                <span id="coords">–</span>
                <span class="spacer"></span>
                <label class="inline"><input type="checkbox" id="grid" checked> Raster</label>
                <button class="icon-btn" data-act="zoom-out" title="Kleiner"><ha-icon icon="mdi:magnify-minus-outline"></ha-icon></button>
                <button class="icon-btn" data-act="zoom-in" title="Größer"><ha-icon icon="mdi:magnify-plus-outline"></ha-icon></button>
              </div>
            </div>
            <div id="issues"></div>
          </section>
          <section class="right card" id="props"></section>
        </main>
      </div>
      <div class="modal" id="modal" hidden></div>
      <datalist id="entities"></datalist>
      <datalist id="css-colors">${Object.keys(CSS_COLORS).map(c => `<option value="${c}">`).join('')}</datalist>`;

    const r = this.root;
    r.addEventListener('click', (e) => this.onClick(e));
    r.addEventListener('input', (e) => this.onInput(e, false));
    r.addEventListener('change', (e) => this.onInput(e, true));
    const cv = this.$('#cv');
    cv.addEventListener('mousedown', (e) => this.onCanvasDown(e));
    window.addEventListener('mousemove', this._mm = (e) => this.onCanvasMove(e));
    window.addEventListener('mouseup', this._mu = () => this.onCanvasUp());
    cv.addEventListener('mouseleave', () => { this.$('#coords').textContent = '–'; });
    cv.addEventListener('keydown', (e) => this.onCanvasKey(e));
    this.$('#grid').addEventListener('change', () => this.drawCanvas());
    r.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.target.matches('input,textarea')) {
        if (e.key === 'z') { e.preventDefault(); this.doUndo(); }
        if (e.key === 'y') { e.preventDefault(); this.doRedo(); }
      }
    });
    this.fillEntities();
  }

  fillEntities() {
    const dl = this.$('#entities');
    const states = this._hass.states;
    dl.innerHTML = Object.keys(states).sort().map(id => `<option value="${esc(id)}">${esc(states[id].attributes.friendly_name || '')}</option>`).join('');
  }

  renderAll() {
    this.renderTabs();
    this.renderElements();
    this.renderIcons();
    this.renderProps();
    this.schedulePreview();
    this.updateStatus();
    if (this.firstRun) { this.firstRun = false; this.showWelcome(); }
  }

  // ---------- Seiten-Tabs ----------
  renderTabs() {
    this.$('#tabs').innerHTML = this.project.pages.map((p, i) =>
      `<button class="tab ${i === this.pageIdx ? 'active' : ''}" data-act="page" data-i="${i}" title="${esc(p.name)}">${p.kind === 'raw' ? '<ha-icon icon="mdi:lock-outline"></ha-icon>' : ''}${esc(p.name)}</button>`).join('') +
      `<button class="icon-btn" data-act="page-add" title="Neue Seite"><ha-icon icon="mdi:plus"></ha-icon></button>`;
  }

  // ---------- Elementliste ----------
  renderElements() {
    const p = this.page;
    const box = this.$('#elements');
    if (p.kind === 'raw') { box.innerHTML = '<div class="hint">Diese Seite ist kein Komponenten-Layout und wird unverändert übernommen.</div>'; return; }
    if (!p.elements.length) { box.innerHTML = '<div class="hint">Noch leer – oben ein Element hinzufügen.</div>'; return; }
    box.innerHTML = p.elements.map((el, i) => {
      const [icon] = TYPE_INFO[el.type] || TYPE_INFO.raw;
      const cond = core.condExpr(el.cond) ? '<ha-icon class="mini" icon="mdi:eye-check-outline" title="Nur unter Bedingung sichtbar"></ha-icon>' : '';
      return `<div class="el-row ${el.id === this.sel ? 'sel' : ''} ${el.off ? 'off' : ''}" data-act="sel" data-id="${el.id}">
        <ha-icon icon="${icon}"></ha-icon><span class="el-name">${esc(el.name || TYPE_INFO[el.type]?.[1])}</span>${cond}
        <span class="el-tools">
          <button class="icon-btn tiny" data-act="el-up" data-i="${i}" title="Weiter nach hinten"><ha-icon icon="mdi:arrow-up"></ha-icon></button>
          <button class="icon-btn tiny" data-act="el-down" data-i="${i}" title="Weiter nach vorne"><ha-icon icon="mdi:arrow-down"></ha-icon></button>
          <button class="icon-btn tiny" data-act="el-off" data-i="${i}" title="${el.off ? 'Einblenden' : 'Ausblenden (wird nicht exportiert)'}"><ha-icon icon="${el.off ? 'mdi:eye-off-outline' : 'mdi:eye-outline'}"></ha-icon></button>
        </span></div>`;
    }).join('');
  }

  renderIcons() {
    this.$('#icons').innerHTML = this.project.icons.map(ic =>
      `<button class="icon-tile" data-act="icon-edit" data-id="${esc(ic.id)}" title="${esc(ic.name)} bearbeiten">${iconSvg(ic, 3)}<span>${esc(ic.name)}</span></button>`).join('');
  }

  // ---------- Eigenschaften ----------
  renderProps() {
    const box = this.$('#props');
    const el = this.el;
    if (!el) { box.innerHTML = this.pageProps(); return; }
    const [icon, label] = TYPE_INFO[el.type] || TYPE_INFO.raw;
    let h = `<div class="sec-title"><ha-icon icon="${icon}"></ha-icon> ${label}
      <span class="spacer"></span>
      <button class="icon-btn" data-act="el-dup" title="Duplizieren"><ha-icon icon="mdi:content-copy"></ha-icon></button>
      <button class="icon-btn danger" data-act="el-del" title="Löschen (Entf)"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div>`;
    h += field('Name', `<input data-bind="name" value="${esc(el.name)}">`);
    if (el.type !== 'code' && el.type !== 'raw') {
      h += `<div class="row2">${field('X', `<input type="number" data-bind="x" data-type="int" value="${el.x}">`)}${field('Y', `<input type="number" data-bind="y" data-type="int" value="${el.y}">`)}</div>`;
    }
    if (el.type === 'text') h += this.textProps(el);
    if (el.type === 'rect') {
      h += `<div class="row2">${field('Breite', `<input type="number" min="1" data-bind="w" data-type="int" value="${el.w}">`)}${field('Höhe', `<input type="number" min="1" data-bind="h" data-type="int" value="${el.h}">`)}</div>`;
      h += field('', `<label class="inline"><input type="checkbox" data-bind="filled" data-type="bool" ${el.filled !== false ? 'checked' : ''}> gefüllt</label>`);
      h += this.colorEditor('color', el.color);
    }
    if (el.type === 'icon') h += this.iconProps(el);
    if (el.type === 'image') {
      h += field('Quelle', `<select data-bind="srcMode" data-rerender>${opt('path', 'Datei auf dem HA-Server', el.srcMode)}${opt('url', 'URL', el.srcMode)}</select>`);
      h += field(el.srcMode === 'url' ? 'URL' : 'Pfad', `<input data-bind="src" value="${esc(el.src)}" placeholder="${el.srcMode === 'url' ? 'https://…' : '/config/www/bild.png'}">`);
      h += `<div class="row2">${field('Breite', `<input type="number" min="0" data-bind="w" data-type="int" value="${el.w || 0}">`)}${field('Höhe', `<input type="number" min="0" data-bind="h" data-type="int" value="${el.h || 0}">`)}</div>`;
      h += field('Skalierung', `<select data-bind="resample">${opt('', 'Standard (box)', el.resample)}${opt('nearest', 'Pixel-Art (nearest)', el.resample)}${opt('bilinear', 'bilinear', el.resample)}${opt('lanczos', 'lanczos', el.resample)}</select>`);
      h += `<div class="hint warn">Die Vorschau zeigt nur einen Platzhalter. Fehlt die Datei, bricht auf dem Pixoo die ganze Seite ab.</div>`;
    }
    if (el.type === 'code') {
      h += field('Jinja-Vorlage (muss eine Liste von Bausteinen ergeben)', `<textarea class="code tall" data-bind="tpl" spellcheck="false">${esc(el.tpl)}</textarea>`);
      h += `<div class="result" data-result="code"></div>`;
    }
    if (el.type === 'raw') {
      h += field('Baustein (JSON)', `<textarea class="code tall" data-bind="component" data-type="json" spellcheck="false">${esc(JSON.stringify(el.component, null, 2))}</textarea>`);
    }
    h += this.condEditor('cond', el.cond, 'Nur anzeigen, wenn …');
    box.innerHTML = h;
    this.updateResults();
  }

  textProps(el) {
    const s = el.source || { mode: 'static' };
    let h = field('Inhalt', `<select data-bind="source.mode" data-rerender>
      ${opt('static', 'Fester Text', s.mode)}${opt('entity', 'Wert einer Entität', s.mode)}${opt('time', 'Uhrzeit / Datum', s.mode)}${opt('template', 'Jinja-Vorlage', s.mode)}</select>`);
    if (s.mode === 'static') h += field('Text', `<textarea data-bind="source.text" rows="2">${esc(s.text)}</textarea>`);
    if (s.mode === 'entity') {
      h += field('Entität', `<input list="entities" data-bind="source.entity" data-rerender-change value="${esc(s.entity)}" placeholder="sensor.…">`);
      h += field('Attribut (optional)', `<input data-bind="source.attr" value="${esc(s.attr)}" placeholder="z. B. temperature">`);
      h += field('Format', `<select data-bind="source.format" data-rerender>${opt('number', 'Zahl mit Nachkommastellen', s.format)}${opt('int', 'Ganze Zahl', s.format)}${opt('raw', 'Wie gemeldet', s.format)}</select>`);
      if (s.format !== 'raw') h += `<div class="row2">${s.format === 'number' ? field('Nachkomma', `<input type="number" min="0" max="6" data-bind="source.decimals" data-type="int" value="${s.decimals ?? 1}">`) : ''}${field('Breite (Zeichen)', `<input type="number" min="0" max="12" data-bind="source.width" data-type="int" value="${s.width ?? 0}" title="Feste Breite mit führenden Leerzeichen, damit nichts springt">`)}</div>`;
      h += `<div class="row2">${field('Davor', `<input data-bind="source.prefix" value="${esc(s.prefix)}">`)}${field('Danach', `<input data-bind="source.suffix" value="${esc(s.suffix)}">`)}</div>`;
      h += field('Wenn nicht verfügbar', `<input data-bind="source.fallback" value="${esc(s.fallback ?? '--')}">`);
      const st = s.entity && this._hass.states[s.entity];
      if (s.entity) h += `<div class="hint">${st ? `Aktuell: <b>${esc(s.attr ? JSON.stringify(st.attributes[s.attr]) : st.state)}</b> ${esc(st.attributes.unit_of_measurement || '')}` : '<span class="err">Entität nicht gefunden</span>'}</div>`;
    }
    if (s.mode === 'time') {
      h += field('Anzeige', `<select data-bind="source.preset" data-rerender>${core.TIME_PRESETS.map(p => opt(p[0], p[1], s.preset)).join('')}${opt('custom', 'Eigenes Format (strftime)', s.preset)}</select>`);
      if (s.preset === 'custom') h += field('Format', `<input data-bind="source.fmt" value="${esc(s.fmt || '%H:%M')}" placeholder="%H:%M">`);
    }
    if (s.mode === 'template') h += field('Vorlage', `<textarea class="code" rows="5" data-bind="source.tpl" spellcheck="false">${esc(s.tpl)}</textarea>`);
    h += `<div class="result" data-result="text"></div>`;
    h += `<div class="row2">${field('Schrift', `<select data-bind="font">${core.FONT_LIST.map(f => opt(f.key, f.display, String(el.font || 'pico_8').toLowerCase())).join('')}</select>`)}
      ${field('Ausrichtung', `<select data-bind="align">${opt('left', 'links (X = Anfang)', el.align)}${opt('center', 'mittig (X = Mitte)', el.align)}${opt('right', 'rechts (X = Ende)', el.align)}</select>`)}</div>`;
    h += this.colorEditor('color', el.color);
    return h;
  }

  iconProps(el) {
    const icons = this.project.icons;
    const sel = (path, val) => `<select data-bind="${path}" data-rerender>${icons.map(i => opt(i.id, i.name, val)).join('')}</select>`;
    let h = field('Icon', `<div class="row-inline">${sel('iconId', el.iconId)}<button class="icon-btn" data-act="icon-edit" data-id="${esc(el.iconId)}" title="Icon bearbeiten"><ha-icon icon="mdi:pencil"></ha-icon></button></div>`);
    h += `<div class="group"><div class="group-title">Anderes Icon, wenn …</div>`;
    (el.rules || []).forEach((r, i) => {
      h += `<div class="rule">${this.condInline(`rules.${i}.cond`, r.cond)}<div class="row-inline">→ ${sel(`rules.${i}.iconId`, r.iconId)}
        <button class="icon-btn danger" data-act="del-item" data-path="rules" data-i="${i}" title="Regel löschen"><ha-icon icon="mdi:close"></ha-icon></button></div></div>`;
    });
    h += `<button class="btn small" data-act="add-icon-rule"><ha-icon icon="mdi:plus"></ha-icon> Regel</button></div>`;
    h += this.colorEditor('color', el.color, 'Farbe für „#“-Pixel');
    return h;
  }

  colorEditor(path, color, title = 'Farbe') {
    color = color || { mode: 'rgb', rgb: [255, 255, 255] };
    let h = `<div class="group"><div class="group-title">${title}</div>`;
    h += `<div class="row-inline"><select data-bind="${path}.mode" data-rerender>
      ${opt('rgb', 'Feste Farbe', color.mode)}${opt('theme', 'Pixoo-Farbe (' + esc(this.project.settings.themeEntity) + ')', color.mode)}${opt('css', 'Farbname', color.mode)}${opt('template', 'Vorlage', color.mode)}</select>`;
    if (color.mode === 'rgb' || !color.mode) h += `<input type="color" data-bind="${path}.rgb" data-type="rgb" value="${hex(color.rgb)}">`;
    h += `</div>`;
    if (color.mode === 'css') h += `<input list="css-colors" data-bind="${path}.name" value="${esc(color.name || 'white')}">`;
    if (color.mode === 'template') h += `<textarea class="code" rows="2" data-bind="${path}.tpl" spellcheck="false" placeholder="{{ [255, 0, 0] }}">${esc(color.tpl)}</textarea>`;
    (color.rules || []).forEach((r, i) => {
      h += `<div class="rule">${this.condInline(`${path}.rules.${i}.cond`, r.cond)}<div class="row-inline">→ <input type="color" data-bind="${path}.rules.${i}.rgb" data-type="rgb" value="${hex(r.rgb)}">
        <button class="icon-btn danger" data-act="del-item" data-path="${path}.rules" data-i="${i}" title="Regel löschen"><ha-icon icon="mdi:close"></ha-icon></button></div></div>`;
    });
    h += `<button class="btn small" data-act="add-color-rule" data-path="${path}"><ha-icon icon="mdi:plus"></ha-icon> Andere Farbe, wenn …</button></div>`;
    return h;
  }

  condEditor(path, cond, title) {
    return `<div class="group"><div class="group-title">${title}</div>${this.condInline(path, cond, true)}</div>`;
  }

  condInline(path, cond, allowNone = false) {
    cond = cond || { mode: allowNone ? 'none' : 'entity' };
    let h = `<select data-bind="${path}.mode" data-rerender>${allowNone ? opt('none', 'immer', cond.mode) : ''}${opt('entity', 'Entität', cond.mode)}${opt('template', 'Jinja-Ausdruck', cond.mode)}</select>`;
    if (cond.mode === 'entity') {
      const st = cond.entity && this._hass.states[cond.entity];
      h += `<input list="entities" data-bind="${path}.entity" data-rerender-change value="${esc(cond.entity)}" placeholder="Entität">`;
      h += `<div class="row-inline"><input class="attr" data-bind="${path}.attr" value="${esc(cond.attr)}" placeholder="Attribut (opt.)">
        <select class="op" data-bind="${path}.op">${core.OPS.map(o => opt(o[0], o[1], cond.op || 'eq')).join('')}</select>
        <input class="val" data-bind="${path}.value" value="${esc(cond.value)}" placeholder="Wert"></div>`;
      if (cond.entity) h += `<div class="hint">${st ? 'Aktuell: <b>' + esc(cond.attr ? JSON.stringify(st.attributes[cond.attr]) : st.state) + '</b>' : '<span class="err">Entität nicht gefunden</span>'}</div>`;
    }
    if (cond.mode === 'template') h += `<input class="code" data-bind="${path}.expr" value="${esc(cond.expr)}" placeholder="is_state('light.x', 'on')">`;
    return h;
  }

  pageProps() {
    const p = this.page;
    let h = `<div class="sec-title"><ha-icon icon="mdi:file-outline"></ha-icon> Seite
      <span class="spacer"></span>
      <button class="icon-btn" data-act="page-left" title="Nach links"><ha-icon icon="mdi:chevron-left"></ha-icon></button>
      <button class="icon-btn" data-act="page-right" title="Nach rechts"><ha-icon icon="mdi:chevron-right"></ha-icon></button>
      <button class="icon-btn" data-act="page-dup" title="Seite duplizieren"><ha-icon icon="mdi:content-copy"></ha-icon></button>
      <button class="icon-btn danger" data-act="page-del" title="Seite löschen"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div>`;
    h += field('Name (nur im Editor)', `<input data-scope="page" data-bind="name" value="${esc(p.name)}">`);
    if (p.kind === 'raw') {
      h += field('Seite (JSON, wird unverändert übernommen)', `<textarea class="code tall" data-scope="page" data-bind="data" data-type="json" spellcheck="false">${esc(JSON.stringify(p.data, null, 2))}</textarea>`);
      return h;
    }
    h += field('Anzeigedauer in s (leer = Abfrageintervall)', `<input data-scope="page" data-bind="duration" value="${esc(p.duration ?? '')}" placeholder="z. B. 15">`);
    h += `<div class="group"><div class="group-title">Seite nur zeigen, wenn …</div>${this.condInline('enabled', p.enabled, true).replaceAll('data-bind=', 'data-scope="page" data-bind=')}</div>`;
    h += `<div class="hint">Mehrere Seiten wechselt der Pixoo der Reihe nach durch. Ein Element anklicken, um es zu bearbeiten. Ziehen verschiebt, Pfeiltasten verschieben um 1 Pixel (mit Umschalt um 5).</div>`;
    h += `<div class="group"><div class="group-title">Einstellungen</div>${field('Entität für „Pixoo-Farbe“ (Format „Name | r,g,b“)', `<input list="entities" data-scope="settings" data-bind="themeEntity" value="${esc(this.project.settings.themeEntity)}">`)}</div>`;
    return h;
  }

  /** Live-Ergebnis unter Text-/Vorlagenfeldern. */
  updateResults() {
    const el = this.el;
    if (!el) return;
    const box = this.$('[data-result]');
    if (!box) return;
    let tpl = el.type === 'text' ? core.textContent(el.source) : el.tpl;
    const r = core.resolveValue(tpl, this.tpl.lookup);
    if (r.state === 'pending') box.innerHTML = '<span class="muted">wird ausgewertet …</span>';
    else if (r.state === 'error') box.innerHTML = `<span class="err">Fehler: ${esc(r.message)}</span>`;
    else box.innerHTML = el.type === 'text' ? `Ergebnis: <code>${esc(core.pyStr(r.value)).replace(/ /g, '·')}</code>` : `Ergebnis: ${Array.isArray(r.value) ? r.value.length + ' Bausteine' : '<span class="err">keine Liste</span>'}`;
  }

  // ---------- Vorschau ----------
  schedulePreview() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this.runPreview(); });
  }

  runPreview() {
    this.tpl.tick();
    const p = this.page;
    const ctx = core.projectCtx(this.project);
    let comps, owners;
    if (p.kind === 'raw') {
      comps = p.data && Array.isArray(p.data.components) ? p.data.components : [];
      owners = comps.map(() => -1);
    } else {
      const idx = Object.fromEntries(p.elements.map((e, i) => [e.id, i]));
      // Beim Ziehen die Komponenten von vor dem Ziehen nehmen (Vorlagen sind schon ausgewertet)
      const els = p.elements.map(e => (this.drag && e.id === this.drag.id ? { ...e, x: this.drag.x0, y: this.drag.y0 } : e));
      const out = core.emitPage({ ...p, elements: els }, ctx);
      comps = out.page.components; owners = out.owners.map(id => idx[id]);
    }
    const frame = new core.Frame();
    const res = core.renderComponents(comps, this.tpl.lookup, frame, owners);
    if (this.drag) shiftOwner(frame, owners.length ? Object.fromEntries(p.elements.map((e, i) => [e.id, i]))[this.drag.id] : -1, this.drag.dx, this.drag.dy);
    if (!res.pending || !this.lastFrame || this.lastPage !== p.id) { this.lastFrame = frame; this.lastPage = p.id; this.lastRes = res; }
    this.drawCanvas();
    this.renderIssues(res);
    this.updateResults();
  }

  drawCanvas() {
    const cv = this.$('#cv');
    if (!cv) return;
    const z = this.zoom, S = core.SIZE;
    const w = S * z;
    if (cv.width !== w) { cv.width = w; cv.height = w; }
    const g = cv.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, w, w);
    const f = this.lastFrame;
    if (f) {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (x + y * S) * 3;
        if (f.px[i] | f.px[i + 1] | f.px[i + 2]) { g.fillStyle = `rgb(${f.px[i]},${f.px[i + 1]},${f.px[i + 2]})`; g.fillRect(x * z, y * z, z, z); }
      }
    }
    if (this.$('#grid').checked && z >= 5) {
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1; g.beginPath();
      for (let i = 1; i < S; i++) { g.moveTo(i * z + 0.5, 0); g.lineTo(i * z + 0.5, w); g.moveTo(0, i * z + 0.5); g.lineTo(w, i * z + 0.5); }
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.16)'; g.beginPath();
      for (let i = 8; i < S; i += 8) { g.moveTo(i * z + 0.5, 0); g.lineTo(i * z + 0.5, w); g.moveTo(0, i * z + 0.5); g.lineTo(w, i * z + 0.5); }
      g.stroke();
    }
    // Auswahlrahmen
    const el = this.el;
    if (el && f && this.page.elements) {
      const oi = this.page.elements.indexOf(el);
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (f.owner[x + y * S] === oi) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      g.setLineDash([4, 3]); g.lineWidth = 2;
      if (x1 >= 0) { g.strokeStyle = '#ffd400'; g.strokeRect(x0 * z - 1, y0 * z - 1, (x1 - x0 + 1) * z + 2, (y1 - y0 + 1) * z + 2); }
      if (el.type !== 'code' && el.type !== 'raw') { // Ankerpunkt (Position)
        g.setLineDash([]); g.strokeStyle = '#ff3b8d'; g.lineWidth = 2;
        const ax = (Number(el.x) || 0) * z, ay = (Number(el.y) || 0) * z;
        g.beginPath(); g.moveTo(ax - 4, ay); g.lineTo(ax + 4, ay); g.moveTo(ax, ay - 4); g.lineTo(ax, ay + 4); g.stroke();
      }
      g.setLineDash([]);
    }
  }

  renderIssues(res) {
    const box = this.$('#issues');
    const p = this.page;
    const name = (o) => (p.elements && p.elements[o] ? (p.elements[o].name || TYPE_INFO[p.elements[o].type]?.[1]) : 'Baustein');
    let h = '';
    if (res.pageError) h += `<div class="issue fatal"><ha-icon icon="mdi:alert-octagon"></ha-icon><div><b>Auf dem Pixoo würde die ganze Seite ausfallen:</b> ${esc(res.pageError)}</div></div>`;
    const seen = new Set();
    for (const i of res.issues) {
      const k = i.owner + i.msg; if (seen.has(k)) continue; seen.add(k);
      h += `<div class="issue ${i.level}" data-act="sel-idx" data-i="${i.owner}"><ha-icon icon="${i.level === 'error' ? 'mdi:alert-circle-outline' : 'mdi:alert-outline'}"></ha-icon><div><b>${esc(name(i.owner))}:</b> ${esc(i.msg)}</div></div>`;
    }
    if (res.pending) h += `<div class="issue info"><ha-icon icon="mdi:timer-sand"></ha-icon><div>Werte werden von Home Assistant geholt …</div></div>`;
    box.innerHTML = h;
  }

  // ---------- Canvas-Interaktion ----------
  pixelAt(e) {
    const cv = this.$('#cv'); const r = cv.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / r.width * core.SIZE), Math.floor((e.clientY - r.top) / r.height * core.SIZE)];
  }
  onCanvasDown(e) {
    const [x, y] = this.pixelAt(e);
    const p = this.page; if (p.kind === 'raw') return;
    const f = this.lastFrame;
    let oi = f ? f.owner[x + y * core.SIZE] : -1;
    // Klick auf leere Stelle innerhalb des gewählten Elements behält die Auswahl
    const cur = this.el;
    if (oi < 0 && cur) { const b = this.bbox(p.elements.indexOf(cur)); if (b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) oi = p.elements.indexOf(cur); }
    const el = oi >= 0 ? p.elements[oi] : null;
    if (!el) { if (this.sel) { this.sel = null; this.renderElements(); this.renderProps(); this.drawCanvas(); } return; }
    if (el.id !== this.sel) { this.sel = el.id; this.renderElements(); this.renderProps(); }
    if (el.type !== 'code' && el.type !== 'raw') this.drag = { id: el.id, mx: x, my: y, x0: Number(el.x) || 0, y0: Number(el.y) || 0, dx: 0, dy: 0 };
    this.$('#cv').focus();
    this.schedulePreview();
  }
  onCanvasMove(e) {
    const cv = this.$('#cv'); if (!cv) return;
    const [x, y] = this.pixelAt(e);
    if (x >= 0 && y >= 0 && x < 64 && y < 64) this.$('#coords').textContent = `x ${x}  y ${y}`;
    if (!this.drag) return;
    const dx = x - this.drag.mx, dy = y - this.drag.my;
    if (dx === this.drag.dx && dy === this.drag.dy) return;
    this.drag.dx = dx; this.drag.dy = dy;
    const el = this.el; if (!el) return;
    el.x = this.drag.x0 + dx; el.y = this.drag.y0 + dy;
    this.syncXY(el);
    this.schedulePreview();
  }
  onCanvasUp() {
    if (!this.drag) return;
    const moved = this.drag.dx || this.drag.dy;
    this.drag = null;
    if (moved) this.changed(); else this.schedulePreview();
  }
  onCanvasKey(e) {
    const el = this.el; if (!el) return;
    const step = e.shiftKey ? 5 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv && el.type !== 'code' && el.type !== 'raw') { e.preventDefault(); el.x = (Number(el.x) || 0) + mv[0]; el.y = (Number(el.y) || 0) + mv[1]; this.syncXY(el); this.changed(); }
    if (e.key === 'Delete') { e.preventDefault(); this.act('el-del'); }
  }
  syncXY(el) {
    const ix = this.$('#props [data-bind="x"]'), iy = this.$('#props [data-bind="y"]');
    if (ix) ix.value = el.x; if (iy) iy.value = el.y;
  }
  bbox(oi) {
    const f = this.lastFrame; if (!f || oi < 0) return null;
    let b = null;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (f.owner[x + y * 64] === oi) { if (!b) b = [x, y, x, y]; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
    return b;
  }

  // ---------- Eingaben ----------
  onInput(e, isChange) {
    const t = e.target;
    if (!t.dataset || !t.dataset.bind) return;
    if (t.closest('#modal')) return; // Dialoge haben eigene Handler
    if (t.type === 'color' && !isChange && e.type === 'input') { /* live */ }
    const scope = t.dataset.scope;
    const target = scope === 'page' ? this.page : scope === 'settings' ? this.project.settings : this.el;
    if (!target) return;
    let v = t.type === 'checkbox' ? t.checked : t.value;
    const type = t.dataset.type;
    if (type === 'int') { v = parseInt(v, 10); if (!Number.isFinite(v)) return; }
    if (type === 'rgb') v = unhex(v);
    if (type === 'bool') v = !!v;
    if (type === 'json') { try { v = JSON.parse(v); t.classList.remove('bad'); } catch (err) { t.classList.add('bad'); return; } }
    setPath(target, t.dataset.bind, v);
    // Sinnvolle Startwerte, wenn eine Text-Quelle umgestellt wird
    if (t.dataset.bind === 'source.mode' && v === 'entity') target.source = { entity: '', attr: '', format: 'number', decimals: 1, width: 0, prefix: '', suffix: '', fallback: '--', ...target.source };
    if (t.dataset.bind === 'source.mode' && v === 'time') target.source.preset = target.source.preset || 'hm';
    if (t.dataset.bind === 'name' || t.dataset.bind.endsWith('.mode')) this.renderElements();
    if (scope === 'page' && t.dataset.bind === 'name') this.renderTabs();
    if (isChange && ('rerender' in t.dataset || 'rerenderChange' in t.dataset)) this.renderProps();
    else if (!isChange && 'rerender' in t.dataset) this.renderProps();
    this.changed();
  }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !this.root.contains(b)) return;
    if (b.closest('#modal') && !b.dataset.act.startsWith('m-')) return;
    e.stopPropagation();
    this.act(b.dataset.act, b.dataset, e);
  }

  act(a, d = {}) {
    const p = this.page;
    const els = p.elements;
    const el = this.el;
    switch (a) {
      case 'menu': this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true })); return;
      case 'undo': return this.doUndo();
      case 'redo': return this.doRedo();
      case 'zoom-in': this.zoom = Math.min(16, this.zoom + 1); return this.drawCanvas();
      case 'zoom-out': this.zoom = Math.max(3, this.zoom - 1); return this.drawCanvas();
      case 'page': this.pageIdx = +d.i; this.sel = null; this.lastFrame = null; return this.renderAll();
      case 'page-add': this.project.pages.push({ id: core.uid(), name: 'Seite ' + (this.project.pages.length + 1), elements: [] }); this.pageIdx = this.project.pages.length - 1; this.sel = null; this.lastFrame = null; break;
      case 'page-dup': { const c = clone(p); c.id = core.uid(); c.name = p.name + ' (Kopie)'; (c.elements || []).forEach(x => (x.id = core.uid())); this.project.pages.splice(this.pageIdx + 1, 0, c); this.pageIdx++; this.lastFrame = null; break; }
      case 'page-del':
        if (this.project.pages.length < 2) { alert('Die letzte Seite kann nicht gelöscht werden.'); return; }
        if (!confirm(`Seite „${p.name}“ löschen?`)) return;
        this.project.pages.splice(this.pageIdx, 1); this.pageIdx = Math.max(0, this.pageIdx - 1); this.sel = null; this.lastFrame = null; break;
      case 'page-left': case 'page-right': {
        const j = this.pageIdx + (a === 'page-left' ? -1 : 1);
        if (j < 0 || j >= this.project.pages.length) return;
        const ps = this.project.pages; [ps[j], ps[this.pageIdx]] = [ps[this.pageIdx], ps[j]]; this.pageIdx = j; break;
      }
      case 'add': {
        if (p.kind === 'raw') return;
        const n = core.newElement(d.type, this.project);
        els.push(n); this.sel = n.id; break;
      }
      case 'sel': this.sel = d.id; this.renderElements(); this.renderProps(); this.drawCanvas(); return;
      case 'sel-idx': if (els && els[+d.i]) { this.sel = els[+d.i].id; this.renderElements(); this.renderProps(); this.drawCanvas(); } return;
      case 'el-up': case 'el-down': {
        const i = +d.i, j = i + (a === 'el-up' ? -1 : 1);
        if (j < 0 || j >= els.length) return;
        [els[i], els[j]] = [els[j], els[i]]; break;
      }
      case 'el-off': els[+d.i].off = !els[+d.i].off; break;
      case 'el-dup': { if (!el) return; const c = clone(el); c.id = core.uid(); c.name = (el.name || '') + ' (Kopie)'; if (c.type !== 'code' && c.type !== 'raw') { c.x += 2; c.y += 2; } els.splice(els.indexOf(el) + 1, 0, c); this.sel = c.id; break; }
      case 'el-del': if (!el) return; els.splice(els.indexOf(el), 1); this.sel = null; break;
      case 'add-color-rule': { const c = getPath(el, d.path); c.rules = c.rules || []; c.rules.push({ cond: { mode: 'entity', op: 'eq' }, rgb: [255, 0, 0] }); break; }
      case 'add-icon-rule': el.rules = el.rules || []; el.rules.push({ cond: { mode: 'entity', op: 'eq' }, iconId: el.iconId }); break;
      case 'del-item': getPath(el, d.path).splice(+d.i, 1); break;
      case 'icon-new': return this.openIconEditor(null);
      case 'icon-edit': return this.openIconEditor(d.id);
      case 'yaml': return this.openYaml();
      case 'import': return this.importFromPixoo();
      case 'push': return this.pushToPixoo();
      case 'history': return this.openHistory();
      default: return;
    }
    this.renderAll();
    this.changed();
  }

  // ---------- Speichern, Rückgängig ----------
  changed() {
    this.schedulePreview();
    this.dirty = true; this.updateStatus();
    clearTimeout(this._snapT);
    this._snapT = setTimeout(() => {
      const now = JSON.stringify(this.project);
      if (now !== this.snapshot) { this.undo.push(this.snapshot); if (this.undo.length > 100) this.undo.shift(); this.redo = []; this.snapshot = now; }
    }, 400);
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.save(), 1200);
  }
  async save() {
    try {
      await this._hass.callWS({ type: 'frontend/set_user_data', key: STORE_KEY, value: this.project });
      this.dirty = false; this.saveError = null;
    } catch (e) { this.saveError = e.message || String(e); }
    this.updateStatus();
  }
  updateStatus() {
    const s = this.$('#status'); if (!s) return;
    s.className = 'status ' + (this.saveError ? 'err' : '');
    s.textContent = this.saveError ? 'Speichern fehlgeschlagen' : this.dirty ? 'speichert …' : 'gespeichert';
    s.title = this.saveError || 'Das Projekt wird in deinem HA-Benutzerprofil gespeichert. Auf den Pixoo kommt es über „YAML“.';
  }
  restore(json) { this.project = core.normalizeProject(JSON.parse(json)); this.snapshot = json; if (this.pageIdx >= this.project.pages.length) this.pageIdx = 0; if (!this.el) this.sel = null; this.renderAll(); this.dirty = true; clearTimeout(this._saveT); this._saveT = setTimeout(() => this.save(), 800); }
  doUndo() { clearTimeout(this._snapT); const cur = JSON.stringify(this.project); if (cur !== this.snapshot) { this.undo.push(this.snapshot); this.snapshot = cur; } if (!this.undo.length) return; this.redo.push(this.snapshot); this.restore(this.undo.pop()); }
  doRedo() { if (!this.redo.length) return; this.undo.push(this.snapshot); this.restore(this.redo.pop()); }

  // ---------- Dialoge ----------
  modal(html, onAct) {
    const m = this.$('#modal');
    m.innerHTML = `<div class="dialog card">${html}</div>`;
    m.hidden = false;
    const close = () => { m.hidden = true; m.innerHTML = ''; m.onclick = null; m.oninput = null; };
    m.onclick = (e) => {
      if (e.target === m) return close();
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'm-close') return close();
      onAct && onAct(b.dataset.act, b.dataset, close, e);
    };
    return { el: m, close };
  }

  showWelcome() {
    this.modal(`<h2>Pixoo-Editor</h2>
      <p>Hier gestaltest du die Seiten deines Pixoo 64: Texte, Sensorwerte, Uhrzeit, Pixel-Icons, Farben und Regeln („rot, wenn …“). Die Vorschau zeigt die echten Werte aus Home Assistant.</p>
      <p>Soll ich die Seite übernehmen, die gerade auf dem Pixoo läuft? Bestehende Vorlagen kommen als „Vorlage“-Elemente mit und bleiben unverändert.</p>
      <div class="actions"><button class="btn" data-act="m-close">Leer anfangen</button><button class="btn primary" data-act="m-import">Aktuelle Seite übernehmen</button></div>`,
    (a, d, close) => { if (a === 'm-import') { close(); this.importFromPixoo(true); } });
  }

  async importFromPixoo(skipConfirm) {
    let flow;
    try {
      const entries = await this._hass.callWS({ type: 'config_entries/get', domain: 'divoom_pixoo' });
      if (!entries.length) throw new Error('Keine Pixoo-Integration gefunden');
      flow = await this._hass.callApi('POST', 'config/config_entries/options/flow', { handler: entries[0].entry_id });
      const f = (flow.data_schema || []).find(x => x.name === 'pages_data');
      const pages = f && (f.default ?? f.description?.suggested_value);
      if (!Array.isArray(pages)) throw new Error('pages_data nicht gefunden');
      if (!skipConfirm && !confirm(`Aus dem Pixoo ${pages.length} Seite(n) laden?\n\nOK = die Seiten im Editor ersetzen\n(Rückgängig mit Strg+Z möglich)`)) return;
      this.project.pages = core.importPages(pages, this.project.settings);
      this.pageIdx = 0; this.sel = null; this.lastFrame = null;
      this.renderAll(); this.changed();
    } catch (e) {
      alert('Laden fehlgeschlagen: ' + (e.message || e.body?.message || e));
    } finally {
      if (flow && flow.flow_id) this._hass.callApi('DELETE', `config/config_entries/options/flow/${flow.flow_id}`).catch(() => {});
    }
  }

  // ---------- Direkt auf den Pixoo (Options-Dialog der Integration) ----------

  /** Startet den Options-Dialog der Integration und liest die aktuellen Werte. Der Dialog bleibt offen (flow_id). */
  async pixooFlow() {
    const entries = await this._hass.callWS({ type: 'config_entries/get', domain: 'divoom_pixoo' });
    if (!entries.length) throw new Error('Keine Pixoo-Integration gefunden');
    const flow = await this._hass.callApi('POST', 'config/config_entries/options/flow', { handler: entries[0].entry_id });
    const val = (n) => { const f = (flow.data_schema || []).find(x => x.name === n); return f && (f.default ?? f.description?.suggested_value); };
    return { flowId: flow.flow_id, entry: entries[0], values: { ip_address: val('ip_address'), scan_interval: val('scan_interval'), pages_data: val('pages_data') } };
  }
  abortFlow(id) { if (id) return this._hass.callApi('DELETE', `config/config_entries/options/flow/${id}`).catch(() => {}); }

  async readPixooPages() {
    const f = await this.pixooFlow();
    this.abortFlow(f.flowId);
    return f.values;
  }

  /** Schreibt pages_data in die Integration. IP und Intervall bleiben, wie sie sind. */
  async writePixooPages(pages) {
    if (!Array.isArray(pages) || !pages.length || pages.some(p => !p || typeof p !== 'object' || !p.page_type)) {
      throw new Error('Ungültige Seitenliste – nichts übertragen (eine leere Liste würde die Integration lahmlegen).');
    }
    const f = await this.pixooFlow();
    if (!f.values.ip_address) { this.abortFlow(f.flowId); throw new Error('IP-Adresse des Pixoo nicht lesbar'); }
    let res;
    try {
      res = await this._hass.callApi('POST', `config/config_entries/options/flow/${f.flowId}`, {
        ip_address: f.values.ip_address, scan_interval: Number(f.values.scan_interval) || 15, pages_data: pages,
      });
    } catch (e) { this.abortFlow(f.flowId); throw e; }
    if (res.type !== 'create_entry') {
      this.abortFlow(res.flow_id || f.flowId);
      const err = res.errors && Object.values(res.errors).join(', ');
      throw new Error(err === 'connection' ? 'Der Pixoo ist gerade nicht erreichbar (Verbindungstest der Integration fehlgeschlagen).' : 'Die Integration hat nicht gespeichert' + (err ? ': ' + err : ''));
    }
    return f.values.pages_data;
  }

  async loadBackups() {
    try { const r = await this._hass.callWS({ type: 'frontend/get_user_data', key: STORE_KEY + '_backups' }); return Array.isArray(r && r.value) ? r.value : []; }
    catch (e) { return []; }
  }
  async addBackup(pages, note) {
    const list = await this.loadBackups();
    if (list.length && JSON.stringify(list[0].pages) === JSON.stringify(pages)) return;
    list.unshift({ ts: new Date().toISOString(), note, pages });
    await this._hass.callWS({ type: 'frontend/set_user_data', key: STORE_KEY + '_backups', value: list.slice(0, 15) });
  }

  /** Alle Seiten prüfen; wartet, bis HA alle Vorlagen ausgewertet hat. */
  async validateAll(timeoutMs = 10000) {
    const ctx = core.projectCtx(this.project);
    const t0 = Date.now();
    for (;;) {
      this.tpl.tick();
      let pending = false;
      const results = this.project.pages.map(p => {
        if (p.kind === 'raw') return { page: p, raw: true };
        const out = core.emitPage(p, ctx);
        const idx = Object.fromEntries(p.elements.map((e, i) => [e.id, i]));
        const res = core.renderComponents(out.page.components, this.tpl.lookup, new core.Frame(), out.owners.map(id => idx[id]));
        if (res.pending) pending = true;
        return { page: p, res, empty: !out.page.components.length };
      });
      if (!pending || Date.now() - t0 > timeoutMs) return { results, pending };
      await new Promise(r => setTimeout(r, 150));
    }
  }

  async pushToPixoo() {
    const { el } = this.modal(`<h2>Auf Pixoo übertragen</h2><div id="push-body"><p class="muted">Prüfe die Seiten und lese den aktuellen Stand vom Pixoo …</p></div><div class="actions" id="push-actions"><span class="spacer"></span><button class="btn" data-act="m-close">Abbrechen</button></div>`,
      (a, d, close) => { if (a === 'm-push') doPush(close); if (a === 'm-history') { close(); this.openHistory(); } });
    const body = el.querySelector('#push-body'), actions = el.querySelector('#push-actions');
    const pages = core.emitProject(this.project);
    let check, live;
    try {
      [check, live] = await Promise.all([this.validateAll(), this.readPixooPages()]);
    } catch (e) { body.innerHTML = `<div class="issue fatal"><ha-icon icon="mdi:alert-octagon"></ha-icon><div>${esc(e.message || e)}</div></div>`; return; }
    if (this.$('#modal').hidden) return;
    const pname = (r) => (r.page.elements || []);
    let fatal = 0, errors = 0, h = '<div class="check-list">';
    for (const r of check.results) {
      if (r.raw) { h += `<div class="issue info"><ha-icon icon="mdi:lock-outline"></ha-icon><div><b>${esc(r.page.name)}:</b> wird unverändert übernommen</div></div>`; continue; }
      const res = r.res;
      const errs = res.issues.filter(i => i.level === 'error');
      const warns = res.issues.filter(i => i.level !== 'error');
      if (res.pageError) fatal++;
      errors += errs.length;
      const icon = res.pageError ? 'mdi:alert-octagon' : errs.length ? 'mdi:alert-circle-outline' : warns.length || r.empty ? 'mdi:alert-outline' : 'mdi:check-circle-outline';
      const cls = res.pageError ? 'fatal' : errs.length ? 'error' : warns.length || r.empty ? 'warn' : 'ok';
      const els = pname(r);
      const detail = [
        res.pageError ? `Seite würde auf dem Pixoo abbrechen: ${esc(res.pageError)}` : '',
        ...errs.concat(warns).map(i => `${esc(els[i.owner] ? els[i.owner].name : 'Baustein')}: ${esc(i.msg)}`),
        r.empty ? 'Seite ist leer (Pixoo zeigt Schwarz)' : '',
        res.pending ? 'Einige Werte kamen nicht rechtzeitig von HA' : '',
      ].filter(Boolean);
      h += `<div class="issue ${cls}"><ha-icon icon="${icon}"></ha-icon><div><b>${esc(r.page.name)}</b>${detail.length ? '<br>' + detail.join('<br>') : ' – in Ordnung'}</div></div>`;
    }
    h += '</div>';
    const canon = (v) => Array.isArray(v) ? v.map(canon) : (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
    const same = JSON.stringify(canon(live.pages_data)) === JSON.stringify(canon(pages));
    const liveCount = Array.isArray(live.pages_data) ? live.pages_data.length : 0;
    h += `<p>Auf dem Pixoo: <b>${liveCount}</b> Seite(n) → neu: <b>${pages.length}</b> Seite(n). ${same ? '<b>Der Pixoo zeigt bereits genau diesen Stand.</b>' : ''}</p>`;
    if (fatal) h += `<p class="err">Mindestens eine Seite würde auf dem Pixoo komplett ausfallen. Bitte zuerst beheben.</p>`;
    else if (errors) h += `<p class="hint warn">Es gibt Vorlagenfehler – betroffene Elemente zeigen auf dem Pixoo „Template Error“ oder fehlen.</p>`;
    h += `<p class="muted small">Der bisherige Stand wird vorher gesichert und lässt sich über <ha-icon icon="mdi:history" style="--mdc-icon-size:14px"></ha-icon> wiederherstellen.</p>`;
    body.innerHTML = h;
    actions.innerHTML = `<button class="btn" data-act="m-history"><ha-icon icon="mdi:history"></ha-icon> Frühere Stände</button><span class="spacer"></span><button class="btn" data-act="m-close">Abbrechen</button>
      <button class="btn primary" data-act="m-push" ${fatal || same ? 'disabled' : ''}><ha-icon icon="mdi:upload"></ha-icon> ${errors ? 'Trotzdem übertragen' : 'Übertragen'}</button>`;

    const doPush = async (close) => {
      actions.querySelector('[data-act="m-push"]').disabled = true;
      body.insertAdjacentHTML('beforeend', '<p class="muted" id="push-state">Übertrage …</p>');
      const state = body.querySelector('#push-state');
      try {
        const before = await this.writePixooPages(pages);
        if (Array.isArray(before) && before.length) await this.addBackup(before, 'vor Übertragung aus dem Editor');
        const after = await this.readPixooPages();
        const ok = JSON.stringify(canon(after.pages_data)) === JSON.stringify(canon(pages));
        state.className = ok ? '' : 'err';
        state.innerHTML = ok ? '<ha-icon icon="mdi:check-circle" style="color:var(--success-color,#43a047)"></ha-icon> Übertragen. Der Pixoo zeigt die neuen Seiten beim nächsten Seitenwechsel (die Integration lädt neu).' : 'Übertragen, aber beim Nachlesen weicht der Stand ab. Bitte „Vom Pixoo laden“ prüfen.';
        actions.innerHTML = `<span class="spacer"></span><button class="btn primary" data-act="m-close">Schließen</button>`;
      } catch (e) {
        state.className = 'err';
        state.textContent = 'Nicht übertragen: ' + (e.message || e.body?.message || e);
        actions.querySelector('[data-act="m-push"]').disabled = false;
      }
    };
  }

  async openHistory() {
    const { el } = this.modal(`<h2>Frühere Stände auf dem Pixoo</h2><div id="hist-body"><p class="muted">Lade …</p></div><p id="hist-state"></p>
      <div class="actions"><span class="spacer"></span><button class="btn" data-act="m-close">Schließen</button></div>`,
    async (a, d) => {
      const list = await this.loadBackups();
      const b = list[+d.i];
      if (!b) return;
      if (a === 'm-hist-edit') {
        if (!confirm('Diesen Stand in den Editor laden? (ersetzt die Seiten im Editor, Strg+Z möglich)')) return;
        this.project.pages = core.importPages(b.pages, this.project.settings); this.pageIdx = 0; this.sel = null; this.lastFrame = null;
        this.$('#modal').hidden = true; this.renderAll(); this.changed();
      }
      if (a === 'm-hist-restore') {
        if (!confirm('Diesen Stand wieder auf den Pixoo übertragen? Der aktuelle Stand wird vorher gesichert.')) return;
        const st = el.querySelector('#hist-state');
        st.className = 'muted'; st.textContent = 'Übertrage …';
        try {
          const before = await this.writePixooPages(b.pages);
          if (Array.isArray(before) && before.length) await this.addBackup(before, 'vor Wiederherstellung');
          st.className = ''; st.textContent = 'Wiederhergestellt.';
          render();
        } catch (e) { st.className = 'err'; st.textContent = 'Fehlgeschlagen: ' + (e.message || e); }
      }
    });
    const render = async () => {
      const list = await this.loadBackups();
      el.querySelector('#hist-body').innerHTML = (list.length ? list.map((b, i) => `<div class="hist-row">
          <div><b>${esc(new Date(b.ts).toLocaleString('de-DE'))}</b> <span class="muted small">${esc(b.note || '')} · ${b.pages.length} Seite(n)</span></div>
          <span class="spacer"></span>
          <button class="btn small" data-act="m-hist-edit" data-i="${i}">In Editor laden</button>
          <button class="btn small" data-act="m-hist-restore" data-i="${i}"><ha-icon icon="mdi:backup-restore"></ha-icon> Auf Pixoo</button></div>`).join('')
        : '<p class="muted">Noch keine Sicherungen. Sie entstehen automatisch bei jeder Übertragung.</p>');
    };
    render();
  }

  openYaml() {
    const data = core.emitProject(this.project);
    const yaml = core.toYaml(data);
    const { el } = this.modal(`<h2>YAML für den Pixoo</h2>
      <p class="muted">Einfügen unter <b>Einstellungen → Geräte & Dienste → Divoom Pixoo 64 → Konfigurieren</b> im Feld <b>pages_data</b> (ersetzt alle Seiten). Danach mit „Senden“ speichern.</p>
      <textarea class="code yaml" readonly spellcheck="false">${esc(yaml)}</textarea>
      <div class="actions">
        <button class="btn" data-act="m-proj-down"><ha-icon icon="mdi:content-save-outline"></ha-icon> Projekt sichern</button>
        <label class="btn"><ha-icon icon="mdi:folder-open-outline"></ha-icon> Projekt laden<input type="file" accept=".json" hidden id="proj-file"></label>
        <span class="spacer"></span>
        <button class="btn" data-act="m-close">Schließen</button>
        <button class="btn primary" data-act="m-copy"><ha-icon icon="mdi:content-copy"></ha-icon> Kopieren</button>
      </div>`,
    async (a, d, close, e) => {
      if (a === 'm-copy') {
        try { await navigator.clipboard.writeText(yaml); } catch (err) { const ta = el.querySelector('textarea'); ta.select(); document.execCommand('copy'); }
        e.target.closest('button').innerHTML = '<ha-icon icon="mdi:check"></ha-icon> Kopiert';
      }
      if (a === 'm-proj-down') download('pixoo-editor-projekt.json', JSON.stringify(this.project, null, 2), 'application/json');
    });
    el.querySelector('#proj-file').addEventListener('change', async (ev) => {
      const file = ev.target.files[0]; if (!file) return;
      try { const pj = core.normalizeProject(JSON.parse(await file.text())); this.project = pj; this.pageIdx = 0; this.sel = null; this.lastFrame = null; this.$('#modal').hidden = true; this.renderAll(); this.changed(); }
      catch (err) { alert('Datei ist kein gültiges Projekt: ' + err.message); }
    });
  }

  // ---------- Icon-Editor ----------
  openIconEditor(id) {
    const orig = id ? this.project.icons.find(i => i.id === id) : null;
    const ic = orig ? clone(orig) : { id: 'icon_' + core.uid(), name: 'Neues Icon', rows: Array.from({ length: 8 }, () => '.'.repeat(8)), palette: {} };
    const st = { brush: '#', painting: false, paintChar: '#' };
    const used = orig ? this.iconUsage(orig.id) : 0;
    const { el, close } = this.modal(`<h2>${orig ? 'Icon bearbeiten' : 'Neues Icon'}</h2>
      <div class="ie">
        <div class="ie-left">
          <canvas id="ie-cv"></canvas>
          <div class="muted small">Linke Maustaste malt, rechte löscht. „#“ = Farbe des Elements, Buchstaben = feste Farben.</div>
        </div>
        <div class="ie-right">
          ${field('Name', `<input id="ie-name" value="${esc(ic.name)}">`)}
          <div class="row2">${field('Breite', `<input id="ie-w" type="number" min="1" max="64" value="${ic.rows[0]?.length || 1}">`)}${field('Höhe', `<input id="ie-h" type="number" min="1" max="64" value="${ic.rows.length}">`)}</div>
          <div class="group"><div class="group-title">Pinsel</div><div id="ie-pal" class="pal"></div>
            <button class="btn small" data-act="m-addcol"><ha-icon icon="mdi:plus"></ha-icon> Feste Farbe</button></div>
          <div class="group"><div class="group-title">Werkzeuge</div><div class="row-inline wrap">
            <button class="icon-btn" data-act="m-shift" data-d="l" title="Nach links"><ha-icon icon="mdi:arrow-left"></ha-icon></button>
            <button class="icon-btn" data-act="m-shift" data-d="r" title="Nach rechts"><ha-icon icon="mdi:arrow-right"></ha-icon></button>
            <button class="icon-btn" data-act="m-shift" data-d="u" title="Nach oben"><ha-icon icon="mdi:arrow-up"></ha-icon></button>
            <button class="icon-btn" data-act="m-shift" data-d="d" title="Nach unten"><ha-icon icon="mdi:arrow-down"></ha-icon></button>
            <button class="icon-btn" data-act="m-flip" title="Spiegeln"><ha-icon icon="mdi:flip-horizontal"></ha-icon></button>
            <button class="icon-btn" data-act="m-invert" title="Umkehren (# ↔ leer)"><ha-icon icon="mdi:invert-colors"></ha-icon></button>
            <button class="icon-btn danger" data-act="m-clear" title="Leeren"><ha-icon icon="mdi:eraser"></ha-icon></button></div></div>
          ${field('Als Text („#“ und „.“, eine Zeile pro Reihe)', `<textarea id="ie-text" class="code" rows="6" spellcheck="false"></textarea>`)}
          <div class="ie-prev"><span class="muted small">1:1</span><canvas id="ie-p1"></canvas><canvas id="ie-p4"></canvas></div>
        </div>
      </div>
      <div class="actions">
        ${orig ? `<button class="btn danger" data-act="m-del" ${used ? `disabled title="Wird von ${used} Element(en) benutzt"` : ''}><ha-icon icon="mdi:delete-outline"></ha-icon> Löschen</button>` : ''}
        <span class="spacer"></span>
        <button class="btn" data-act="m-close">Abbrechen</button>
        <button class="btn primary" data-act="m-save">Übernehmen</button>
      </div>`,
    (a, d, close2) => {
      if (a === 'm-brush') { st.brush = d.ch; drawPal(); }
      if (a === 'm-addcol') {
        const free = 'abcdefghijklmnopqrstuvwxyz'.split('').find(c => !ic.palette[c]);
        if (!free) return;
        ic.palette[free] = [255, 0, 0]; st.brush = free; drawPal();
      }
      if (a === 'm-delcol') {
        delete ic.palette[d.ch]; ic.rows = ic.rows.map(r => r.replaceAll(d.ch, '.')); if (st.brush === d.ch) st.brush = '#'; drawPal(); redraw();
      }
      if (a === 'm-shift') {
        const w = ic.rows[0].length;
        if (d.d === 'l') ic.rows = ic.rows.map(r => r.slice(1) + '.');
        if (d.d === 'r') ic.rows = ic.rows.map(r => '.' + r.slice(0, w - 1));
        if (d.d === 'u') ic.rows = [...ic.rows.slice(1), '.'.repeat(w)];
        if (d.d === 'd') ic.rows = ['.'.repeat(w), ...ic.rows.slice(0, -1)];
        redraw();
      }
      if (a === 'm-flip') { ic.rows = ic.rows.map(r => [...r].reverse().join('')); redraw(); }
      if (a === 'm-invert') { ic.rows = ic.rows.map(r => [...r].map(c => (c === '.' ? '#' : c === '#' ? '.' : c)).join('')); redraw(); }
      if (a === 'm-clear') { ic.rows = ic.rows.map(r => '.'.repeat(r.length)); redraw(); }
      if (a === 'm-del') {
        if (!confirm(`Icon „${ic.name}“ löschen?`)) return;
        this.project.icons = this.project.icons.filter(i => i.id !== ic.id); close2(); this.renderAll(); this.changed();
      }
      if (a === 'm-save') {
        ic.name = el.querySelector('#ie-name').value || 'Icon';
        if (orig) Object.assign(orig, ic); else this.project.icons.push(ic);
        close2(); this.renderAll(); this.changed();
      }
    });
    const cv = el.querySelector('#ie-cv'), p1 = el.querySelector('#ie-p1'), p4 = el.querySelector('#ie-p4');
    const txt = el.querySelector('#ie-text');
    const cell = () => Math.max(6, Math.min(28, Math.floor(420 / Math.max(ic.rows.length, ic.rows[0].length))));
    const colorOf = (ch) => (ch === '#' ? [255, 255, 255] : ic.palette[ch] || null);
    const redraw = (fromText) => {
      const h = ic.rows.length, w = ic.rows[0].length, c = cell();
      cv.width = w * c; cv.height = h * c;
      const g = cv.getContext('2d');
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const col = colorOf(ic.rows[y][x]);
        g.fillStyle = col ? `rgb(${col.join(',')})` : ((x + y) % 2 ? '#1b1b1b' : '#232323');
        g.fillRect(x * c, y * c, c, c);
      }
      g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath();
      for (let x = 1; x < w; x++) { g.moveTo(x * c + .5, 0); g.lineTo(x * c + .5, h * c); }
      for (let y = 1; y < h; y++) { g.moveTo(0, y * c + .5); g.lineTo(w * c, y * c + .5); }
      g.stroke();
      for (const [pc, s] of [[p1, 1], [p4, 4]]) {
        pc.width = w * s; pc.height = h * s; const q2 = pc.getContext('2d'); q2.fillStyle = '#000'; q2.fillRect(0, 0, pc.width, pc.height);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const col = colorOf(ic.rows[y][x]); if (col) { q2.fillStyle = `rgb(${col.join(',')})`; q2.fillRect(x * s, y * s, s, s); } }
      }
      if (!fromText) txt.value = ic.rows.join('\n');
      el.querySelector('#ie-w').value = w; el.querySelector('#ie-h').value = h;
    };
    const drawPal = () => {
      const entries = [['#', null], ...Object.entries(ic.palette), ['.', 'leer']];
      el.querySelector('#ie-pal').innerHTML = entries.map(([ch, col]) => {
        const sw = ch === '#' ? '<span class="sw theme">#</span>' : ch === '.' ? '<span class="sw empty">∅</span>' : `<input type="color" class="sw" data-ch="${ch}" value="${hex(col)}">`;
        return `<div class="pal-item ${st.brush === ch ? 'on' : ''}" data-act="m-brush" data-ch="${ch}">${sw}<span>${ch === '#' ? 'Elementfarbe' : ch === '.' ? 'Radierer' : ch}</span>${ch !== '#' && ch !== '.' ? `<button class="icon-btn tiny danger" data-act="m-delcol" data-ch="${ch}" title="Farbe entfernen"><ha-icon icon="mdi:close"></ha-icon></button>` : ''}</div>`;
      }).join('');
    };
    el.querySelector('#ie-pal').addEventListener('input', (e) => { const ch = e.target.dataset.ch; if (ch) { ic.palette[ch] = unhex(e.target.value); redraw(); } });
    const resize = () => {
      const w = Math.max(1, Math.min(64, parseInt(el.querySelector('#ie-w').value, 10) || 1));
      const h = Math.max(1, Math.min(64, parseInt(el.querySelector('#ie-h').value, 10) || 1));
      ic.rows = Array.from({ length: h }, (_, y) => (ic.rows[y] || '').padEnd(w, '.').slice(0, w));
      redraw();
    };
    el.querySelector('#ie-w').addEventListener('change', resize);
    el.querySelector('#ie-h').addEventListener('change', resize);
    txt.addEventListener('input', () => {
      const lines = txt.value.split('\n').map(l => l.replace(/\r/g, '').trim().replace(/^['"]|['"],?$/g, '')).filter(l => l.length);
      if (!lines.length) return;
      const w = Math.min(64, Math.max(...lines.map(l => l.length)));
      ic.rows = lines.slice(0, 64).map(l => [...l.padEnd(w, '.')].map(c => (c === '#' || ic.palette[c] ? c : '.')).join('').slice(0, w));
      redraw(true);
    });
    const paint = (e) => {
      const r = cv.getBoundingClientRect(); const c = cell();
      const x = Math.floor((e.clientX - r.left) / c), y = Math.floor((e.clientY - r.top) / c);
      if (y < 0 || y >= ic.rows.length || x < 0 || x >= ic.rows[0].length) return;
      const row = [...ic.rows[y]]; if (row[x] === st.paintChar) return;
      row[x] = st.paintChar; ic.rows[y] = row.join(''); redraw();
    };
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('mousedown', (e) => { st.painting = true; st.paintChar = e.button === 2 ? '.' : st.brush; paint(e); });
    cv.addEventListener('mousemove', (e) => { if (st.painting) paint(e); });
    window.addEventListener('mouseup', () => { st.painting = false; });
    drawPal(); redraw();
  }

  iconUsage(id) {
    let n = 0;
    for (const p of this.project.pages) for (const e of p.elements || []) if (e.type === 'icon' && (e.iconId === id || (e.rules || []).some(r => r.iconId === id))) n++;
    return n;
  }
}

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------
function field(label, inner) { return `<label class="field">${label ? `<span>${label}</span>` : ''}${inner}</label>`; }
function opt(v, label, cur) { return `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`; }
function setPath(obj, path, v) {
  const ks = path.split('.'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { const k = ks[i]; if (o[k] === undefined || o[k] === null) o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[k]; }
  o[ks[ks.length - 1]] = v;
}
function getPath(obj, path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), obj); }
function shiftOwner(frame, oi, dx, dy) {
  if (oi < 0 || (!dx && !dy)) return;
  const S = core.SIZE, px = [];
  for (let i = 0; i < S * S; i++) if (frame.owner[i] === oi) { px.push([i % S, Math.floor(i / S), frame.px[i * 3], frame.px[i * 3 + 1], frame.px[i * 3 + 2]]); frame.owner[i] = -1; frame.px[i * 3] = frame.px[i * 3 + 1] = frame.px[i * 3 + 2] = 0; }
  for (const [x, y, r, g, b] of px) frame.set(x + dx, y + dy, [r, g, b], oi);
}
function iconSvg(ic, s) {
  const h = ic.rows.length, w = ic.rows[0]?.length || 1;
  let r = '';
  ic.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.' || ch === ' ') return;
    const col = ch === '#' ? 'var(--primary-text-color)' : hex((ic.palette || {})[ch]);
    r += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${col}"/>`;
  }));
  return `<svg viewBox="0 0 ${w} ${h}" width="${Math.min(48, w * s)}" height="${Math.min(48, h * s)}" shape-rendering="crispEdges">${r}</svg>`;
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const STYLE = `
:host { display: block; height: 100%; background: var(--primary-background-color); color: var(--primary-text-color); font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); font-size: 14px; }
* { box-sizing: border-box; }
.loading { padding: 40px; }
.app { display: flex; flex-direction: column; height: 100vh; container-type: inline-size; }
@container (max-width: 1350px) { header .btn:not(.primary) .lbl { display: none; } header .title .ver { display: none; } }
@container (max-width: 1000px) { header .status { display: none; } }
header { display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; padding: 0 12px; height: 56px; background: var(--app-header-background-color, var(--primary-background-color)); color: var(--app-header-text-color, var(--primary-text-color)); border-bottom: 1px solid var(--divider-color); flex-shrink: 0; overflow-x: auto; }
header .title { font-size: 20px; margin-right: 12px; white-space: nowrap; }
header .ver { font-size: 11px; opacity: .6; }
header .btn { background: transparent; color: inherit; }
header .btn.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: transparent; }
.tabs { display: flex; gap: 2px; align-items: center; min-width: 0; overflow-x: auto; flex-shrink: 1; }
.tab { background: transparent; border: 0; color: inherit; opacity: .7; padding: 6px 12px; border-radius: 16px; cursor: pointer; font: inherit; white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.tab.active { opacity: 1; background: rgba(var(--rgb-primary-color, 3,169,244), .18); }
.tab ha-icon { --mdc-icon-size: 14px; margin-right: 4px; }
.spacer { flex: 1; }
.status { font-size: 12px; opacity: .75; white-space: nowrap; margin-right: 6px; }
.status.err { color: #ffb4ab; opacity: 1; font-weight: bold; }
main { flex: 1; display: grid; grid-template-columns: 260px 1fr 340px; gap: 12px; padding: 12px; min-height: 0; }
.card { background: var(--card-background-color, #1c1c1c); border-radius: var(--ha-card-border-radius, 12px); border: 1px solid var(--divider-color); }
.left, .right { padding: 12px; overflow-y: auto; }
.center { display: flex; flex-direction: column; align-items: center; gap: 10px; overflow: auto; min-width: 0; }
.canvas-wrap { padding: 10px; }
canvas#cv { display: block; image-rendering: pixelated; cursor: crosshair; outline: none; border-radius: 4px; max-width: 100%; }
canvas#cv:focus { box-shadow: 0 0 0 2px var(--primary-color); }
.cv-bar { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 12px; color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
.sec-title { display: flex; align-items: center; gap: 6px; font-weight: 500; margin: 4px 0 10px; font-size: 15px; }
.sec-title small { font-weight: normal; color: var(--secondary-text-color); font-size: 11px; }
.sec-title ha-icon { --mdc-icon-size: 20px; color: var(--secondary-text-color); }
.add-row { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 14px; border: 1px solid var(--divider-color); background: transparent; color: inherit; cursor: pointer; font: inherit; font-size: 12px; }
.chip:hover { background: var(--secondary-background-color); }
.chip ha-icon { --mdc-icon-size: 16px; }
.el-list { display: flex; flex-direction: column; gap: 2px; margin-bottom: 16px; }
.el-row { display: flex; align-items: center; gap: 6px; padding: 5px 6px; border-radius: 8px; cursor: pointer; }
.el-row:hover { background: var(--secondary-background-color); }
.el-row.sel { background: rgba(var(--rgb-primary-color, 3,169,244), .18); }
.el-row.off { opacity: .45; }
.el-row > ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); }
.el-row ha-icon.mini { --mdc-icon-size: 14px; color: var(--primary-color); }
.el-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.el-tools { display: none; }
.el-row:hover .el-tools, .el-row.sel .el-tools { display: flex; }
.icon-lib { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; margin-bottom: 8px; }
.icon-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 8px 4px; border-radius: 8px; border: 1px solid var(--divider-color); background: transparent; color: inherit; cursor: pointer; font: inherit; font-size: 11px; min-height: 64px; }
.icon-tile:hover { background: var(--secondary-background-color); }
.icon-tile span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 18px; border: 1px solid var(--divider-color); background: transparent; color: inherit; cursor: pointer; font: inherit; white-space: nowrap; }
.btn:hover { filter: brightness(1.15); }
.btn.primary { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: transparent; }
.btn.danger { color: var(--error-color, #db4437); }
.btn[disabled] { opacity: .4; cursor: default; }
.btn.small { font-size: 12px; padding: 3px 10px; }
.btn ha-icon { --mdc-icon-size: 18px; }
.icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; border: 0; background: transparent; color: inherit; cursor: pointer; flex-shrink: 0; }
.icon-btn:hover { background: rgba(127,127,127,.18); }
.icon-btn.tiny { width: 24px; height: 24px; }
.icon-btn.tiny ha-icon { --mdc-icon-size: 16px; }
.icon-btn.danger { color: var(--error-color, #db4437); }
.icon-btn.menu { display: none; }
.field { display: flex; flex-direction: column; gap: 3px; margin-bottom: 10px; min-width: 0; flex: 1; }
.field > span { font-size: 12px; color: var(--secondary-text-color); }
input, select, textarea { font: inherit; color: inherit; background: var(--secondary-background-color, #2a2a2a); border: 1px solid var(--divider-color); border-radius: 6px; padding: 6px 8px; width: 100%; min-width: 0; }
input:focus, select:focus, textarea:focus { outline: 2px solid var(--primary-color); outline-offset: -1px; }
input[type=checkbox] { width: auto; }
input[type=color] { width: 44px; height: 32px; padding: 2px; flex-shrink: 0; cursor: pointer; }
textarea.code, input.code { font-family: var(--code-font-family, ui-monospace, Consolas, monospace); font-size: 12px; }
textarea.tall { min-height: 240px; }
textarea.bad { outline: 2px solid var(--error-color, #db4437); }
.row2 { display: flex; gap: 8px; }
.row-inline { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
.row-inline.wrap { flex-wrap: wrap; }
.row-inline .attr { flex: 1.2; } .row-inline .op { flex: .8; } .row-inline .val { flex: 1; }
label.inline { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.group { border-top: 1px solid var(--divider-color); padding-top: 10px; margin-top: 4px; margin-bottom: 10px; display: flex; flex-direction: column; gap: 6px; }
.group-title { font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: .04em; color: var(--secondary-text-color); }
.rule { border-left: 3px solid var(--primary-color); padding-left: 8px; display: flex; flex-direction: column; gap: 4px; }
.hint { font-size: 12px; color: var(--secondary-text-color); margin: 2px 0 10px; }
.hint.warn { color: var(--warning-color, #ffa600); }
.muted { color: var(--secondary-text-color); } .small { font-size: 12px; }
.err { color: var(--error-color, #db4437); }
.result { font-size: 12px; margin: -4px 0 10px; color: var(--secondary-text-color); word-break: break-all; }
.result code { background: #000; color: #fff; padding: 1px 5px; border-radius: 4px; white-space: pre-wrap; }
#issues { width: 100%; max-width: 620px; display: flex; flex-direction: column; gap: 6px; }
.issue { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border-radius: 8px; font-size: 13px; cursor: pointer; background: var(--card-background-color); border: 1px solid var(--divider-color); }
.issue ha-icon { --mdc-icon-size: 18px; flex-shrink: 0; }
.issue.error ha-icon, .issue.fatal ha-icon { color: var(--error-color, #db4437); }
.issue.fatal { border-color: var(--error-color, #db4437); }
.issue.warn ha-icon { color: var(--warning-color, #ffa600); }
.issue.info { cursor: default; color: var(--secondary-text-color); }
.issue.ok ha-icon { color: var(--success-color, #43a047); }
.check-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.check-list .issue { cursor: default; }
.hist-row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--divider-color); flex-wrap: wrap; }
.modal { position: fixed; inset: 0; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; z-index: 10; padding: 16px; }
.modal[hidden] { display: none; }
.dialog { padding: 20px 24px; max-width: 980px; width: 100%; max-height: 92vh; overflow: auto; }
.dialog h2 { margin: 0 0 12px; font-weight: 400; }
.dialog textarea.yaml { width: 100%; height: 55vh; }
.actions { display: flex; gap: 8px; align-items: center; margin-top: 16px; flex-wrap: wrap; }
.ie { display: flex; gap: 20px; flex-wrap: wrap; }
.ie-left { flex: 1 1 420px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.ie-right { flex: 1 1 280px; min-width: 260px; }
#ie-cv { cursor: crosshair; border: 1px solid var(--divider-color); image-rendering: pixelated; }
.pal { display: flex; flex-direction: column; gap: 4px; }
.pal-item { display: flex; align-items: center; gap: 8px; padding: 3px 6px; border-radius: 8px; cursor: pointer; border: 2px solid transparent; }
.pal-item.on { border-color: var(--primary-color); }
.pal-item > span:not(.sw) { flex: 1; font-size: 13px; }
.sw { width: 32px; height: 26px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-weight: bold; }
.sw.theme { background: #fff; color: #000; }
.sw.empty { background: repeating-conic-gradient(#333 0 25%, #222 0 50%) 0 0/8px 8px; color: #aaa; }
.ie-prev { display: flex; gap: 12px; align-items: flex-end; margin-top: 8px; }
.ie-prev canvas { image-rendering: pixelated; border: 1px solid var(--divider-color); }
@media (max-width: 1100px) { main { grid-template-columns: 220px 1fr 300px; } }
@media (max-width: 870px) {
  .icon-btn.menu { display: inline-flex; }
  main { grid-template-columns: 1fr; overflow-y: auto; }
  .left, .right { overflow: visible; }
}
`;

customElements.get('pixoo-editor-panel') || customElements.define('pixoo-editor-panel', PixooEditorPanel);
