# Denkbrett

**Denkbrett ist ein datenschutzoptimiertes Whiteboard für den Browser.** Boards, Einstellungen und dein Anzeigename bleiben lokal im Browser gespeichert. Die Anwendung funktioniert direkt als lokale Datei und auf einem statischen Webserver – ohne Backend, Benutzerkonto, Installation oder Build-Schritt. Die Oberfläche ist auf Deutsch.

**Zusammenarbeit ist ausschließlich sequenziell über das Teilen exportierter Boards möglich.** Eine Person bearbeitet ein Board, exportiert es als JSON-Datei und gibt diese an die nächste Person weiter. Diese importiert die Datei und bearbeitet den übernommenen Stand. Es gibt keine automatische Synchronisierung, gemeinsame Live-Sitzung oder automatische Zusammenführung verschiedener Bearbeitungsstände.

## Datenschutz und lokale Datenhaltung

- Boards, Einstellungen und der Anzeigename werden ausschließlich in der lokalen Browserdatenbank IndexedDB gespeichert.
- Denkbrett lädt nur seine statischen Anwendungsdateien und sendet keine Boardinhalte an einen Server. Es gibt keine Backend-Aufrufe, Cloud-Anbindung oder Analyseübertragung.
- Auch auf einem Webserver bleiben die Boards im jeweiligen Browser. Andere Personen erhalten durch den Aufruf derselben Webadresse keinen Zugriff auf deine Boards.
- Bilder und angehängte Dateien werden lokal eingebunden und beim JSON-Export in die exportierte Datei aufgenommen.
- Web- und Videoadressen erscheinen als Linkkarten. Externe Player und Vorschauen werden nicht geladen. Erst wenn du einen Link öffnest, wird die externe Website in einem eigenen Tab aufgerufen.
- Die Content Security Policy unterbindet Netzwerkverbindungen über Schnittstellen wie `fetch`, XMLHttpRequest und WebSocket.

Der lokale Speicher gehört zum verwendeten Browserprofil und zum Speicherort beziehungsweise zur Webadresse der Anwendung. Wenn du Browserdaten löschst, einen anderen Browser verwendest oder die Anwendung verschiebst, können gespeicherte Boards dort nicht mehr verfügbar sein. Sichere wichtige Boards regelmäßig durch einen JSON-Export. Ein Export enthält die Boardinhalte, eingebundene Medien und gegebenenfalls auf Haftnotizen gespeicherte Bearbeiternamen; teile ihn entsprechend bewusst.

## Funktionen

- Zeichenfläche mit Zoom, Verschieben, optionalem Einrasten am Raster und Präsentationen anhand von Frames. Halte die Leertaste gedrückt und ziehe, um den Ausschnitt zu verschieben. Mit Umschalt-Klick oder einem Auswahlrechteck wählst du mehrere Objekte aus.
- Die **Miniübersicht** rechts unten lässt sich ein- und ausblenden. Sie zeigt die Boardinhalte und den aktuellen Ausschnitt. Ein Klick in die Karte verschiebt die Ansicht dorthin, ohne den Zoom zu ändern.
- Haftnotizen, Text, Formen, Freihandzeichnungen, Marker, Linien und Pfeile. Verbindungen können an Objekten andocken und folgen deren Bewegung. Haftnotizen unterstützen Tags links unten und die optionale Anzeige des letzten Bearbeiternamens rechts oben. Beide Labels liegen über dem Inhalt und verändern weder dessen Position noch den verfügbaren Textbereich.
- Objekte verschieben, skalieren, drehen, duplizieren, ausrichten und anordnen; Ebenen und Frame-Inhalte verwalten. Gruppen lassen sich als Einheit bewegen und in der Stapelreihenfolge ändern. Zum Bearbeiten einzelner Gruppeninhalte löst du die Gruppe auf.
- Bearbeitbare Wireframe-Komponenten, Diagrammvorlagen und ein eigener UML-Editor für Klassen-, Anwendungsfall-, Sequenz-, Aktivitäts-, Zustands- und Komponentendiagramme.
- Tabellen, Kanban-Boards, Aufgaben, Zeitpläne, Dokumente und Folien sowie Bilder, PDF-Anhänge und Web-/Videolinks. Dokumente und Folien sind Boardobjekte, keine Office-Dateien.
- Mehrere Boards, automatisches lokales Speichern, Rückgängig/Wiederholen sowie JSON-Import und -Export einschließlich eingebundener Medien. Einzelne Mediendateien dürfen höchstens 8 MB groß sein. Der Speicherstatus zeigt laufende Speichervorgänge, erfolgreiche Speicherung und Fehler an; auf sehr schmalen Bildschirmen als farbiger Punkt mit Tooltip.
- Leere Boards zeigen eine kurze Starthilfe einschließlich **Leertaste + Ziehen**. Mit **Beispiel platzieren** fügst du ein Beispiel direkt in das leere Board ein; der Boardname bleibt erhalten. Die Starthilfe verschwindet beim ersten Objekt und erscheint wieder, wenn das Board vollständig geleert wird.
- Links oben stehen **Denkbrett**, der aktuelle Boardname und ein ungefülltes Dreieck nach unten. Ein Klick auf Appname, Boardname oder Dreieck öffnet die Boardübersicht.
- Im Boardmenü **…** bearbeitest du den Boardnamen per Klick auf den Titel. Das Punktraster lässt sich ausblenden; das Einrasten am Raster ist unabhängig davon einstellbar. Unter **Aktionen** kannst du ein leeres Board erstellen, die Tastenkürzel öffnen oder **Board als PNG speichern** wählen. Der Board-Export umfasst alle sichtbaren Inhalte auf weißem Hintergrund mit etwas Rand, einschließlich Objekten außerhalb von Frames.
- Halte beim Zeichnen oder Skalieren eines Frames **Alt** gedrückt, um ein festes Seitenverhältnis von **16:9** zu verwenden.
- Beim ersten Start wird automatisch ein Board namens **Beispielboard** angelegt.
- Frames einschließlich ihrer sichtbaren Objekte lokal als PNG speichern: Frame auswählen und im schwebenden Objektmenü **Frame als PNG speichern** wählen. Der Export enthält den Frame-Ausschnitt einschließlich untergeordneter Frames, Gruppen und eingebundener Bilder, ohne Raster oder Auswahlmarkierungen. Zoom und Bildschirmauflösung verändern den Export nicht.

Der PNG-Export öffnet direkt den nativen Speicherdialog, sofern der Browser die dafür nötige Schnittstelle unterstützt. Dessen Fenstertitel wird vom Browser vorgegeben; „Frame als PNG speichern“ beziehungsweise „Board als PNG speichern“ erscheint als Dateitypbezeichnung. In anderen Browsern wird die PNG-Datei über die übliche Downloadfunktion gespeichert; ob dabei ein Speicherdialog erscheint, hängt von den Browsereinstellungen ab. Zusätzliche Exportdialoge gibt es nicht. Sehr große Exporte werden automatisch auf eine browsergeeignete Bildgröße verkleinert.

## Sequenziell zusammenarbeiten

1. Bearbeite dein Board und wähle **Exportieren**. Du erhältst eine JSON-Datei mit dem aktuellen Boardstand und den eingebundenen Medien.
2. Gib die exportierte Datei über einen selbst gewählten Weg an die nächste Person weiter.
3. Die nächste Person öffnet ihr eigenes Denkbrett und wählt in der Boardübersicht **Importieren**. Der Import erstellt eine eigenständige lokale Kopie.
4. Nach der Bearbeitung exportiert diese Person den neuen Stand und gibt ihn für die nächste Bearbeitungsrunde weiter.

Stimmt ab, wer den aktuellen Stand bearbeitet, und verwendet für die nächste Runde jeweils den zuletzt weitergegebenen Export. Parallel bearbeitete Kopien werden nicht automatisch zusammengeführt. Ein Frame-Direktlink verweist nur auf ein bereits im selben Browserprofil gespeichertes Board; er überträgt keine Inhalte an andere Personen.

## Lokal ohne Webserver öffnen

Lasse die Anwendungsdateien zusammen in ihrem Ordner und öffne `index.html` direkt in einem aktuellen Browser, zum Beispiel per Doppelklick. Dafür sind weder eine Internetverbindung noch ein laufender Webserver erforderlich.

Um Boards zwischen Browsern, Geräten oder einer lokalen und einer gehosteten Installation zu übertragen, verwende JSON-Export und -Import. Bereits im Browser gespeicherte Boards mit einer früheren Drive-Verknüpfung werden als gewöhnliche lokale Boards weitergeführt. Ihre lokal vorhandenen Inhalte und IDs bleiben erhalten.

## Auf einem Webserver bereitstellen

Lade folgende Dateien und den Ordner `assets/` in ein Verzeichnis auf einem statischen Webserver:

- `index.html`
- `styles.css` und `canvasboard.css`
- `app.js`, `user-profile.js`, `board-tools.js`, `wireframe-library.js` und `uml-editor.js`
- `assets/`

Unterverzeichnisse werden unterstützt. PHP, eine serverseitige Datenbank und API-Zugangsdaten sind nicht erforderlich. Der Webserver liefert nur die Anwendungsdateien aus; Boardinhalte werden nicht hochgeladen.

Entferne beim Aktualisieren einer bisherigen Installation auch die alten Dateien `google-drive.js`, `drive-api.php`, `datenschutz.html`, `nutzungsbedingungen.html`, `legal.css` sowie den gesamten Ordner `server/` vom Webserver. Sie gehören nicht mehr zu Denkbrett.

Optional kannst du mit Python 3 einen lokalen statischen Webserver starten:

```sh
./run-local.sh
```

Öffne anschließend [http://127.0.0.1:4174](http://127.0.0.1:4174). Über die Umgebungsvariable `PORT` kannst du einen anderen Port festlegen.

## Prüfungen

Die Modelltests benötigen Node.js. Für die Browserprüfungen sind zusätzlich Playwright und Chromium erforderlich. Mit `CHROMIUM_PATH` kannst du eine vorhandene Chromium-Installation auswählen.

```sh
node tests/board.test.cjs
node --test tests/*.browser.test.cjs
```

Die Prüfungen für den lokalen Betrieb decken das direkte Öffnen per `file://`, statisches Hosting in einem Unterverzeichnis, Speichern und Neuladen, JSON-Import und -Export sowie die Übernahme bisheriger Drive-Boards als lokale Boards ab. Dabei wird auch geprüft, dass ausschließlich statische Anwendungsdateien geladen und keine Backend-Anfragen gesendet werden.
