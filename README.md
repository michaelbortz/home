# home

Arbeitsverzeichnis für die Hilfe bei unserem Home-Assistant-Server im Heimnetz.

Claude Code greift von hier aus über die Home-Assistant-REST-API auf den Server zu, um Einstellungen und Probleme zu prüfen. Es gibt bewusst keine Skripte und keine dauerhafte Überwachung, nur Abfragen bei Bedarf.

## Zugriff

- **Server:** `http://homeassistant.local:8123`
- **Token:** Long-Lived Access Token in der Windows-Benutzer-Umgebungsvariable `HA_TOKEN`
  - Erstellen: Home Assistant → Profil → Sicherheit → Langlebige Zugriffstoken
  - Setzen (PowerShell):
    ```powershell
    [Environment]::SetEnvironmentVariable("HA_TOKEN", "<token>", "User")
    ```
  - Den Token **niemals** ins Repository einchecken.

- **Kein SSH:** Home Assistant läuft auf einem Raspberry Pi 4 (HA OS) unter `192.168.178.76`. Das SSH-Add-on ist nicht installiert und wurde bisher nicht gebraucht. Der alte ssh-Eintrag `Raspberry-Fullarmour` (`192.168.178.61`) ist derselbe Pi aus der Zeit vor Home Assistant und gilt nicht mehr.

Kurzer Verbindungstest:

```powershell
Invoke-RestMethod "http://homeassistant.local:8123/api/" -Headers @{ Authorization = "Bearer $env:HA_TOKEN" }
# → message: API running.
```

## Struktur

Sicherungen der Konfiguration, die in der Home-Assistant-Oberfläche gepflegt wird. Jede Datei nennt im Kopf, wo sie eingetragen wird.

| Pfad | Inhalt |
|---|---|
| `pixoo64/pages.yaml` | Seiten der Divoom Pixoo 64 im Wohnzimmer (Uhr, Datum, Wetter, Temperaturen, Handys im WLAN, offene Fenster, Geschirrspüler-Status) |
| `pixoo64/editor/` | Pixoo-Editor: HA-Panel zum grafischen Gestalten der Pixoo-Seiten (Texte, Sensoren, Pixel-Icons, Farbregeln, Live-Vorschau), siehe `pixoo64/editor/README.md` |
| `automations/pixoo64-helligkeit.yaml` | Pixoo-Helligkeit nach Sonnenstand (1 % nachts, 30 % tagsüber, schaltet nie ein) |
| `automations/wassersensor.yaml` | Wasserleck-Meldung über ntfy mit höchster Priorität (Aqara Wassersensor und Bad Wassersensor) |
| `automations/steckdose-5-ausschalten.yaml` | Steckdose 5 nach eingestellter Zeit ausschalten, Meldung über ntfy |
| `automations/geschirrspueler-status.yaml` | Status des Geschirrspülers (Bereit / Läuft / Fertig / Ausräumen) in `input_select.geschirrspuler_status`, aus Leistung der Steckdose und Türsensor; bei „Fertig“ Meldung über ntfy |
| `automations/geraet-nicht-erreichbar.yaml` | Meldung über ntfy, wenn ein Gerät (Zigbee, Thermostate, Pixoo, feste Netzwerkgeräte) 1 h nicht erreichbar ist oder ein Klimasensor 2 h nichts sendet. Fenster-, Tür- und Wassersensoren nach 4 h (in Zigbee2MQTT `availability.timeout` 180 min statt 1500); Ausnahmen stehen in der Datei |
| `automations/schalter-pc-steckdose.yaml` | SNZB-01P „Schalter PC“: kurz drücken = PC-Steckdose ein, lang drücken = aus |
| `automations/schalter-staubsauger.yaml` | SNZB-01P „Schalter Staubsauger“ im Flur: kurz drücken = Staubsauger-Steckdose (`switch.steckdose_5`) ein, lang drücken = aus |
| `automations/steckdose-pc-aus-ohne-verbrauch.yaml` | PC-Steckdose aus, wenn 2 min unter 18 W (PC heruntergefahren, ohne Laden ca. 6–7 W; Handy laden am Flexispot-Schreibtisch ca. 21 W hält sie an); nach dem Einschalten 10 min Schonfrist |
| `automations/heizung/` | Heizungsautomationen und -skripte, Temperatur-Offsets der Thermostate (`thermostat-offsets.yaml`, an Aqara abgeglichen) (Tag/Absenkung, Lüften, Fernbedienung, Tag-Werte sichern, Boost, Anpassungsfahrt des Ally) |
| `dashboards/` | Dashboards im Speichermodus als JSON, wie in Home Assistant gespeichert (`dashboard-test.json` = „Standard Dashboard“ mit Zuhause, Sensoren, Heizung; `map.json` = Karte). Die Übersicht ist automatisch erzeugt und hat keine eigene Konfiguration |
| `geraete/devices.json` | Geräte aus Home Assistant mit Anzeigename (`name_by_user`) und Raum. Umbenannt werden nur Anzeigenamen, die Entitäts-IDs (z. B. `sensor.aqara_sensor_2_temperature` = „Klima Arbeitszimmer“) bleiben, weil Dashboard, Pixoo und Automationen daran hängen |
| `zigbee2mqtt/addon-options.yaml` | Add-on-Optionen von Zigbee2MQTT (Verbindung zum Zigbee-Dongle) |
| `zigbee2mqtt/devices.json` | Geräte-Einstellungen aus Zigbee2MQTT (Namen und Optionen wie `battery_voltage_range` und `availability`), gelesen aus `zigbee2mqtt/bridge/info` |
| `bsi-ntfy/` | Beruflich: BSI-Sicherheitswarnungen (CERT-Bund WID) per ntfy, läuft auf dem Hetzner-Webhosting unter https://ntfy.fbortz.de, eigener Topic. Details in `bsi-ntfy/README.md` |
| `webmail/` | SnappyMail unter https://webmail.fbortz.de (Hetzner-Webhosting): Theme `FbortzNextcloud` und Plugin `fbortz-unicorn`, das das Einhorn von fbortz.de auf die Anmeldeseite setzt. Details in `webmail/README.md` |
| `temp/` | Lokale Ablage für Logs und Ähnliches, wird nicht eingecheckt |

Wenn in Home Assistant etwas geändert wird, die passende Datei hier mit aktualisieren.

## Benachrichtigungen

- **Beide** über die ntfy-App (Pixel 8 Pro und FP5 haben dasselbe Topic abonniert). Integration „ntfy“ mit Server `https://ntfy.sh`, Entität `notify.handy_frau`. Senden mit `ntfy.publish` (Titel, Priorität 1–5, Tags). Das Topic steht in der Integration und in der ntfy-App. Es ist geheim, weil jeder, der es kennt, mitlesen und senden kann, deshalb steht es nicht hier.
- Die HA-App auf dem FP5 stellte nicht zuverlässig zu (meldet sich nur sporadisch). Deshalb seit 2026-10-24 ntfy. `notify.mobile_app_*` wird von keiner Automation mehr genutzt, und neue Meldungen sollen nur über ntfy gehen, sonst kommen sie bei Micha doppelt.
- **Neues Handy dazu:** ntfy-App aus dem Play Store installieren, über **+** das Topic mit Server `ntfy.sh` abonnieren und die Akku-Optimierung für ntfy ausschalten. In Home Assistant muss nichts geändert werden.
- **Prioritäten:** 5 (max) für Alarme wie Wasserleck, ohne Angabe 3 (default) für Hinweise wie die Steckdose. Wie laut eine Priorität ankommt, wird in der ntfy-App eingestellt.
- **Einrichtung:** Eingerichtet wurde per REST-API über den Config Flow (`/api/config/config_entries/flow` mit `handler: ntfy`, danach `subentries/flow` mit `add_topic`). In der Oberfläche geht es über **Einstellungen → Geräte & Dienste → ntfy → Thema hinzufügen**. ntfy.sh ohne Konto erlaubt 250 Nachrichten pro Tag und hält sie 12 Stunden vor (Sensoren `sensor.ntfy_sh_*`).
- **Testen ohne Alarm:** `ntfy.publish` direkt aufrufen, z. B. `POST /api/services/ntfy/publish` mit `{"entity_id": "notify.handy_frau", "title": "Test", "message": "…"}`. Die Automationen nicht auslösen, sonst geht eine falsche WASSERLECK-Meldung raus.

## Bekannte Probleme und Lösungen

### Aqara W600 (Schlafzimmer) übernahm keine niedrigeren Sollwerte (ersetzt am 2026-10-16)

**Symptom:** Home Assistant zeigt eine niedrigere Solltemperatur an (z. B. 5 °C bei offenem Fenster, 17 °C Absenkung), aber der W600 regelt weiter auf den alten Wert. Das Ventil bleibt offen, das Display zeigt den alten Sollwert. Das war auch das Problem bei der ersten Einbindung 2025.

**Was getestet ist (2026-10-14):**
- Zigbee2MQTT schreibt den Sollwert, und der W600 meldet ihn als `occupied_heating_setpoint` zurück. Trotzdem zeigt das Display weiter den alten Wert, und nach etwa 1 Minute regelt das Ventil wieder darauf.
- Das gilt für jede Absenkung, auch über der Raumtemperatur (21 → 19 °C bei 18,5 °C im Raum). Erhöhungen kommen an, ebenso **off** und das Wiedereinschalten.
- Mit dem Drehen am Gerät hat es nichts zu tun: Auch ein Wert, den Home Assistant gesetzt hat, wird nicht mehr abgesenkt.
- Ohne Wirkung: Moduswechsel off → heat, `temperature_setpoint_hold_duration` 65535 statt 1. `temperature_setpoint_hold` (steht auf `true`) lässt sich nicht schreiben („No converter available“).
- Die Firmware-Version meldet Zigbee2MQTT als unbekannt (-1). Updates gehen laut Aqara nur über ein Aqara-Gateway.

Beim alten Zigbee2MQTT (Edge-Add-on 2.7.2-dev) kam dazu, dass es den W600 nur unvollständig kannte (kein `system_mode`, kein `override_active`, keine Batterie). Seit 2026-10-13 läuft das stabile Add-on 2.14.2, siehe `zigbee2mqtt/addon-options.yaml`.

**Lösung (2026-10-16):** Der W600 wurde durch einen **Danfoss Ally** (014G2461, Zigbee) ersetzt, `climate.schlafzimmer_danfoss_ally`. Er ist direkt an Zigbee2MQTT angelernt, ohne App und ohne Gateway, und sitzt mit dem M30-×-1,5-Adapter auf dem Ventil. Fenster, Absenkung, Tagmodus und Tag-Werte-Sicherung steuern ihn wie die anderen Thermostate über Sollwerte. Die Notlösung mit „off“ und die Automation „W600 Drehen übernehmen“ sind entfernt, der W600 ist aus Zigbee2MQTT gelöscht.

**Hinweise zum Danfoss Ally:**
- In Home Assistant kennt er nur den Modus `heat`, also weder off noch Boost. Im Skript „Modus Tag“ bekommt er seinen Tageswert über die Sicherungsszene.
- Anlernen: Batterien rein, „o“ 3 s bis **M**, montieren, „o“ kurz (Kopplung), danach „o“ 3 s (Montage abschließen, Anpassungsfahrt). Fällt er nach dem Anlernen wieder raus, „o“ noch einmal kurz drücken und danach in Zigbee2MQTT die Konfiguration erneut anstoßen.
- Die automatische Anpassungsfahrt (sonst nachts) ist abgeschaltet (`switch.schlafzimmer_danfoss_ally_adaptation_run_settings`). Stattdessen löst `ally-anpassungsfahrt.yaml` sie sonntags um 14 Uhr aus.
- Nach dem Anlernen meldete er keine Änderungen von selbst; Home Assistant zeigte deshalb alte Sollwerte. Behoben am 2026-10-16, indem das Melden über `zigbee2mqtt/bridge/request/device/reporting/configure` (Cluster `hvacThermostat`, Endpunkt 1) eingerichtet wurde: `occupiedHeatingSetpoint` (min 0 s, max 3600 s, Änderung 50 = 0,5 °C), `localTemp` (300 s, 3600 s, 20 = 0,2 °C), `pIHeatingDemand` (300 s, 3600 s, 5 %). Nach erneutem Anlernen muss das wiederholt werden.
- Er verträgt laut Nutzerberichten nur etwa 650 Nachrichten pro Tag, also nicht ständig abfragen.

### Homematic-Thermostat `climate.thermostat_schlafzimmer` ist absichtlich nicht erreichbar

Das ist der frühere Schlafzimmer-Thermostat, ein HmIP-eTRV-E (`002A9F29B3A17F`, über die CCU3). Er ist abgebaut und soll **ins Bad**, sobald der Monteur dort war. Deshalb bleibt er in der CCU3 angelernt und wird nicht gelöscht. Seit 2026-10-13 ist er „unavailable“, das ist erwartet. Keine Automation, kein Skript und kein Dashboard nutzt ihn.

Wenn er im Bad hängt: in der CCU3 und in Home Assistant umbenennen (z. B. `climate.thermostat_bad`). Dann entscheiden, ob er in die Heizungsskripte, in die Szene `heizung_tag_backup` und in `tag-werte-sichern.yaml` aufgenommen wird, und die Automation „Bad Heizung ein wenn Fenster zu“ prüfen.

### Zigbee2MQTT startet nicht (HOST_FATAL_ERROR, ETIMEDOUT fe80::…)

**Ursache:** Zigbee2MQTT erreichte den SONOFF Dongle Max über eine IPv6-Link-Local-Adresse. Nach einem Neustart des Dongles war sie nicht mehr erreichbar.

**Lösung (2026-10-13):** Verbindung per IPv4 (`tcp://192.168.178.75:6638`) mit fester Adresse in der Fritzbox, siehe `zigbee2mqtt/addon-options.yaml`.

### Pixoo 64 nach Neustart mit 100 % Helligkeit und falscher Uhrzeit (2026-10-22)

**Symptom:** Der Pixoo leuchtete tagsüber mit 100 % statt 30 %, und die Uhrzeit stimmte eine Weile nicht.

**Ursache:** Am 2026-10-22 war `light.divoom_pixoo_64_light` fünfmal kurz `unavailable` (11:53, 13:54, 14:07, 15:02, 16:09 Ortszeit). Das sind Neustarts oder WLAN-Aussetzer. Nach einem Neustart steht der Pixoo auf 100 %, und die Uhr stimmt erst, wenn er wieder mit dem Divoom-Server (`app.divoom-gz.com`) verbunden ist. Die Helligkeitsautomation löste nur bei `off` → `on` aus, nach einem Neustart wechselt der Status aber von `unavailable` nach `on`.

**Lösung:** Der Trigger in `automations/pixoo64-helligkeit.yaml` reagiert jetzt auf `off` und `unavailable` → `on`. Die Helligkeit wurde von Hand auf 30 % gesetzt.

**PHP2Shell:** Am Vortag (2026-10-21) kamen die Notfall-Patches für PHP2Shell heraus (CVE-2026-109618/-109619, kritische RCE-Lücken in PHP). Der Pixoo selbst nutzt kein PHP. Möglich, aber nicht belegt ist, dass Divoom deswegen Server gepatcht hat und die Zeitsynchronisierung davon betroffen war. Eine Divoom-Störung war nicht gemeldet, und der Server antwortete am Nachmittag normal. Gehen die Ausfälle weiter, eher WLAN oder Netzteil des Pixoo prüfen.

### Pixoo zeigt nur die Standardseite, weil das Wetter ausgefallen ist (2026-11-04)

**Symptom:** Der Pixoo zeigte seine eigene Standardseite statt der HA-Seite. Im Log stand jede Sekunde „Error rendering page for 192.168.178.95. Is the device connected to the network?“, obwohl der Pixoo im Netz erreichbar war.

**Ursache:** `weather.forecast_home` (Met.no) war ab 10:25 Uhr `unavailable`. Das Wetter-Icon wurde als `.../img/weather/unavailable.png` geladen, und die Datei gibt es nicht. Die Integration fängt `FileNotFoundError` nicht ab, deshalb bricht die ganze Seite ab. Die Fehlermeldung zum Netzwerk ist irreführend. Um 10:29 Uhr startete der Pixoo kurz neu (30 s `unavailable`) und blieb danach auf seiner Standardseite.

**Lösung:** Die Met-Integration neu geladen, danach war das Wetter sofort wieder da. In `pixoo64/pages.yaml` ist das Wetter-Icon jetzt ein `templatable`-Block, der das Bild nur bei einem Zustand mit vorhandenem Bild einfügt. Fällt das Wetter aus, fehlt nur das Icon. Gilt allgemein: Jede `image`-Komponente mit Vorlage im Pfad kann die Seite so abschießen.

### Handy am GL-BE3600 nicht als online erkannt (2026-11-02)

**Symptom:** Michas Pixel 8 Pro wurde vom Pixoo nicht als „im WLAN“ gezählt, sobald es im Netz `GL-BE3600-208-MLO` des zweiten Routers hing.

**Ursache:** Der GL-BE3600 läuft richtig als Access Point. Das Handy hat aber eine **zufällige MAC pro WLAN** verwendet. In der Fritzbox wurde es dadurch zu mehreren Geräten: „Micha“ im Fritzbox-WLAN und „Zwinker-der-Zwerg-Pro“ am GL. Das Pixoo kannte nur den ersten Eintrag.

**Lösung:** Am Handy ist in beiden WLANs „Geräte-MAC verwenden“ eingestellt (WLAN → Zahnrad → Datenschutz). Der Tracker ist jetzt `device_tracker.zwinker_der_zwerg_pro` mit der MAC `5C:33:7B:F0:63:9D` und steht so in `pixoo64/pages.yaml`. Die alten Fritzbox-Einträge mit zufälliger MAC (`.66`, `.83`, `.88`) können gelöscht werden. Bei einem neuen Handy auch zuerst die Geräte-MAC einstellen.

**Nebenbei (2026-11-02):** Das Fenster-Icon in der Statuszeile ist jetzt 7 Pixel breit: mit Sprossenkreuz, wenn alle Fenster zu sind, als leerer Rahmen (`window_open`), sobald eins offen ist. Die Abstände sind daran angepasst.

**Hinweis zum Ändern per API:** Die Pixoo-Seiten stehen im Options-Flow im Feld `default`, nicht in `suggested_value`. Die Antwort muss als UTF-8 gelesen werden, sonst wird „°“ zu „Â°“. Ein Fehler beim Speichern (leere `pages_data`) bringt die Integration zum Absturz, und sie lässt sich erst nach einem Neustart von HA wieder laden.

### Zigbee-Steckdosen fallen reihenweise aus, WLAN auf Kanal 1 (2026-12-29)

**Symptom:** Ab dem 28.12. gegen 17:28 Uhr waren Steckdose 1–4, die Lampe im Arbeitszimmer und die Steckdose Geschirrspüler immer wieder `unavailable`. Am 29.12. fiel die Steckdose Geschirrspüler mitten im Spülgang aus (letzter Messwert 11:36 Uhr), deshalb blieb der Status auf „Läuft“ und „Fertig“ kam nie. Zigbee2MQTT meldete „Delivery failed“ und `ROUTE_ERROR_…`. Die Steckdose PC war nicht betroffen.

**Ursache (sehr wahrscheinlich):** Der GL-BE3600 funkte auf 2,4 GHz auf **WLAN-Kanal 1**. Der liegt im selben Frequenzbereich wie unser **Zigbee-Kanal 11**. Ob der Router erst am 28.12. auf Kanal 1 gewechselt hat, ist nicht bekannt.

**Lösung:** 2,4-GHz-Kanal am GL-BE3600 auf **11** und an der Fritzbox auf **6** gestellt. Direkt danach antworteten alle 8 abgefragten Geräte wieder. Den Dongle und die Steckdose Geschirrspüler vom Strom zu nehmen hatte vorher nicht geholfen.

**Merken:** Den 2,4-GHz-Kanal an beiden Routern fest einstellen, nicht auf „Auto“ und nicht auf 1. Den Zigbee-Kanal nicht ändern, sonst müssen eventuell Geräte neu angelernt werden. Die Steckdose Geschirrspüler bleibt nach einem Stromausfall oder dem Ausstecken aus (`power_on_behavior: off`) und muss danach wieder eingeschaltet werden.

### Aqara-Temperatursensoren zeigen viel zu früh 0 % Batterie (2026-11-17)

**Symptom:** Aqara Sensor 6 (Wohnzimmer) und 7 (Flur) zeigten seit Ende September bzw. Mitte Juli 0 % Batterie, meldeten aber weiter zuverlässig Temperatur und Feuchte.

**Ursache:** Die Sensoren (WSDCGQ11LM) melden nur die Spannung. Zigbee2MQTT rechnet daraus linear Prozente mit fest eingetragenen **2850 mV = 0 %, 3000 mV = 100 %**. Eine CR2032 läuft weit darunter weiter. Laut Langzeitstatistik fällt die Spannung um etwa 10 mV alle 2–3 Wochen. Sensor 7 lief am 2026-11-17 bei 2775 mV noch ohne Probleme. Bei welcher Spannung die Sensoren wirklich ausfallen, ist noch nicht bekannt.

**Lösung (seit 2026-11-18 für alle):** Seit Zigbee2MQTT 2.14.3 (zigbee-herdsman-converters 26.125.0, PR #13477) gibt es die Geräte-Option `battery_voltage_range`. Offiziell ist sie nur für den Aqara P1 (MCCGQ13LM) gedacht, der WSDCGQ11LM und der Wassersensor SJCGQ11LM laufen aber durch denselben Code (`lumi_basic`, Standard 2850–3000 mV). Getestet am 2026-11-17 mit Sensor 6 und 7: Nach der nächsten Meldung zeigten sie 54 % (2815 mV) und 46 % (2785 mV) statt 0 %. Am 2026-11-18 für Aqara Sensor 1–7 und den Wassersensor gesetzt, jeweils `{"min": 2600, "max": 3000}`, Stand in `zigbee2mqtt/devices.json`. Nicht umgestellt sind die Fenstersensoren (Bad MCCGQ11LM, Wohnzimmer MCCGQ12LM), weil sie aktuell 100 % melden. Die Option wirkt erst ab der nächsten Meldung des Sensors. Gesetzt wird sie per MQTT:

```
Topic:   zigbee2mqtt/bridge/request/device/options
Payload: {"id":"Aqara Sensor 7","options":{"battery_voltage_range":{"min":2600,"max":3000}}}
```

Neue Aqara-Sensoren genauso einstellen. Fällt ein Sensor aus, die Spannung davor notieren und `min` anpassen.

## Ideen für später

### Automationen bei ausgefallenen Sensoren (Stand 2027-01-01, bewusst noch nicht geändert)

Seit 2027-01-01 gelten die Fenster-, Tür- und Wassersensoren nach 3 h ohne Nachricht als `unavailable` (vorher 25 h). Gemessen senden sie alle 50–55 min. Dadurch können zwei schon vorher vorhandene Schwachstellen früher auftreten:

- **Wasseralarm** (`automations/wassersensor.yaml`): löst nur bei `off` → `on` aus. Meldet sich ein nicht erreichbarer Sensor direkt mit „feucht“ zurück (`unavailable` → `on`), könnte der Alarm ausbleiben. Abhilfe: auch `unavailable` und `unknown` als Ausgangszustand zulassen.
- **Nachtabsenkung** (`automations/heizung/nacht-tag-sommer.yaml`): läuft nur, wenn das Wohnzimmerfenster `off` (zu) meldet. Ist der Sensor ausgefallen, wird nachts nicht abgesenkt und morgens nicht wieder hochgeheizt. Abhilfe: Bedingung auf „nicht `on`“ ändern.

### Lokale Sprachsteuerung (Stand 2026-10-25)

Ziel: Sprachbefehle ohne Cloud und **ohne zusätzlichen Rechner**, alles soll auf dem Raspberry Pi 4 mit Home Assistant laufen. Assist ist schon aktiv, die Sprachausgabe läuft aber noch über Google Translate (Cloud).

- **Grundlage für beide Varianten:** die Add-ons **Speech-to-Phrase** (Sprache zu Text) und **Piper** (Text zu Sprache, deutsche Stimme z. B. „thorsten“), dazu ein Assistent mit Sprache Deutsch und Agent „Home Assistant“. Speech-to-Phrase erkennt nur Befehle für die eigenen Geräte, das aber fast sofort. Whisper wäre auf dem Pi 4 zu langsam und für Deutsch zu ungenau. Ein lokales LLM (Ollama) geht auf dem Pi 4 nicht.
- **Variante B, zuerst:** keine neue Hardware. Die Home-Assistant-App auf Pixel 8 Pro und FP5 als Standard-Assistent einstellen und Assist per langem Tastendruck starten. Ein Weckwort gibt es so nicht, dafür geht es überall.
- **Variante A, wenn ein Weckwort gewünscht ist:** eine USB-Konferenzfreisprechanlage (Jabra Speak 410/510, Anker PowerConf) direkt an den Pi und die Add-ons „Assist Microphone“ und „openWakeWord“. Das geht nur in dem Raum, in dem der Pi steht, und braucht dauerhaft Rechenzeit, also am besten 4 GB RAM oder mehr.
- **Offen:** Wo steht der Pi, und wie viel RAM hat er? Das steht unter Einstellungen → System → Hardware.
- Installieren müssen wir die Add-ons in der Oberfläche, denn der API-Token kommt nicht an die Supervisor-Schnittstelle (401).

## Was Claude hier tut

- Zustände von Entitäten abfragen und nicht erreichbare Geräte finden
- Fehlerprotokoll und Konfiguration prüfen
- Bei Automationen, Integrationen und YAML-Konfiguration helfen

Geräte werden nur nach Rückfrage geschaltet und Einstellungen nur nach Rückfrage geändert.
