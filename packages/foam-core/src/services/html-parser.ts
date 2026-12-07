import { Resource, ResourceLink, ResourceParser, Section } from '../model/note';
import { Position } from '../model/position';
import { Range } from '../model/range';
import { URI } from '../model/uri';

/** Extensions read as HTML resources */
export const htmlExtensions = ['.html', '.htm'];

export function isHtmlUri(
  uri: URI,
  extensions: string[] = htmlExtensions
): boolean {
  return extensions.includes(uri.getExtension().toLocaleLowerCase());
}

/**
 * Elements whose content is not markup. Their text is never scanned for tags;
 * only `title` contributes it, as the resource title.
 */
const RAW_TEXT_ELEMENTS = ['script', 'style', 'textarea', 'title'];

/** Elements whose text, like code in markdown, holds no wikilinks */
const CODE_ELEMENTS = ['code', 'pre'];

/** Which attribute of which element holds a link Foam follows */
const LINK_ATTRIBUTES: Record<string, string> = { a: 'href', img: 'src' };

/** Same as the markdown parser's: content closes at the first `[[` or `]]` */
const WIKILINK_REGEX = /!?\[\[(?:(?!\[\[|\]\])[^\n])+\]\]/g;

/** A scheme such as `https:` or `mailto:`; a drive letter is too short to be one */
const SCHEME_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;

/** Schemes that do not point at a resource */
const IGNORED_SCHEMES = ['javascript:', 'data:'];

interface HtmlAttribute {
  name: string;
  value: string;
  /** From the name to the end of the value, quotes included */
  start: number;
  end: number;
}

interface HtmlTag {
  name: string;
  closing: boolean;
  start: number;
  end: number;
  attributes: HtmlAttribute[];
}

type HtmlToken =
  | { kind: 'tag'; tag: HtmlTag }
  | { kind: 'text'; start: number; end: number }
  /** The content of a raw text element, such as `<title>` */
  | { kind: 'raw'; element: string; start: number; end: number };

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  ndash: '–',
  mdash: '—',
  hellip: '…',
};

/** Decodes numeric references and the common named ones; leaves others as written */
export function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    (match, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        return String.fromCodePoint(parseInt(entity.slice(2), 16));
      }
      if (entity.startsWith('#')) {
        return String.fromCodePoint(parseInt(entity.slice(1), 10));
      }
      return NAMED_ENTITIES[entity] ?? match;
    }
  );
}

/** Text content as it reads: tags dropped, entities decoded, whitespace collapsed */
function toPlainText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

// Character tests by code: they run for every character of the document
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13); // space, tab to return
const isLetter = (c: number) => (c | 32) >= 97 && (c | 32) <= 122;
const isNameChar = (c: number) =>
  isLetter(c) || (c >= 48 && c <= 58) || c === 95 || c === 45; // 0-9 : _ -
/** Ends an attribute name: space, quotes, `>`, `/` or `=` */
const endsAttributeName = (c: number) =>
  isSpace(c) || c === 34 || c === 39 || c === 62 || c === 47 || c === 61;

/**
 * Reads the attributes of a start tag from `i`, just after its name, up to
 * and including the closing `>`. Returns where the tag ends and whether it
 * closed itself.
 */
function scanAttributes(
  text: string,
  i: number
): { attributes: HtmlAttribute[]; end: number } {
  const attributes: HtmlAttribute[] = [];
  const skipSpace = (from: number) => {
    while (from < text.length && isSpace(text.charCodeAt(from))) from++;
    return from;
  };
  while (i < text.length) {
    i = skipSpace(i);
    if (text[i] === '>') {
      return { attributes, end: i + 1 };
    }
    if (text[i] === '/') {
      i++;
      continue;
    }
    const nameStart = i;
    while (i < text.length && !endsAttributeName(text.charCodeAt(i))) i++;
    if (i === nameStart) {
      // A stray quote, skipped so the scan moves on
      i++;
      continue;
    }
    const name = text.slice(nameStart, i).toLowerCase();
    let j = skipSpace(i);
    if (text[j] !== '=') {
      attributes.push({ name, value: '', start: nameStart, end: i });
      continue;
    }
    j = skipSpace(j + 1);
    const quote = text[j];
    if (quote === '"' || quote === "'") {
      const close = text.indexOf(quote, j + 1);
      if (close < 0) {
        // A value never closed runs to the end of the document, as does the
        // tag, which a browser then drops: no attribute to read
        return { attributes, end: text.length };
      }
      i = close + 1;
      attributes.push({
        name,
        value: text.slice(j + 1, close),
        start: nameStart,
        end: i,
      });
    } else {
      const valueStart = j;
      while (j < text.length && !isSpace(text.charCodeAt(j)) && text[j] !== '>')
        j++;
      attributes.push({
        name,
        value: text.slice(valueStart, j),
        start: nameStart,
        end: j,
      });
      i = j;
    }
  }
  return { attributes, end: text.length };
}

/**
 * Splits HTML into tags and the text between them. Comments, doctypes and
 * processing instructions are dropped; the content of raw text elements is
 * reported as one token, never as tags.
 *
 * Not a full HTML tokenizer: it is what a link index needs, with source
 * offsets for every attribute, which general-purpose parsers do not report.
 */
function tokenize(text: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let textStart = 0;
  let i = 0;

  const flushText = (end: number) => {
    if (end > textStart) {
      tokens.push({ kind: 'text', start: textStart, end });
    }
  };

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) {
      break;
    }
    if (text.startsWith('<!--', lt)) {
      flushText(lt);
      const close = text.indexOf('-->', lt + 4);
      i = textStart = close < 0 ? text.length : close + 3;
      continue;
    }
    if (text[lt + 1] === '!' || text[lt + 1] === '?') {
      flushText(lt);
      const close = text.indexOf('>', lt);
      i = textStart = close < 0 ? text.length : close + 1;
      continue;
    }
    const closing = text[lt + 1] === '/';
    const nameStart = lt + (closing ? 2 : 1);
    if (!isLetter(text.charCodeAt(nameStart))) {
      // A `<` that opens no tag is text
      i = lt + 1;
      continue;
    }
    flushText(lt);
    let nameEnd = nameStart;
    while (nameEnd < text.length && isNameChar(text.charCodeAt(nameEnd)))
      nameEnd++;
    const name = text.slice(nameStart, nameEnd).toLowerCase();
    const { attributes, end } = scanAttributes(text, nameEnd);
    tokens.push({
      kind: 'tag',
      tag: {
        name,
        closing,
        start: lt,
        end,
        attributes: closing ? [] : attributes,
      },
    });
    i = textStart = end;

    if (!closing && RAW_TEXT_ELEMENTS.includes(name)) {
      const closeTag = new RegExp(`</${name}[\\s>]`, 'ig');
      closeTag.lastIndex = end;
      const match = closeTag.exec(text);
      const contentEnd = match ? match.index : text.length;
      tokens.push({ kind: 'raw', element: name, start: end, end: contentEnd });
      i = textStart = contentEnd;
    }
  }
  flushText(text.length);
  return tokens;
}

/** Maps source offsets to line and character positions */
function createPositionLookup(text: string) {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      lineStarts.push(i + 1);
    }
  }
  return (offset: number): Position => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return Position.create(low, offset - lineStarts[low]);
  };
}

/**
 * Parses an HTML document into a resource: its `<title>` (or first `<h1>`) as
 * title, its headings as sections, and as links the `href` of `<a>`, the
 * `src` of `<img>` and the wikilinks in its text.
 *
 * A link from HTML keeps the attribute as written as its `rawText`, e.g.
 * `href="../plan.html#ziele"`, so that it can be rewritten in place.
 */
export function createHtmlParser(): ResourceParser {
  return {
    parse: (uri: URI, text: string): Resource => {
      const positionAt = createPositionLookup(text);
      const rangeOf = (start: number, end: number) =>
        Range.createFromPosition(positionAt(start), positionAt(end));

      const resource: Resource = {
        uri,
        type: 'note',
        title: '',
        properties: { type: 'html' },
        sections: [],
        blocks: [],
        tags: [],
        aliases: [],
        links: [],
        footnotes: [],
        tasks: [],
      };

      let documentTitle = '';
      let firstH1 = '';
      let codeDepth = 0;
      const headings: Array<{
        level: number;
        id?: string;
        start: number;
        end: number;
        labelStart: number;
        labelEnd: number;
      }> = [];
      let openHeading: {
        level: number;
        id?: string;
        start: number;
        labelStart: number;
      } | null = null;

      for (const token of tokenize(text)) {
        if (token.kind === 'raw') {
          if (token.element === 'title' && !documentTitle) {
            documentTitle = toPlainText(text.slice(token.start, token.end));
          }
          continue;
        }

        if (token.kind === 'text') {
          if (codeDepth > 0) {
            continue;
          }
          const chunk = text.slice(token.start, token.end);
          for (const match of chunk.matchAll(WIKILINK_REGEX)) {
            const start = token.start + match.index!;
            resource.links.push({
              type: 'wikilink',
              rawText: match[0],
              range: rangeOf(start, start + match[0].length),
              isEmbed: match[0].startsWith('!'),
            });
          }
          continue;
        }

        const { tag } = token;
        if (CODE_ELEMENTS.includes(tag.name)) {
          codeDepth = Math.max(0, codeDepth + (tag.closing ? -1 : 1));
          continue;
        }

        const headingMatch = /^h([1-6])$/.exec(tag.name);
        if (headingMatch) {
          const level = Number(headingMatch[1]);
          if (!tag.closing) {
            openHeading = {
              level,
              id: tag.attributes.find(a => a.name === 'id')?.value,
              start: tag.start,
              labelStart: tag.end,
            };
          } else if (openHeading?.level === level) {
            headings.push({
              ...openHeading,
              end: tag.end,
              labelEnd: tag.start,
            });
            openHeading = null;
          }
          continue;
        }

        if (tag.closing) {
          continue;
        }
        const linkAttribute = LINK_ATTRIBUTES[tag.name];
        const attribute =
          linkAttribute && tag.attributes.find(a => a.name === linkAttribute);
        if (attribute) {
          const link = toResourceLink(uri, text, attribute, tag.name === 'img');
          if (link) {
            resource.links.push({
              ...link,
              range: rangeOf(attribute.start, attribute.end),
            });
          }
        }
      }

      const endOfDocument = Position.create(
        positionAt(text.length).line + 1,
        0
      );
      // A section ends where the next heading of its level or higher starts
      const sectionEnds = headings.map(() => endOfDocument);
      const open: number[] = [];
      headings.forEach((heading, index) => {
        while (
          open.length > 0 &&
          headings[open[open.length - 1]].level >= heading.level
        ) {
          sectionEnds[open.pop()!] = positionAt(heading.start);
        }
        open.push(index);
      });
      headings.forEach((heading, index) => {
        const label = toPlainText(
          text.slice(heading.labelStart, heading.labelEnd)
        );
        if (!label) {
          return;
        }
        if (heading.level === 1 && !firstH1) {
          firstH1 = label;
        }
        const section: Section = {
          label,
          level: heading.level,
          range: Range.createFromPosition(
            positionAt(heading.start),
            sectionEnds[index]
          ),
          headingRange: rangeOf(heading.start, heading.end),
          labelRange: rangeOf(heading.labelStart, heading.labelEnd),
        };
        if (heading.id) {
          section.id = heading.id;
        }
        resource.sections.push(section);
      });

      resource.title = documentTitle || firstH1 || uri.getName();
      return resource;
    },
  };
}

/**
 * The link an attribute holds, without its range. Null for a link Foam does
 * not follow: an empty one, one to a section of the same document (as markdown
 * leaves those out too), or one to script or inline data.
 */
function toResourceLink(
  uri: URI,
  text: string,
  attribute: HtmlAttribute,
  isEmbed: boolean
): Omit<ResourceLink, 'range'> | null {
  const value = decodeHtmlEntities(attribute.value.trim());
  if (!value || value.startsWith('#') || value.startsWith('?')) {
    return null;
  }
  const lowerValue = value.toLowerCase();
  if (IGNORED_SCHEMES.some(scheme => lowerValue.startsWith(scheme))) {
    return null;
  }
  const rawText = text.slice(attribute.start, attribute.end);
  if (SCHEME_REGEX.test(value) || value.startsWith('//')) {
    return { type: 'external', rawText, isEmbed, definition: value };
  }
  // Not `uri.resolve`, which would give `page` the extension of `page.html`
  const { path } = URI.parse(value, 'file');
  const target = path.startsWith('/')
    ? path
    : uri.getDirectory().joinPath(path).path;
  if (target === uri.path) {
    return null;
  }
  return { type: 'link', rawText, isEmbed };
}

/**
 * Parses HTML files with the HTML parser and everything else with `markdown`,
 * so that code handed one parser for every document reads both.
 */
export function createHtmlAwareParser(
  markdown: ResourceParser,
  html: ResourceParser = createHtmlParser(),
  extensions: string[] = htmlExtensions
): ResourceParser {
  return {
    parse: (uri: URI, text: string) =>
      isHtmlUri(uri, extensions)
        ? html.parse(uri, text)
        : markdown.parse(uri, text),
  };
}
