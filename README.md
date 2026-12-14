# Denkbrett

![Screenshot Denkbrett](docs/Denkbrett.png)

**Denkbrett ist ein datenschutzoptimiertes Whiteboard für den Browser.** Boards, Einstellungen und dein Anzeigename bleiben lokal im Browser gespeichert. Die Anwendung funktioniert direkt als lokale Datei und auf einem statischen Webserver – ohne Backend, Benutzerkonto, Installation oder Build-Schritt. Die Oberfläche ist auf Deutsch.

**Gleichzeitiges Bearbeiten eines Boards durch mehrere Personen gehört nicht zu den Zielen des Denkbrett-Projekts.** Vielleicht wird diese Funktion irgendwann in einem eigenen Branch umgesetzt. Derzeit könnt ihr nacheinander zusammenarbeiten: Eine Person bearbeitet ein Board, exportiert es als JSON-Datei und gibt diese an die nächste Person weiter. Diese importiert die Datei und setzt die Bearbeitung fort. Eine automatische Synchronisierung oder Zusammenführung paralleler Bearbeitungsstände gibt es nicht.

## Datenschutz und lokale Datenhaltung

- Boards, Einstellungen und der Anzeigename werden in der lokalen Browserdatenbank IndexedDB gespeichert. Auf Wunsch sichert der automatische JSON-Export alle Boards zusätzlich in einem selbst gewählten Verzeichnis.
- Denkbrett lädt nur seine statischen Anwendungsdateien und sendet keine Boardinhalte an einen Server. Es gibt keine Backend-Aufrufe, Cloud-Anbindung oder Analyseübertragung.
- Auch auf einem Webserver bleiben die Boards im jeweiligen Browser. Andere Personen erhalten durch den Aufruf derselben Webadresse keinen Zugriff auf deine Boards.
- Bilder werden lokal eingebunden und beim JSON-Export in die exportierte Datei aufgenommen.
- Die Content Security Policy unterbindet Netzwerkverbindungen über Schnittstellen wie `fetch`, XMLHttpRequest und WebSocket.

Der lokale Speicher gehört zum verwendeten Browserprofil und zum Speicherort beziehungsweise zur Webadresse der Anwendung. Wenn du Browserdaten löschst, einen anderen Browser verwendest oder die Anwendung verschiebst, können gespeicherte Boards dort nicht mehr verfügbar sein. Sichere wichtige Boards regelmäßig durch einen JSON-Export. Ein Export enthält die Boardinhalte, eingebundene Bilder und gegebenenfalls auf Haftnotizen gespeicherte Bearbeiternamen; teile ihn entsprechend bewusst.

## Funktionen

- **Zeichenfläche:** Frei zoomen und den sichtbaren Ausschnitt verschieben, auch mit Leertaste + Ziehen.
- **Miniübersicht:** Boardinhalte und aktuellen Ausschnitt überblicken und die Ansicht gezielt verschieben. Die Übersicht lässt sich ausblenden.
- **Punktraster:** Orientierung beim Platzieren von Objekten, optional ausblendbar. Das Einrasten am Raster lässt sich unabhängig davon aktivieren.
- **Haftnotizen:** Gedanken festhalten, mit Tags versehen und optional den letzten Bearbeiternamen anzeigen. Tags und Bearbeiterlabel verändern den Textbereich nicht.
- **Text und Formen:** Beschriftungen, geometrische Formen und Diagrammelemente frei gestalten.
- **Freihandzeichnen:** Mit Stift, Marker und Radierer skizzieren und hervorheben.
- **Linien und Pfeile:** Objekte verbinden. Angedockte Verbindungen folgen den Objekten beim Verschieben.
- **Objektbearbeitung:** Einzelne oder mehrere Objekte auswählen, verschieben, skalieren, drehen, duplizieren, ausrichten und anordnen.
- **Gruppen und Ebenen:** Objekte gemeinsam bewegen, ihre Stapelreihenfolge ändern und Inhalte strukturieren.
- **Frames:** Inhalte räumlich zusammenfassen und verwalten. Beim Zeichnen oder Skalieren mit gedrückter Alt-Taste bleibt das Seitenverhältnis bei 16:9.
- **Präsentationen:** Anhand von Frames durch ein Board führen.
- **Wireframes:** Bearbeitbare Komponenten für Oberflächenentwürfe verwenden.
- **Diagrammvorlagen:** Mindmaps, Flussdiagramme, Organigramme, technische Architekturen und Prozessmodelle erstellen.
- **UML-Editor:** Klassen-, Anwendungsfall-, Sequenz-, Aktivitäts-, Zustands- und Komponentendiagramme entwerfen.
- **Tabellen:** Inhalte in Zeilen und Spalten organisieren, Zellen bearbeiten und Spaltenbreiten anpassen. Zeilenhöhen passen sich dem Inhalt an.
- **Aufgabenkarten:** Aufgaben mit Status, Fälligkeitsdatum und einem ausfüllbaren Feld „Verantwortlich:“ festhalten.
- **Kanban-Boards:** Aufgaben in Spalten organisieren und ihren Fortschritt verfolgen.
- **Zeitpläne:** Aufgaben und Meilensteine entlang einer Zeitleiste planen.
- **Bilder:** PNG- und JPG/JPEG-Dateien bis 2 MB pro Bild lokal einbinden – per Dateiauswahl, Ziehen und Ablegen oder Zwischenablage. Format- und Größenlimits gelten auch für Bilder in importierten JSON-Boards.
- **Boardverwaltung:** Mehrere lokale Boards anlegen, benennen und wechseln.
- **Automatisches Speichern:** Änderungen lokal im Browser sichern. Der Speicherstatus zeigt laufende Speichervorgänge, erfolgreiche Speicherung und Fehler an.
- **Rückgängig und Wiederholen:** Bearbeitungsschritte zurücknehmen oder erneut anwenden.
- **JSON-Import und -Export:** Boards einschließlich eingebundener Bilder sichern, übertragen und zur sequenziellen Bearbeitung weitergeben.
- **Automatischer JSON-Export:** Alle Boards bei Änderungen in einem wählbaren Verzeichnis sichern; für jeden Kalendertag entsteht eine eigene JSON-Datei.
- **PNG-Export:** Ganze Boards oder einzelne Frames einschließlich ihrer sichtbaren Objekte lokal als Bild speichern. Der Export enthält keine Raster- oder Auswahlmarkierungen. Boardexporte erhalten einen weißen Hintergrund mit etwas Rand; Frameexporte umfassen den Frame-Ausschnitt einschließlich untergeordneter Frames, Gruppen und Bilder. Zoom und Bildschirmauflösung verändern den Export nicht.
- **Starthilfe und Beispielboard:** Beim ersten Start entsteht ein Beispielboard. Leere Boards zeigen eine kurze Anleitung und bieten das Einfügen eines Beispiels an. Die Starthilfe verschwindet mit dem ersten Objekt.
- **Tastenkürzel:** Häufige Aktionen und Werkzeuge per Tastatur bedienen, etwa W für Wireframes oder Leertaste + Ziehen zum Verschieben der Ansicht.

Der PNG-Export öffnet direkt den nativen Speicherdialog, sofern der Browser die dafür nötige Schnittstelle unterstützt. Dessen Fenstertitel wird vom Browser vorgegeben; „Frame als PNG speichern“ beziehungsweise „Board als PNG speichern“ erscheint als Dateitypbezeichnung. In anderen Browsern wird die PNG-Datei über die übliche Downloadfunktion gespeichert; ob dabei ein Speicherdialog erscheint, hängt von den Browsereinstellungen ab. Zusätzliche Exportdialoge gibt es nicht. Sehr große Exporte werden automatisch auf eine browsergeeignete Bildgröße verkleinert.

Dokumenten-, Folien-, Weblink- und Dateianhangsobjekte werden nicht mehr unterstützt oder angezeigt. Ältere JSON-Boards mit solchen Objekten können nicht importiert werden.

## Automatische JSON-Sicherung

Öffne das Nutzermenü rechts oben und wähle unter **Automatischer JSON-Export** über **Verzeichnis wählen …** einen Zielordner. Die Sicherung wird damit eingeschaltet und erstellt sofort eine Datei mit allen Boards, eingebundenen Bildern und gespeicherten Bearbeiternamen. Den Ordner kannst du dort ändern; über den Schalter lässt sich der automatische Export ausschalten.

Änderungen werden nach einer kurzen Schreibpause von 350 ms gesichert. Auch das Anlegen, Importieren, Umbenennen, Duplizieren und Löschen von Boards aktualisiert die Sicherung. Pro lokalem Kalendertag wird `denkbrett-boards-JJJJ-MM-TT.json` geschrieben: Die heutige Datei wird aktualisiert, Dateien früherer Tage bleiben erhalten. Die Dateien verwenden das bestehende JSON-Format und können über **Importieren** wieder eingelesen werden.

Die Sicherung läuft, solange Denkbrett geöffnet ist. Ein Tageswechsel erstellt auch ohne Bearbeitung eine neue Datei. Nach dem Wiederöffnen oder Aufwecken wird die Sicherung fortgesetzt; für Tage mit geschlossener Anwendung werden keine Dateien nachträglich erzeugt. Warte vor dem Schließen im Nutzermenü auf **Zuletzt gesichert**.

Der Ordnerzugriff nutzt die [File System Access API](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access), beispielsweise in Chrome oder Edge. Öffne Denkbrett als lokale Datei, über HTTPS oder auf localhost. Browser ohne diese Schnittstelle zeigen einen Hinweis; der manuelle JSON-Export steht weiterhin zur Verfügung. Zielordner und Aktivierung werden in diesem Browser gespeichert. Falls der Browser nach einem Neustart die Schreibfreigabe erneut benötigt, klicke im Nutzermenü auf **Ordnerzugriff erlauben**. Bei Schreibfehlern pausiert die Sicherung und zeigt den Grund an; **Erneut versuchen** setzt sie mit dem aktuellen Boardstand fort. Denkbrett überträgt dabei keine Daten an einen Server.

**Firefox:** Firefox unterstützt die für die Ordnerauswahl benötigte Methode [`showDirectoryPicker()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) nicht. Auch HTTPS oder localhost schalten diese Funktion in Firefox nicht frei. Das Nutzermenü zeigt deshalb einen Hinweis und **Alle Boards als JSON herunterladen** statt nicht bedienbarer Steuerelemente für die automatische Ordnersicherung. Der manuelle Download enthält ebenfalls alle Boards und Bilder; seinen Speicherort bestimmt Firefox beziehungsweise der Speicherdialog. Eine automatische Sicherung in einen frei gewählten Ordner lässt sich in Firefox mit einer reinen Webseite nicht umsetzen.

## Sequenziell zusammenarbeiten

1. Bearbeite dein Board und exportiere es als JSON-Datei mit dem aktuellen Boardstand und den eingebundenen Bildern.
2. Gib die exportierte Datei über einen selbst gewählten Weg an die nächste Person weiter.
3. Die nächste Person importiert die Datei in ihr eigenes Denkbrett. Dabei entsteht eine eigenständige lokale Kopie.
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

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE). Copyright (c) 2026 Sven Sorgenfrey.
