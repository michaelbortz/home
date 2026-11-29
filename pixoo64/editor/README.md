# Pixoo-Editor (HA-Panel)

Grafischer Editor für die Seiten der Divoom Pixoo 64. Läuft als eigene Seite in der HA-Seitenleiste und erzeugt `pages_data` für die Integration [divoom_pixoo](https://github.com/gickowtf/pixoo-homeassistant) (getestet mit 1.24.0).

## Was er kann

- **Mehrere Seiten** als Tabs. Pro Seite gibt es eine Anzeigedauer und die Bedingung „Seite nur zeigen, wenn …“ (`duration`/`enabled` der Integration).
- **Elemente:** Text, Sensorwert (Format, feste Breite, Ersatz bei `unavailable`), Uhrzeit/Datum, Pixel-Icon, Rechteck, Bild, freie Jinja-Vorlage.
- **Farben:** feste Farbe, „Pixoo-Farbe“ aus `input_select.pixoo_farbe`, CSS-Farbname oder Vorlage, dazu Regeln wie „rot, wenn Temperatur > 25“.
- **Abhängigkeiten:** Jedes Element kann eine Sichtbarkeitsbedingung haben. Icons können je nach Zustand ein anderes Icon zeigen (z. B. Fenster offen/zu).
- **Pixel-Icon-Editor:** malen, eigene feste Farben, verschieben, spiegeln, als Text (`#`/`.`) einfügen. Mitgeliefert sind die Icons aus `pages.yaml` (Handy, Fenster, Geschirrspüler).
- **Live-Vorschau** 64×64 mit echten Werten aus HA (`render_template`). Text wird mit denselben Schriften gezeichnet wie auf dem Gerät (BDF- und Bitmatrix-Fonts der Integration). Die Vorschau warnt bei Vorlagenfehlern und bei Fehlern, die auf dem Pixoo die ganze Seite abbrechen würden.
- **Bedienung:** Ziehen mit der Maus, Pfeiltasten (mit Umschalt 5 px), Entf, Strg+Z / Strg+Y.
- **Import** der aktuell laufenden Seiten. Dafür wird der Options-Dialog der Integration nur gelesen und ohne Speichern abgebrochen. Bestehende Vorlagen werden zu „Vorlage“-Elementen und bleiben Zeichen für Zeichen gleich.
- **Speichern:** Das Projekt liegt in den HA-Benutzerdaten (`frontend/set_user_data`, Schlüssel `pixoo_editor`). Zusätzlich lässt es sich als JSON-Datei sichern oder laden.
- **Auf Pixoo übertragen:** prüft alle Seiten mit echten HA-Werten. Würde eine Seite auf dem Pixoo abbrechen, ist das Übertragen gesperrt. Andernfalls schreibt der Knopf `pages_data` über den Options-Dialog der Integration (IP und Intervall bleiben) und liest danach zur Kontrolle nach. Die Integration testet dabei die Verbindung zum Pixoo. Ist er nicht erreichbar, wird nichts geändert.
- **Frühere Stände:** Vor jedem erfolgreichen Übertragen wird der bisherige Stand gesichert (Benutzerdaten-Schlüssel `pixoo_editor_backups`, die letzten 15). Über das Uhr-Symbol lässt er sich in den Editor laden oder direkt wieder auf den Pixoo bringen.
- **YAML:** zeigt `pages_data` zum Kopieren, z. B. für `pixoo64/pages.yaml` im Repo.

## Dateien

| Pfad | Zweck |
|---|---|
| `www/pixoo-editor/pixoo-editor-panel.js` | Lader (als `module_url` eingetragen, ändert sich nie) |
| `www/pixoo-editor/panel-app.js` | Panel (Oberfläche) |
| `www/pixoo-editor/version.json` | aktuelle Version, vom Lader ohne Cache gelesen |
| `www/pixoo-editor/core.js` | Zeichnen wie die Integration, Modell → `pages_data`, Import, YAML |
| `www/pixoo-editor/fonts.js` | Schriften und Farbnamen der Integration (erzeugt) |
| `tools/build-fonts.mjs` | erzeugt `fonts.js` aus dem Quellcode der Integration |
| `tools/dev-server.mjs`, `test/dev.html` | lokale Testumgebung mit echter HA-Verbindung (speichert nur im Browser) |
| `tools/cdp.mjs`, `test/ui.mjs` | UI-Test im Edge (headless) |
| `test/preview.mjs` | Test gegen HA: Import/Export unverändert, Vorlagen fehlerfrei, Farben |

## Installation in HA

1. Den Ordner `www/pixoo-editor/` nach `/config/www/pixoo-editor/` kopieren.
2. In `configuration.yaml` ergänzen und HA neu starten:

```yaml
panel_custom:
  - name: pixoo-editor-panel
    sidebar_title: Pixoo-Editor
    sidebar_icon: mdi:grid
    url_path: pixoo-editor
    module_url: /local/pixoo-editor/pixoo-editor-panel.js?v=0.1.0
    require_admin: true
```

HA liefert `/local` mit 31 Tagen Cache-Dauer aus. Deshalb liest der Lader bei jedem Öffnen `version.json` ohne Cache und lädt `panel-app.js?v=<version>`. Bei einem Update `VERSION` in `panel-app.js` und `version.json` erhöhen und beide Dateien hochladen. Wenn sich `core.js` oder `fonts.js` ändern, zusätzlich das `?v=` in deren Imports erhöhen. Ein HA-Neustart ist nicht nötig.

## Entwickeln

```sh
node tools/build-fonts.mjs <pfad>/custom_components/divoom_pixoo   # nach Update der Integration
HA_TOKEN=… node tools/dev-server.mjs                                  # http://127.0.0.1:8765/
HA_TOKEN=… node test/preview.mjs <pages.json>
# UI-Test nutzt #mockpixoo: der Options-Dialog wird simuliert, auf den echten Pixoo wird nie geschrieben
node test/ui.mjs <ausgabeordner>                                     # bei laufendem dev-server
```

## Bekannte Grenzen

- Bilder erscheinen in der Vorschau nur als Platzhalter.
- Seiten mit `variables` oder Spezialseiten (`channel`, `clock`, `gif`, `pv` …) werden unverändert übernommen, aber nicht grafisch bearbeitet.
- Eigene BDF-Schriften aus `/config/fonts` kennt die Vorschau nicht. Sie zeichnet dann mit PICO_8.
- Zahlen wie `21.0` aus Vorlagen zeigt die Vorschau als `21`, weil HA das Ergebnis als JSON-Zahl liefert. Auf dem Gerät steht `21.0`. Formatierte Sensorwerte (`%4.1f`) sind davon nicht betroffen.
