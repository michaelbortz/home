// Pixoo-Editor – Lader. Diese Datei ist in configuration.yaml als module_url eingetragen und ändert
// sich nie. HA liefert /local-Dateien mit langer Cache-Dauer aus. Deshalb holt der Lader die aktuelle
// Versionsnummer immer frisch (version.json, ohne Cache) und lädt dann panel-app.js?v=<version>.
// Bei einem Update: VERSION in panel-app.js und version.json erhöhen.
let v = 'dev';
try { v = (await (await fetch(new URL('./version.json', import.meta.url), { cache: 'no-store' })).json()).version; } catch (e) { v = String(Date.now()); }
await import(new URL('./panel-app.js?v=' + encodeURIComponent(v), import.meta.url).href);
