# Google Drive auf sorgenfrey.de einrichten

Denkbrett bleibt ohne Freigabe eine lokale Anwendung. Normale Boards, Nutzerprofil und Anzeigeeinstellungen liegen im Browser. Beim Starten, Bearbeiten und erneuten Öffnen eines lokalen Boards gibt es keine PHP-Aufrufe und es werden keine Google-Skripte geladen. Erst „Teilen“ oder das Öffnen eines geteilten Boards aktiviert die Anbindung. Auch eine bestehende Google-Anmeldung lädt lokale Boards nicht hoch.

## Voraussetzungen für das PHP-Webhosting

- PHP ab 8.1 mit cURL, Sessions, JSON und schreibbarem privaten Dateispeicher; die Implementierung wurde mit PHP 8.5 geprüft. Es sind weder Composer, SQLite noch ein dauerhafter Serverprozess erforderlich.
- Ausgehende HTTPS-Verbindungen zu `accounts.google.com`, `oauth2.googleapis.com`, `openidconnect.googleapis.com` und `www.googleapis.com`.
- Schreibbarer Speicher für Sessions und Sperren. Standard ist **`server/private/` innerhalb des Webspace**, gesperrt durch die mitgelieferten `.htaccess`-Dateien. PHP ermittelt den vollständigen Pfad automatisch; `private_dir` darf leer bleiben oder fehlen. Alternativ ist weiterhin ein absoluter Pfad außerhalb des Webverzeichnisses möglich. Keine Sperrdateien während des Betriebs löschen.
- Alle PHP-Prozesse derselben Installation müssen denselben Speicher mit zuverlässig gemeinsam wirksamen `flock`-Sperren verwenden. Getrennte Kopien mit getrenntem Speicher dürfen nicht dasselbe Board bearbeiten. Bei mehreren Webservern muss diese Voraussetzung ausdrücklich geprüft werden.
- Für größere Boards: `post_max_size` mindestens `24M`, `memory_limit` mindestens `256M`, ausreichend Ausführungszeit (empfohlen 90 Sekunden). Auch Limits eines vorgeschalteten Proxys beachten. Cloud-Boards sind auf 20 MB JSON begrenzt; eingebettete Medien zählen mit.

STRATO beschreibt [verfügbare PHP-Module einschließlich cURL](https://www.strato.de/faq/hosting/mit-welchen-modulen-steht-php-bei-strato-zur-verfuegung/), [Systempfade](https://www.strato.de/faq/hosting/wie-lauten-die-pfade-in-ihrem-system/) und [.htaccess-Einstellungen](https://www.strato.de/faq/hosting/wie-kann-ich-die-htaccess-anpassen/).

Die vollständige Sperrfunktion muss nach dem Upload auch mit zwei unterschiedlichen Browsern geprüft werden. PHP-Verfügbarkeit allein bestätigt noch nicht die Speicher- und Netzwerkkonfiguration des konkreten Hostingpakets.

## 1. Google-Projekt vorbereiten

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt erstellen und **Google Drive API** sowie **Google Picker API** aktivieren.
2. Den OAuth-Zustimmungsbildschirm konfigurieren. Solange die App im Testbetrieb ist, die verwendeten Google-Konten als Testnutzer eintragen. Für eine öffentliche Nutzung die von Google angezeigten Veröffentlichungs- und gegebenenfalls Verifizierungsschritte abschließen.
3. Einen OAuth-Client vom Typ **Webanwendung** anlegen.
4. Als JavaScript-Ursprung genau `https://sorgenfrey.de` eintragen. Ein Ursprung enthält keinen Unterpfad.
5. Als autorisierte Weiterleitungsadresse exakt eintragen:

   ```text
   https://sorgenfrey.de/denkbrett/drive-api.php?action=callback
   ```

6. Einen API-Schlüssel für den Google Picker erstellen. Auf die benötigten APIs und Website-Referrer beschränken. Die [Picker-Dokumentation](https://developers.google.com/workspace/drive/picker/guides/web-picker-sample) erläutert die nötigen Referrer, einschließlich des Picker-Iframes auf `https://docs.google.com/*`.
7. Client-ID, Client-Secret, Picker-Schlüssel und die numerische Projektnummer bereithalten. Client und Picker müssen demselben Google-Projekt angehören.
8. Unter **Google Auth Platform → Datenzugriff → Bereiche hinzufügen oder entfernen** den Bereich `https://www.googleapis.com/auth/drive.file` hinzufügen und speichern. Die Grundbereiche für OpenID, E-Mail und Profil ebenfalls beibehalten. Die bloße Aktivierung der Drive API ersetzt diese Berechtigungsdeklaration nicht. Bei der anschließenden Anmeldung muss der Nutzer den angeforderten Zugriff auf ausgewählte Drive-Dateien tatsächlich erlauben.

Es wird nur `drive.file` für mit Denkbrett ausgewählte/angelegte Dateien sowie `openid email profile` für die bestätigte Identität angefordert. Der Google-Dateidialog erteilt den Zugriff auf eine bereits geteilte Datei. Ein Freigabelink allein ersetzt weder die Dateiberechtigung noch diese App-Autorisierung. Quellen: [OAuth-Webserver-Ablauf](https://developers.google.com/identity/protocols/oauth2/web-server), [Drive-Berechtigungsumfang](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

## 2. Dateien und Konfiguration hochladen

1. Die Anwendungsdateien einschließlich `google-drive.js`, `drive-api.php`, `server/Drive.php` und des vollständigen Ordners `server/private/` nach `/denkbrett/` hochladen. Alle drei `.htaccess`-Dateien mitkopieren. Tests und Entwicklungsdateien müssen nicht veröffentlicht werden.
2. Die vorbereitete `server/private/config.php` verwenden und darin die vier Google-Werte ergänzen. Domain und Speicherpfad sind bereits gesetzt. Alternativ `server/config.example.php` als `server/private/config.php` kopieren und diese Werte eintragen:

   ```php
   <?php
   return [
       'public_url' => 'https://sorgenfrey.de/denkbrett/',
       'google_client_id' => 'DEINE-CLIENT-ID.apps.googleusercontent.com',
       'google_client_secret' => 'DEIN-CLIENT-SECRET',
       'google_picker_api_key' => 'DEIN-PICKER-SCHLUESSEL',
       'google_project_number' => 'DEINE-PROJEKTNUMMER',
       'private_dir' => '', // automatisch: server/private/ im Webspace
   ];
   ```

3. Den vollständigen Ordner `server/private/` einschließlich `.htaccess`, `access-check` und `access-check.json` hochladen und für PHP schreibbar machen. Die beiden Prüfdateien enthalten keine privaten Daten. PHP legt die Unterordner für Sessions und Sperren bei Bedarf selbst an. Du brauchst keinen Speicher außerhalb deines Strato-Webspace und musst keinen Serverpfad abtippen.
4. Die Ordner `server/` und `server/private/` müssen über HTTP gesperrt sein; dafür liegen `.htaccess`-Dateien bei. `server/private/config.php` und eine gegebenenfalls noch vorhandene `server/config.php` nie in Git einchecken. Alternativ kann `DENKBRETT_CONFIG_FILE` auf eine Konfigurationsdatei außerhalb des Webverzeichnisses zeigen, falls das Hosting Umgebungsvariablen erlaubt.
5. Bei einem früheren lokalen Denkbrett bleiben dessen Browserdaten lokal unter der bisherigen Adresse. Gewünschte lokale Boards per JSON exportieren und auf der neuen Adresse importieren. Ein Origin-Wechsel überträgt IndexedDB nicht automatisch.

Die Konfiguration wird in dieser Reihenfolge geladen: ein ausdrücklich gesetztes `DENKBRETT_CONFIG_FILE`, danach `server/private/config.php`, sonst die bisherige `server/config.php`. Eine neue private Konfiguration hat damit Vorrang vor der bisherigen Datei. Bereits vorhandene Google-Werte aus der alten Datei übernehmen, bevor die neue Datei hochgeladen wird. Bei dieser Änderung auch `drive-api.php`, `server/Drive.php` und gegebenenfalls `server/recover.php` aktualisieren.

Der Schutz des Webspace-Speichers wird vor dem Starten einer PHP-Sitzung geprüft: Der Server ruft seine eigene öffentliche Adresse auf, vergleicht das öffentlich ausgelieferte App-Icon mit der lokalen Datei und erwartet für beide privaten Prüfdateien **HTTP 403**. Eine fehlende Datei (404), eine Weiterleitung oder ein Serverfehler gelten nicht als Schutzbeleg. Bei fehlgeschlagener Prüfung werden dort keine neuen Anmeldedaten abgelegt. Das Ergebnis wird höchstens 60 Sekunden zwischengespeichert; Änderungen an den mitgelieferten Schutz- oder Prüfdateien erzwingen eine neue Prüfung. Die eigene HTTPS-Adresse muss vom Hosting aus erreichbar sein. Für den PHP-Entwicklungsserver, der `.htaccess` nicht auswertet, weiterhin einen Entwicklungsordner außerhalb des Document Root verwenden.

Die vorgesehene Struktur auf deinem Strato-Webspace ist:

```text
denkbrett/
├── drive-api.php
├── assets/
└── server/
    ├── Drive.php
    ├── .htaccess
    └── private/
        ├── config.php
        ├── .htaccess
        ├── access-check
        └── access-check.json
```

Nach dem Upload müssen beide Adressen „403 Forbidden“ liefern:

- `https://sorgenfrey.de/denkbrett/server/private/access-check`
- `https://sorgenfrey.de/denkbrett/server/private/access-check.json`

Laufzeitdateien und die automatisch angelegten Unterordner in `server/private/` nicht durch eine leere lokale Kopie ersetzen oder beim Hochladen löschen. Die Schutzdateien können aktualisiert werden. Die Sperrverwaltung bleibt pro Installation zentral; PHP-Sitzungen und bestehende Sperren außerhalb des Webspace müssen bei einem Speicherwechsel in einem Wartungsfenster übernommen werden. Falls dort bereits aktive Freigaben betrieben werden, den bisherigen `private_dir` zunächst unverändert lassen.

Die PHP-Session verwendet ein HttpOnly-Cookie mit `SameSite=Lax`, dem Pfad `/denkbrett/` und unter HTTPS dem Secure-Attribut. Das Secret und die Google-Zugangsdaten bleiben serverseitig. Nur für den ausdrücklich geöffneten Google Picker wird dessen kurzlebiges Zugriffstoken an den Browser gegeben. Es wird nicht in IndexedDB oder Local Storage gespeichert. Google-Zugriffstokens werden ohne Refresh-Token verwendet; nach Ablauf ist eine erneute Anmeldung nötig. „Google trennen“ beendet die Denkbrett-Sitzung, die grundsätzliche App-Berechtigung kann zusätzlich im Google-Konto widerrufen werden.

## 3. Abnahme mit zwei Konten

1. Lokales Board öffnen, bearbeiten und neu laden. Im Netzwerkprotokoll dürfen dabei weder `drive-api.php` noch externe Google-Anfragen erscheinen.
2. **Teilen → Mit Google verbinden → Dieses Board in Drive bereitstellen** wählen. Einen Zielordner auswählen. Nur dieses Board wird hochgeladen; andere lokale Boards bleiben lokal.
3. Eine zweite Person mit „Kann ansehen“ oder „Kann bearbeiten“ einladen. Google sendet die Einladung mit dem Denkbrett-Link. Weitere Zugriffe können über „Zugriffe in Google Drive verwalten“ geändert werden; dort auch geerbte Ordner- und Gruppenrechte beachten.
4. Den Denkbrett-Link mit dem zweiten Konto öffnen. Falls die Datei noch nicht für die App ausgewählt wurde: **Board aus Drive öffnen**, im Google-Dateidialog die freigegebene `.denkbrett.json` auswählen.
5. Auf beiden Geräten **Bearbeitung starten** wählen. Genau eine Sitzung erhält die Bearbeitung; das gilt auch für zwei Tabs desselben Kontos.
6. Eine Notiz ändern. Automatisches Speichern und **Speichern & freigeben** prüfen. Die zweite Person lädt den Stand über **Aktualisieren** oder beim nächsten Bearbeitungsstart.
7. Während einer Änderung die Verbindung unterbrechen. Die gemeinsame Datei darf nicht blind überschrieben werden; Änderungen müssen als eigenständiges Board „(lokaler Entwurf)“ erhalten bleiben.
8. Eine Datei mit Leserechten und einen widerrufenen Schreibzugriff prüfen.

## Anmeldung meldet fehlenden Drive-Zugriff

Die Meldung „Bitte den Zugriff auf ausgewählte Google-Drive-Dateien erlauben.“ bedeutet, dass die tatsächlich erteilten Berechtigungen den Bereich `https://www.googleapis.com/auth/drive.file` nicht enthalten. Eine erfolgreiche Anmeldung nur mit `openid`, `email` und `profile` reicht für die Dateifreigabe nicht aus.

Unter [Google Auth Platform → Datenzugriff](https://console.cloud.google.com/auth/scopes?project=denkbrett) den Bereich `drive.file` hinzufügen beziehungsweise prüfen. Danach eine neue Anmeldung aus Denkbrett über „Teilen → Mit Google verbinden“ starten und im Google-Dialog den Zugriff auf ausgewählte Drive-Dateien ausdrücklich erlauben. Die ursprüngliche Callback-Adresse ist kein erneuter Anmeldestart; der Anmeldecode ist nur einmal verwendbar. Die Anwendung fordert `drive.file` bereits an und lehnt unzureichende Berechtigungen weiterhin ab.

Google erläutert die notwendige Deklaration sowohl in der Konsole als auch im Anmeldeaufruf in der [Drive-Autorisierungsdokumentation](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

## Zwei Nutzer sehen unterschiedliche Stände oder können gleichzeitig bearbeiten

Der Google-Testmodus steuert die Zulassung zur Anmeldung. Die Synchronisierung und die Bearbeitungssperre gelten dagegen pro Drive-Datei. Deshalb müssen beide Nutzer dieselbe Adresse einschließlich des gesamten `#drive=…`-Teils verwenden. Gleiche Boardnamen bedeuten nicht, dass es dieselbe Datei ist. Beim Empfänger das bereits geteilte Board öffnen; „Dieses Board in Drive bereitstellen“ legt eine neue, unabhängige Datei an.

Ein eingehender Freigabelink bleibt jetzt auch während der Google-Anmeldung auf seine ursprüngliche Datei gerichtet. Bei verweigertem oder ausstehendem Zugriff wird ein schreibgeschützter Hinweiszustand angezeigt. Das lokale Beispielboard wird dabei nicht als vermeintlich geteiltes Board bearbeitbar. Die Dateiauswahl zum Freischalten eines solchen Links muss genau die angeforderte Datei auswählen; eine andere Datei wird mit einer verständlichen Meldung abgewiesen.

Zur Prüfung: Eine Person öffnet den gemeinsamen Link, startet die Bearbeitung, ändert eine Notiz und wählt „Speichern & freigeben“. Die andere Person öffnet denselben Link und aktualisiert. Anschließend die Bearbeitung wechseln. Eine zweite gleichzeitige Bearbeitung derselben Datei muss abgewiesen werden. Bereits in einem anderen lokalen Board oder einer anderen Drive-Datei erstellte Änderungen bleiben dort erhalten und werden nicht automatisch zusammengeführt.

## Verhalten und Grenzen

Ein geteiltes Board hat eine feste Drive-Datei-ID und einen festen Koordinator (`https://sorgenfrey.de/denkbrett/`). Board- und Objekt-IDs bleiben beim gemeinsamen Öffnen erhalten. Export/Import und „Duplizieren“ erstellen weiterhin unabhängige lokale Kopien und übertragen keine Cloud-Verbindung oder Sperrschlüssel.

Bearbeitungssperren gelten für eine bestätigte Google-Identität, eine PHP-Sitzung und einen einzelnen Tab. Sie laufen nach 120 Sekunden ab und werden etwa alle 25 Sekunden verlängert. Vor dem endgültigen Speichern werden weitere Eingaben gestoppt. Erst nach bestätigtem Upload wird die Sperre freigegeben. Bei einem Wechsel auf ein lokales Board wird die gemeinsame Bearbeitung zunächst beendet; anschließend gibt es für die lokale Arbeit keine weiteren PHP-Aufrufe.

Der Server hält pro Datei einen Dateisystem-Mutex während des gesamten Speichervorgangs. Die Sperrdatei wird nicht umbenannt oder gelöscht; der zugehörige Zustand wird atomar ersetzt. Nach Ablauf, Konto-/Sitzungswechsel oder Übernahme werden alte Schreibversuche abgewiesen. Vor jedem Schreibvorgang werden die Google-Berechtigungen und der bekannte Dateistand geprüft. Die letzten Bearbeiternamen auf Notizen sind Board-Inhalt und werden mitgeteilt; das lokale Nutzerprofil und persönliche Ansichten werden nicht übernommen.

Dies ist Zusammenarbeit **nacheinander**, ohne Live-Cursor, automatisches Zusammenführen oder automatische Aktualisierung von Mitlesenden. Alle Denkbrett-Teilnehmenden müssen dieselbe Installation verwenden. Die Sperre gilt für Zugriffe über Denkbrett; Personen mit Drive-Schreibrechten können die Rohdatei außerhalb der Anwendung verändern. Die Versionsprüfung erkennt zwischenzeitliche Änderungen, ist aber keine exklusive Google-Sperre gegen externe Schreibvorgänge exakt während eines Uploads. Die `.denkbrett.json` daher ausschließlich über diese Denkbrett-Installation bearbeiten.

Bei unterbrochener Verbindung oder abgewiesenen Uploads wird ein separater lokaler Entwurf gesichert. Änderungen in einem noch offenen UML-Editor werden bei einem erkannten Sperrverlust ebenfalls in diesen Entwurf aufgenommen. Bei einem Browserabsturz sind noch nicht lokal gespeicherte Eingaben wie bei anderen lokalen Browseranwendungen möglicherweise nicht wiederherstellbar. Vor dem Verlassen bei ausstehenden Änderungen erscheint eine Rückfrage. Wird ein Schreibrecht entzogen, können bereits vorhandene lokale Kopien nicht zurückgerufen werden.

### Unklar bestätigter Upload

Vor jedem Upload schreibt der Server einen dauerhaften `pending`-Eintrag. Bricht PHP oder die Verbindung während des Uploads ab, bleibt das Board für neue Bearbeitungen gesperrt, auch nach Ablauf der normalen Bearbeitungssperre. Dadurch kann eine verspätete Antwort keinen inzwischen übernommenen Stand überschreiben.

Zur Wiederherstellung lädt der Betreiber die aktuelle Rohdatei aus Google Drive herunter. Enthält sie genau die im privaten Sperrzustand hinterlegte `saveId`, ist der vorherige Upload nachweislich fertig. Dann lässt sich die Sperre per SSH aufheben:

```sh
php server/recover.php DRIVE_DATEI_ID /privater/pfad/heruntergeladenes-board.json
```

Das Hilfsprogramm prüft Format, Koordinator und die exakte `saveId` und lehnt andere Fälle ab. Wenn die Bestätigung fehlt, die Sperre bestehen lassen und aus dem lokalen Entwurf eine **neue** geteilte Datei mit neuer Drive-ID erstellen. Eine manuelle Löschung der Sperrdateien wäre kein sicherer Wiederherstellungsweg. Bei Hosting ohne SSH den Anbieter/Betreiber einbeziehen oder den Weg über eine neue Datei verwenden.

## Lokale Entwicklung und Tests

Für normale lokale Boards bleibt `./run-local.sh` unverändert nutzbar und benötigt weiterhin nur Python 3. Für die Drive-Anbindung `./run-php.sh` verwenden und eine eigene Entwicklungs-Konfiguration über `DENKBRETT_CONFIG_FILE` angeben. `public_url` sowie OAuth-Callback müssen dann auf die lokale Adresse zeigen, beispielsweise `http://127.0.0.1:4174/`. Private Daten beispielsweise unter `/tmp/denkbrett-dev-private` ablegen; dieser temporäre Pfad ist nur für Entwicklung geeignet.

```sh
php -l drive-api.php
php -l server/Drive.php
php tests/drive.test.php
php tests/storage.test.php
node --test tests/storage-http.test.cjs
node --test tests/drive-api.test.cjs
node --test tests/drive.browser.test.cjs
node tests/board.test.cjs
```

Die PHP-Tests verwenden einen deterministischen Drive-Ersatz, inklusive zwei gleichzeitig gestarteter PHP-Prozesse. Die HTTP-Tests führen den echten PHP-Endpunkt mit echten Sessions und CSRF-Prüfung aus. Die Browserprüfungen verwenden die echte Anwendung und IndexedDB mit kontrollierten Antworten an der Google/PHP-Grenze. Eine echte Anmeldung und echte Drive-Freigaben werden erst mit den projektspezifischen Zugangsdaten bei der Abnahme geprüft.
