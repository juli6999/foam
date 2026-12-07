# AGENTS.md – Planungsprojekt mit Foam (Markdown + HTML)

Diese Datei gehört in die Wurzel eines Planungsprojekts. Sie sagt Coding-Agenten (Claude Code, Codex, Cursor, …), wie das Projekt aufgebaut ist und wie sie es mit Foam bearbeiten, ohne Links zu zerbrechen.

## Was das Projekt ist

Ein Ordner voller Notizen, die über Links einen Wissensgraphen bilden. Foam indexiert zwei Arten von Notizen:

- **Markdown** (`.md`): Ziele, Meilensteine, Entscheidungen, Risiken, Protokolle.
- **HTML** (`.html`, `.htm`): Berichte, Übersichten, Zeitpläne, alles mit Layout.

Beide sind gleichwertige Knoten im Graphen und verlinken sich gegenseitig. Es gibt keine Datenbank: Der Graph ergibt sich bei jedem Aufruf aus den Dateien.

## Ordnerstruktur

Lege neue Dateien in den passenden Ordner. Gibt es einen Ordner noch nicht, lege ihn nach diesem Schema an:

```
index.md                 Einstieg: Ziel des Projekts, Links auf alles Wichtige
ziele/                   ein Ziel pro Datei            type: ziel
meilensteine/            ein Meilenstein pro Datei     type: meilenstein
entscheidungen/          eine Entscheidung pro Datei   type: entscheidung
risiken/                 ein Risiko pro Datei          type: risiko
protokolle/              Besprechungen, JJJJ-MM-TT-thema.md
berichte/                HTML-Berichte und -Übersichten
assets/                  Bilder und Anhänge
```

Markdown-Notizen beginnen mit Frontmatter. `type` bestimmt die Farbe im Graphen, die anderen Felder lassen sich durchsuchen:

```markdown
---
type: meilenstein
status: offen # offen | in-arbeit | erledigt | verworfen
owner: anna
due: 2027-03-31
---

# M1 – Prototyp abgenommen
```

HTML-Dateien haben automatisch den Typ `html`.

## Wie verlinkt wird

| Von → nach            | Schreibweise                                                          |
| --------------------- | --------------------------------------------------------------------- |
| Markdown → Markdown   | `[[meilenstein-m1]]`, `[[meilenstein-m1#Abnahme]]`                    |
| Markdown → HTML       | `[[status-2027-01.html]]`, `[[status-2027-01.html#risiken]]`          |
| HTML → Markdown/HTML  | `<a href="../ziele/umsatz.md#messgroesse">…</a>`                      |
| HTML → Notiz per Name | `[[meilenstein-m1]]` direkt im Text                                   |
| HTML → Ordner         | `<a href="../meilensteine/">…</a>` (zeigt auf `index.md` darin)       |
| Abschnitt einbetten   | `![[status-2027-01.html#risiken]]` (Markdown)                         |
| Bilder                | `![[chart.png]]` (Markdown), `<img src="../assets/chart.png">` (HTML) |

Regeln:

1. **Ein Link auf HTML braucht die Endung.** `[[status]]` findet nur `status.md`, eine `status.html` erreicht man nur mit `[[status.html]]`.
2. **In Markdown immer Wikilinks verwenden, keine `[text](pfad.md)`-Links.** Wikilinks schreibt Foam beim Verschieben überall um. Markdown-Links passen weder CLI noch MCP-Server an, VS Code nur auf Markdown-Dateien und Bilder, nicht auf HTML.
3. **In HTML gelten `href` (bei `<a>`) und `src` (bei `<img>`) als Links**, außerdem `[[wikilinks]]` im Fließtext. In `<script>`, `<style>`, `<code>`, `<pre>`, Kommentaren und anderen Attributen erkennt Foam keine Wikilinks.
4. **Jede HTML-Überschrift bekommt eine `id`, und Links auf HTML-Abschnitte nennen diese `id`:** `<h2 id="risiken">Offene Risiken</h2>`, verlinkt als `#risiken`. Nur die `id` funktioniert auch im Browser, und beim Umbenennen der Überschrift bleibt ein solcher Link unverändert gültig. Links über Text oder Slug (`#Offene Risiken`, `#offene-risiken`) löst Foam zwar auf, ein Browser aber nicht.
5. **Überschriften enthalten nur Text**, kein `<em>`, `<a>` o. Ä. `foam rename section` ersetzt den ganzen Inhalt der Überschrift durch den neuen Text, als reinen Text: Markup darin geht verloren, `<` und `&` im neuen Namen vermeiden.
6. **Dateinamen aus Kleinbuchstaben, Ziffern und Bindestrichen** (`status-2027-01.html`). Leerzeichen, `#`, `?`, `%` und `&` muss man in `href` kodieren, und `#` trennt in Wikilinks den Abschnitt ab.
7. **Ein Link auf eine Notiz, die es noch nicht gibt, ist erlaubt.** Foam führt ihn als Platzhalter. Im Planungsprojekt heißt das: Ein Platzhalter ist ein offener Punkt.
8. Der Titel einer HTML-Datei kommt aus `<title>`, sonst aus dem ersten `<h1>`. Setze immer ein `<title>`.

## Werkzeuge

### Foam-CLI

Der Fork ist (noch) nicht veröffentlicht. Einmalig bauen:

```bash
cd <pfad-zum-foam-fork> && yarn && yarn build
alias foam="node <pfad-zum-foam-fork>/packages/foam-cli/out/index.js"
export FOAM_WORKSPACE=<pfad-zum-planungsprojekt>   # oder im Projektordner arbeiten
```

Die globalen Optionen (`--workspace`, `--format json`) stehen **hinter** dem Befehl: `foam list notes --format json`.

| Zweck                          | Befehl                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Alle Notizen                   | `foam list notes`                                                                                              |
| Offene Punkte (fehlende Ziele) | `foam list placeholders`                                                                                       |
| Notizen ohne eingehende Links  | `foam list orphans`                                                                                            |
| Notizen ohne ausgehende Links  | `foam list deadends`                                                                                           |
| Links einer Notiz              | `foam links meilenstein-m1` / `foam links status-2027-01.html`                                                 |
| Gliederung                     | `foam outline status-2027-01.html`                                                                             |
| Suche nach Eigenschaft         | `foam search --property status=offen`, `--property type=html`                                                  |
| Volltextsuche                  | `foam grep "Abnahme"`                                                                                          |
| Neue Notiz                     | `foam note create --title "M2 – Pilot" --dir meilensteine --property type=meilenstein --property status=offen` |
| Verschieben/umbenennen         | `foam note move berichte/status.html --to berichte/2027/status-2027-01.html`                                   |
| Abschnitt umbenennen           | `foam rename section status-2027-01.html "Risiken" "Offene Risiken"`                                           |
| Formale Prüfung (nur Markdown) | `foam lint`                                                                                                    |
| Graph als JSON                 | `foam graph`                                                                                                   |

### MCP-Server

`foam mcp` startet einen MCP-Server über stdio. Ohne Zusatzoption ist er nur lesend. `--allow-writes` schaltet Schreibwerkzeuge frei. Werkzeuge sind unter anderem `list_resources`, `get_resource`, `read_resource`, `get_connections`, `get_outline`, `get_placeholders`, `get_orphans`, `get_deadends`, `search_by_property`, `search_resources`, `traverse_graph` sowie mit Schreibrechten `create_resource`, `update_resource`, `move_resource` und `delete_resource`. `move_resource` schreibt die Links genauso um wie `foam note move`. `delete_resource` verschiebt die Datei nach `.foam/trash`; Links auf sie werden zu Platzhaltern, also vorher `get_connections` prüfen.

### VS Code

Die Extension aus dem Fork entsteht im Fork mit `yarn package:fork` als `dist/foam-vscode-html-….vsix` und wird mit `code --install-extension <datei>.vsix` installiert (die offizielle Foam-Extension vorher deinstallieren). Damit stehen Graph (`Foam: Show Graph`), Backlinks-Panel und Link-Vervollständigung in Markdown- und HTML-Dateien zur Verfügung. Umbenennen und Verschieben im Explorer schreibt Links ebenfalls um.

## Arbeitsregeln

1. **Dateien nie mit `mv`, `git mv` oder durch Löschen und Neuanlegen verschieben.** Immer `foam note move` (oder `move_resource`, oder den VS-Code-Explorer) verwenden. Nur dann werden Wikilinks, `href`/`src`-Links auf die Datei und die relativen Links in einer verschobenen HTML-Datei angepasst.
2. **Vor dem Ändern oder Löschen einer Notiz ihre Links ansehen:** `foam links <id>`. Wer eine Notiz löscht oder umbaut, muss wissen, wer auf sie zeigt, und diese Links anpassen.
3. **Nach jeder Änderung prüfen:**
   ```bash
   foam list placeholders   # neue Einträge = neue offene Punkte oder Tippfehler in Links
   foam list orphans        # neue Notiz ohne eingehenden Link? Von index.md oder einer Übersicht aus verlinken
   foam lint                # Markdown-Formalien
   ```
   Ein neuer Platzhalter, der kein beabsichtigter offener Punkt ist, ist ein kaputter Link. Korrigiere ihn.
4. **Jede neue Notiz wird von mindestens einer bestehenden aus verlinkt**, meist von `index.md` oder der passenden Übersicht.
5. **Status ändert sich im Frontmatter**, nicht durch Verschieben in andere Ordner. Erledigte Meilensteine bleiben, wo sie sind.
6. **HTML-Berichte von Hand oder per Skript erzeugen, Links aber immer relativ setzen** (`../ziele/x.md`), nicht absolut zum Dateisystem (`/home/...`). Ein Link mit führendem `/` zählt ab der Projektwurzel.
7. **Abschnitte umbenennen mit `foam rename section`**, damit Links über Text oder Slug mitziehen. Links über die `id` bleiben, wie sie sind.
8. Keine neuen Ordner oder Frontmatter-Felder erfinden, wenn es passende gibt. Neue Felder in dieser Datei ergänzen.

## Typische Aufgaben

**Neuen Meilenstein anlegen**

```bash
foam note create --title "M3 – Rollout" --dir meilensteine --property type=meilenstein --property status=offen --property due=2027-06-30
```

Inhalt ergänzen, abhängige Ziele als `[[ziel-...]]` verlinken und den Meilenstein von `index.md` aus verlinken.

**Statusbericht als HTML erstellen**
`berichte/status-JJJJ-MM.html` mit `<title>`, Überschriften mit `id` und relativen Links per `href` auf die Meilensteine und Risiken (`../meilensteine/m1-prototyp.md`). Danach `foam links status-JJJJ-MM.html --outgoing` prüfen: Jedes Ziel muss aufgelöst sein und darf nicht als Platzhalter erscheinen.

**Offene Punkte zusammenstellen**

```bash
foam list placeholders --format json
foam search --property status=offen --format json
```

**Abhängigkeiten eines Ziels verstehen**

```bash
foam links ziel-umsatz            # direkt
```

Für mehrere Ebenen per MCP `traverse_graph`.
