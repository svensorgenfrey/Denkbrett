> Historisches Ausgangskonzept. Der aktuelle Funktionsumfang und die Bedienung von Denkbrett stehen in [README.md](../README.md).

# Konzept: Lokale Whiteboard-Webanwendung

## 1. Ziel und Leitidee

Die Anwendung bietet ein persönliches, lokal gespeichertes Whiteboard mit mehreren Boards und einer großen, frei navigierbaren Arbeitsfläche. Sie übernimmt vertraute Whiteboard-Grundfunktionen wie Karten, Formen, Beschriftungen, Ebenen und eine Wireframe-Bibliothek. Die erste Version funktioniert ohne Konto, Server oder Netzwerkverbindung. Daten bleiben im Browserprofil und können als Datei gesichert und auf einem anderen Browser wieder importiert werden.

Das Produkt orientiert sich an etablierten digitalen Whiteboards, verwendet aber eine eigene Oberfläche und ein eigenes Erscheinungsbild.

## 2. Ziele und Abgrenzung

### Ziele der ersten Version

- Mehrere Boards anlegen, umbenennen, duplizieren und löschen.
- Auf einer gerasterten Arbeitsfläche frei zoomen und navigieren.
- Klebezettel, Grundformen und Wireframe-Elemente platzieren, bearbeiten und ordnen.
- Änderungen automatisch in der IndexedDB des Browsers sichern.
- Boards als JSON-Datei exportieren und aus einer Datei importieren.
- Die Kernfunktionen mit Maus, Tastatur und Touchpad bedienen.

### Später möglich, hier ausdrücklich nicht enthalten

- Gemeinsame Bearbeitung durch mehrere Personen, Benutzerkonten und Rechteverwaltung.
- Server-Synchronisierung, Einladungen, Kommentare und Präsenzanzeigen.
- Versionsgeschichte und Wiederherstellung älterer Stände.
- Cloud-Backup oder geräteübergreifende automatische Synchronisierung.

Die Datenstruktur soll spätere Synchronisierung nicht unnötig erschweren: Boards und Elemente erhalten stabile IDs und Änderungszeitpunkte. Ein Synchronisierungsprotokoll wird in der ersten Version jedoch nicht gebaut.

## 3. Informationsarchitektur und Oberfläche

Die Oberfläche besteht aus drei Bereichen:

1. **Boardübersicht:** Liste oder Kacheln aller lokalen Boards mit Name, letzter Änderung sowie Aktionen zum Erstellen, Duplizieren, Importieren und Löschen.
2. **Arbeitsbereich:** Vollflächiger Canvas mit Raster, Auswahlrahmen, Zoom- und Positionsanzeige sowie einer kompakten Werkzeugleiste.
3. **Eigenschaften und Bibliothek:** Kontextleiste für das ausgewählte Objekt; ein aufklappbarer Bereich für Formen, Farben und Wireframe-Bausteine.

Die Oberfläche soll die Arbeitsfläche in den Mittelpunkt stellen. Eigenschaften werden nur angezeigt, wenn sie gebraucht werden. Auf kleinen Bildschirmen öffnen Bibliothek und Eigenschaften als einblendbare Leisten.

## 4. Canvas und Navigation

Die Arbeitsfläche ist praktisch unbegrenzt: Es gibt keine feste Seitengröße. Jedes Objekt wird in einem gemeinsamen Weltkoordinatensystem gespeichert. Die Ansicht wird durch einen Versatz (Pan) und einen Zoomfaktor beschrieben. Ein Raster wird relativ zu dieser Ansicht gerendert und bleibt beim Verschieben und Zoomen ausgerichtet.

### Navigation und Auswahl

- Ziehen auf leerer Fläche verschiebt die Ansicht; alternativ kann die Leertaste als temporäres Verschiebe-Werkzeug dienen.
- Mausrad oder Trackpad-Geste zoomt. Der Zoom erfolgt möglichst um die Cursorposition, damit der betrachtete Inhalt an Ort und Stelle bleibt.
- Klick wählt ein Objekt; Umschalt-Klick ergänzt oder entfernt es aus der Auswahl.
- Ziehen auf leerer Fläche kann einen Auswahlrahmen für mehrere Objekte aufziehen.
- Ausgewählte Objekte lassen sich gemeinsam verschieben, duplizieren und löschen.
- Escape hebt die Auswahl auf. Rückgängig/Wiederholen und Tastaturkürzel sind für häufige Aktionen vorgesehen.

Rasterabstand und Rasterdarstellung sind zunächst feste, gut lesbare Voreinstellungen. Das Raster ist eine Orientierungshilfe und wird nicht als großes Hintergrundbild gespeichert.

## 5. Objekte und Gestaltung

### Klebezettel und Formen

Unterstützt werden quadratische und querformatige Klebezettel sowie Quadrate, Rechtecke, Kreise, Ovale und regelmäßige Vielecke. Vielecke erhalten eine konfigurierbare Seitenzahl. Alle Objekte können positioniert, in der Größe verändert, dupliziert und gelöscht werden.

Jedes Objekt kann einen optionalen Text enthalten. Für Text gibt es eine wählbare Schriftgröße sowie horizontale Ausrichtung (links, mittig, rechts) und vertikale Ausrichtung (oben, mittig, unten). Der Text wird innerhalb der Objektfläche umbrochen. Bei Größenänderungen bleibt er an den Ausrichtungsregeln des Objekts orientiert.

### Farbpalette

Die Standardpalette enthält sechs Farbfamilien mit je drei Abstufungen: Grau, Gelb, Orange, Rot, Grün und Blau. Damit gibt es 18 auswählbare Flächenfarben. Neue Objekte erhalten standardmäßig ein mittleres Grau; für Klebezettel kann die Voreinstellung Gelb angeboten werden. Die gewählte Farbe ist zugleich in der Eigenschaftenleiste und auf dem Objekt erkennbar.

Farbe, Textgröße und Ausrichtung können für mehrere ausgewählte Objekte gemeinsam gesetzt werden, sofern die Eigenschaft auf alle Auswahlobjekte anwendbar ist.

### Reihenfolge und Gruppen

Die Zeichenreihenfolge ist pro Board eindeutig. Für ausgewählte Objekte stehen vier Aktionen zur Verfügung: eine Ebene nach vorne, eine Ebene nach hinten, ganz nach vorne und ganz nach hinten. Mehrfachauswahl behält dabei die interne Reihenfolge bei.

Objekte lassen sich gruppieren und wieder entgruppieren. Gruppen können gemeinsam verschoben und skaliert werden. Einzelne Bestandteile bleiben nach dem Öffnen der Gruppe auswählbar und bearbeitbar. Diese Gruppierung ist besonders für Wireframes wichtig.

## 6. Wireframe-Bibliothek

Die Bibliothek enthält vorgefertigte UI-Bausteine, die sich auf den Canvas ziehen lassen. Bausteine sind aus normalen Formen und Texten zusammengesetzte Gruppen; nach dem Einfügen können sie skaliert, beschriftet, farblich angepasst und in ihre Einzelteile zerlegt werden.

Vorgesehene Kategorien und Elemente:

- **Grundlayout:** Browserfenster, App-Fenster, Kopfzeile, Seitenleiste, Fußzeile, Inhaltsbereich, Kartenraster.
- **Navigation:** Navigationsleiste, Tab-Leiste, Breadcrumbs, Pagination, Menü und Dropdown.
- **Eingabe:** Textfeld, Suchfeld, Passwortfeld, Textbereich, Checkbox, Radio-Button, Toggle, Auswahlfeld, Datumsfeld und Datei-Upload.
- **Aktionen:** Primär- und Sekundärbutton, Icon-Button, Floating Action Button und Aktionsmenü.
- **Inhalt:** Bildplatzhalter, Avatar, Überschrift, Absatz, Liste, Badge, Hinweis, leere Ansicht und Trennlinie.
- **Daten und Status:** Tabellenzeile und Tabelle, Fortschrittsanzeige, Ladeindikator, Statusmeldung, Toast und Dialog.
- **Mobile Muster:** Smartphone-Rahmen, Bottom Navigation, mobile Kopfzeile und Kartenliste.

Jeder Bibliothekseintrag hat einen Namen, eine Vorschau, eine Kategorie und eine deklarative Vorlage mit relativen Positionen. Die Vorlage wird beim Einfügen in eigenständige Canvas-Objekte umgewandelt; dadurch bleiben Bausteine auch ohne externe Bibliothek bearbeitbar. Eine Suche und Kategorienfilter helfen beim Auffinden.

## 7. Boardverwaltung und Dateiaustausch

Ein Board hat mindestens eine stabile ID, einen Namen, Erstellungs- und Änderungszeitpunkt, eine Liste von Objekten und eine optionale Ansichtseinstellung für den letzten Zoom und Ausschnitt. Beim Öffnen wird die gespeicherte Ansicht wiederhergestellt.

- **Erstellen:** leeres Board mit einem Standardnamen.
- **Umbenennen und Duplizieren:** direkt in der Boardübersicht.
- **Löschen:** mit klarer Bestätigung; dauerhaft lokal entfernt.
- **Export:** ein Board oder optional alle Boards als versionierte JSON-Datei. Ein Einzelboard-Export enthält Metadaten und sämtliche Objekte und Gruppen.
- **Import:** JSON-Datei auswählen, Format und Pflichtfelder validieren, IDs bei Namenskonflikten neu vergeben und das Board mit einem eindeutigen Namen hinzufügen. Fehlerhafte Dateien werden mit verständlichem Grund abgelehnt, ohne vorhandene Boards zu verändern.

Das JSON-Format erhält eine Schema-Version. Importer können spätere Migrationen ergänzen, falls sich das Datenmodell weiterentwickelt. Exportdateien enthalten keine ausführbaren Inhalte.

## 8. Technischer Entwurf

### Darstellung

Der Canvas wird als interaktive Zeichenfläche mit getrennten Darstellungsebenen umgesetzt: Raster, Objekte und Interaktionshilfen wie Auswahlrahmen und Größen-Griffe. Eine Canvas- oder SVG-basierte Darstellung ist gegenüber vielen frei positionierten DOM-Elementen zu bevorzugen, sobald die Objektzahl steigt. Für Textbearbeitung kann das ausgewählte Objekt temporär ein HTML-Texteingabefeld verwenden.

Die Canvas-Ansicht und die gespeicherten Boarddaten bleiben getrennt: Pan und Zoom verändern nur die Ansicht, nicht die Objektkoordinaten. Ein zentrales Auswahl- und Transformationsmodell sorgt dafür, dass Maus, Tastatur und Touchpad dieselben Bearbeitungsaktionen auslösen.

### Lokale Speicherung

IndexedDB ist die dauerhafte Datenquelle im Browser. Als logische Stores sind `boards` für Board-Metadaten und `boardContents` für die Inhalte eines Boards vorgesehen. Große Boards können dadurch unabhängig von der Boardübersicht geladen werden. Einstellungen wie zuletzt verwendetes Board und Rasterpräferenz können in einem kleinen separaten Store liegen.

Änderungen werden zuerst im Arbeitsspeicher ausgeführt und kurz danach gesammelt in IndexedDB geschrieben (debounced Autosave). Sichtbarer Speicherstatus zeigt „Speichert…“, „Gespeichert“ oder einen Fehler mit Möglichkeit zum erneuten Speichern. Beim Verlassen der Seite wird zusätzlich versucht, ausstehende Änderungen abzuschließen; darauf allein darf die Speicherung nicht beruhen.

### Datenmodell (vereinfacht)

```text
Board
  id, name, createdAt, updatedAt, schemaVersion
  view: { x, y, zoom }
  elements: Element[]

Element
  id, type, x, y, width, height, rotation, zIndex
  fillColor, text, textStyle, groupId

textStyle
  fontSize, horizontalAlign, verticalAlign
```

`type` unterscheidet Haftnotiz, geometrische Form und Wireframe-Grundelement. Für Vielecke kommen Seitenzahl und gegebenenfalls eine Geometrievorlage hinzu. Gruppenreferenzen erlauben gemeinsames Bearbeiten; Bibliotheksvorlagen selbst liegen als statische, versionierte Anwendungskonfiguration vor und müssen nicht für jedes Board dupliziert werden.

## 9. Qualitätsanforderungen

- **Lokal und offline:** Nach dem Laden funktionieren Erstellen, Bearbeiten und Speichern ohne Serververbindung.
- **Robustheit:** Speicherfehler werden angezeigt; Import wird vor dem Schreiben vollständig geprüft.
- **Bedienbarkeit:** Wichtige Werkzeuge sind per Tastatur erreichbar und haben verständliche Beschriftungen. Auswahlzustände sind nicht nur durch Farbe erkennbar.
- **Lesbarkeit:** Text bleibt bei normalem Zoom gut bearbeitbar; die Ansicht bietet eine Funktion zum Einpassen aller Inhalte.
- **Leistung:** Bei großen Boards werden Rendering, Auswahl und Speichern so organisiert, dass Gesten flüssig bleiben. Die erste Version legt eine Zielgröße für die unterstützte Objektzahl anhand der Implementierung fest.
- **Datenschutz:** Kein Konto, keine Analyseübertragung und keine Cloud-Speicherung in der ersten Version. Die Nutzenden sind darauf hinzuweisen, dass Browserdaten durch das Löschen von Website-Daten verloren gehen können; Export dient als Sicherung.

## 10. Umsetzung in Etappen

1. **Grundgerüst:** Boardübersicht, Canvas-Koordinaten, Raster, Pan, Zoom, Auswahl und IndexedDB-Grundspeicherung.
2. **Kernobjekte:** Klebezettel und Formen, Textbearbeitung, 18 Farben, Größenänderung, Ebenenaktionen, Mehrfachauswahl, Duplizieren sowie Rückgängig/Wiederholen.
3. **Boardverwaltung:** Umbenennen, duplizieren, löschen, Autosave-Status und versionierter JSON-Import/-Export.
4. **Wireframes:** Gruppenmodell, Bibliothekskategorien, Vorschauen, Suche und erste vollständige UI-Bausteine.
5. **Politur:** Tastaturbedienung, Touchpad-Verhalten, Fehlerzustände, Einpassen der Inhalte, Performance-Optimierung und visuelle Überarbeitung.

## 11. Abnahmekriterien für die erste nutzbare Version

- Zwei oder mehr Boards können angelegt werden; ein Boardwechsel zeigt jeweils den richtigen Inhalt.
- Der Canvas lässt sich in beide Richtungen verschieben und stufenlos zoomen; das Raster bleibt am Weltkoordinatensystem ausgerichtet.
- Klebezettel, Quadrate, Rechtecke, Kreise, Ovale und Vielecke können erstellt, beschriftet, eingefärbt, ausgerichtet und in ihrer Größe verändert werden.
- Objekte lassen sich einzeln und gruppiert in allen vier Ebenenrichtungen anordnen.
- Wireframe-Bausteine können eingefügt, skaliert, beschriftet und in Bestandteile zerlegt werden.
- Nach Neuladen des Browsers sind gespeicherte Boards wieder vorhanden.
- Ein exportiertes Board kann importiert werden; ein fehlerhafter Import verändert keine bereits vorhandenen Boards.
- Ein sichtbarer Hinweis erklärt, dass die Daten lokal im Browser gespeichert werden und regelmäßig exportiert werden sollten.
