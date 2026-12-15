# Webmail (SnappyMail) unter webmail.fbortz.de

Eigene Anpassungen an der SnappyMail-Installation auf dem Hetzner-Webhosting. Hier liegen nur das
Theme-CSS und das Einhorn-Plugin. Die Installation selbst, die Konfiguration und die Schriftdateien
sind nur auf dem Server.

## Wo läuft was

- **Hetzner-Webhosting** `www692.your-server.de`, ssh-Alias `hetzner-micha`, Benutzer `aijnuy`, **Port 222** (auf Port 22 wird der Schlüssel abgelehnt). Derselbe Server wie books.fbortz.de und ntfy.fbortz.de.
- SnappyMail **2.38.2** in `~/public_html/webmail`
- Konfiguration: `data/_data_/_default_/configs/application.ini` (nicht im Repo). Titel „Unicorn Mail“ (`title`, `loading_description`), Theme `FbortzNextcloud@custom`.
- Cache: `data/_data_/_default_/cache`. Darf geleert werden, SnappyMail baut ihn neu auf: `find data/_data_/_default_/cache -type f ! -name CACHEDIR.TAG -delete`

| Im Repo | Auf dem Server |
|---|---|
| `theme/FbortzNextcloud/styles.css` | `~/public_html/webmail/themes/FbortzNextcloud/styles.css` |
| `plugin/fbortz-unicorn/` | `~/public_html/webmail/data/_data_/_default_/plugins/fbortz-unicorn/` |

Im Theme-Ordner auf dem Server liegen außerdem `fonts/` (Google Sans und Quicksand als woff2) und `images/preview.png`. Die Schriften sind nicht im Repo, weil Google Sans nicht frei weitergegeben werden darf.

## Theme FbortzNextcloud

Abgeleitet vom Nextcloud-Theme für SnappyMail, mit Google Sans als Schrift. Das Theme-CSS wird von SnappyMail direkt in die Seite eingebettet. Nach einer Änderung reicht es, die Seite neu zu laden. Der Cache muss dafür nicht geleert werden.

## Einhorn auf der Anmeldeseite (2026-12-15)

Statt des Titels „Unicorn Mail“ zeigt die Anmeldeseite das CSS-Einhorn von fbortz.de (`~/public_html/fbortz.de/index.html`, `div.container`).

- **Breiter Bildschirm:** Einhorn links in der Login-Box, die Felder rechts daneben. Die dunkle Fläche (`#333e4f` wie auf fbortz.de) reicht über die volle Höhe der Spalte, die Box ist bis 760 px breit.
- **Unter 700 px Breite:** Einhorn über den Feldern, die Fläche über die volle Breite der Box, 176 px hoch.
- Das Einhorn sitzt unten auf der Fläche, damit der Hals wie auf fbortz.de am Rand endet. Der lange Schatten darf oben und rechts über die Fläche auslaufen, links wird abgeschnitten.
- Die Mähne wechselt die Farben. Bei „Bewegung reduzieren“ im System steht sie still.

**Warum ein Plugin:** Ein Theme kann nur CSS mitbringen. Das Einhorn besteht aber aus 20 `div`-Elementen. Deshalb gibt es zwei Teile:

- **CSS** im Theme, Region „Einhorn von fbortz.de“ am Ende von `styles.css`. Die Klassen sind umbenannt (`.container` → `.fb-unicorn`, `.head` → `.uc-head` usw., Keyframes `uc-color1`–`6`), weil SnappyMail selbst Klassen wie `.container` und `.shadow` verwendet.
- **Plugin** `fbortz-unicorn` setzt beim Ereignis `rl-view-model` der Login-Ansicht das Markup ein: `.fb-unicorn` (Fläche) mit `.fb-unicorn-art` (das auf 60 % verkleinerte Einhorn, 350 × 294 → 210 × 176). Die vorhandenen Felder verschiebt es in `.fb-login-fields`, damit Flexbox sie neben bzw. unter das Einhorn setzen kann. Die Knoten werden nur verschoben, Bindungen und Ereignisse bleiben erhalten.
- Eingeschaltet in `application.ini`: `[plugins] enable = On`, `enabled_list = "fbortz-unicorn"`.
- Der Titel wird nur ausgeblendet, wenn das Einhorn da ist (`.LoginView:has(.fb-unicorn) .descWrapper`). Fällt das Plugin aus, steht wieder „Unicorn Mail“ da.

**Plugin-JavaScript ändern:** Danach `VERSION` in `plugin/fbortz-unicorn/index.php` erhöhen. Die Adresse des Plugin-Skripts (`/?/Plugins/0/User/<hash>/`) ändert sich nur mit der Version. Sonst nehmen Browser weiter das alte Skript aus dem Cache, und altes Markup mit neuem CSS ergibt ein kaputtes Einhorn.

## Weitere Anpassungen im Theme (2026-12-15)

- **Schriftfarbe im Login-Formular:** `--login-color` ist auf die dunkle Textfarbe des Themes gesetzt. SnappyMail färbt alles im Formular standardmäßig weiß, passend zum dunklen Standardhintergrund. Auf der weißen Box des Themes wären sonst die Symbole in den Feldern, „Angemeldet bleiben“ und die Sprachauswahl unsichtbar.
- **Innenabstand unten:** wie oben, also 40 px statt 20 px, unter 480 px Breite 30 px statt 10 px.

## Testen

Wer angemeldet ist, sieht die Anmeldeseite nicht. Deshalb in einem privaten Fenster prüfen. Ohne Browser geht es mit einer Nachbildung: `app.min.css`, die Start-CSS (`<style id="app-boot-css">` aus der Seite) und das Theme-CSS laden, das Login-Formular nachbauen und `rl-view-model` mit `viewModelTemplateID: 'Login'` auslösen. Ohne die Start-CSS fehlt `box-sizing: border-box`, und die Box wird zu breit.

## Sicherungen auf dem Server (2026-12-15)

- `themes/FbortzNextcloud/styles.css.bak-20261215` (Ausgangsstand), `…-vor-einhorn`, `…-vor-einhorn-links`, `…-vor-flaeche`, `…-vor-padding`
- `data/_data_/_default_/configs/application.ini.bak-20261215` (vor dem Einschalten der Plugins)
- `~/backups/fbortz-unicorn.js.bak-20261215-vor-flaeche`
