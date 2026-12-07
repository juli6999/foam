# HTML Notes

Foam reads `.html` and `.htm` files as notes. They show up in the graph, in backlinks and in link completion, and their links are kept up to date like those of Markdown notes.

## Linking from HTML

Foam follows three kinds of links in an HTML file:

```html
<!-- a link to a note or section -->
<a href="../roadmap.md#milestones">Roadmap</a>
<!-- an embedded image -->
<img src="images/timeline.png" />
<!-- a wikilink in the text -->
<p>Owner: see [[team]]</p>
```

Wikilinks inside `<script>`, `<style>`, `<code>`, `<pre>`, comments and attribute values are left alone. Links to web pages (`https://…`, `mailto:…`) are external links.

## Linking to HTML

Write the extension, as for attachments:

```markdown
See the [[status-report.html]] or the [[status-report.html#risks]] section.
```

`[[status-report]]` without the extension finds `status-report.md` only, so a Markdown note and an HTML page can share a name.

Standard links work too: `[report](reports/status-report.html#risks)`.

## Title and sections

The title of an HTML note is its `<title>`, or else its first `<h1>`, or else its file name.

Each heading `<h1>`–`<h6>` is a section. A link can name a section by its text, its slug or its `id`:

```html
<h2 id="risks">Open risks</h2>
```

`#risks`, `#open-risks` and `#Open risks` all point at this heading.

## Renaming and moving

When you rename or move a file, Foam rewrites:

- wikilinks pointing at it, in Markdown and HTML,
- `href` and `src` attributes pointing at it, keeping their `#section`,
- the relative links inside an HTML file you move.

Standard Markdown links are left to VS Code (`markdown.updateLinksOnFileMove.enabled`). VS Code updates them only for the files `markdown.updateLinksOnFileMove.include` lists, which leaves out HTML by default. To keep `[report](status-report.html)` working when the page moves, add HTML to the default list:

```json
"markdown.updateLinksOnFileMove.include": [
  "**/*.{md,mkd,mdwn,mdown,markdown,markdn,mdtxt,mdtext,workbook}",
  "**/*.{jpg,jpe,jpeg,png,bmp,gif,ico,webp,avif,tiff,svg,mp4}",
  "**/*.{html,htm}"
]
```

## Turning it off

To keep HTML files out of Foam, exclude them:

```json
"foam.files.exclude": ["**/*.html", "**/*.htm"]
```

To keep Foam's editor features out of HTML files but still index them, set `"foam.supportedLanguages": ["markdown"]`.
