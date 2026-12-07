import { URI } from '../model/uri';
import { Range } from '../model/range';
import { Resource } from '../model/note';
import {
  createHtmlAwareParser,
  createHtmlParser,
  decodeHtmlEntities,
} from './html-parser';
import { createMarkdownParser } from './markdown-parser';

const parser = createHtmlParser();
const parse = (text: string, path = '/workspace/notes/page.html') =>
  parser.parse(URI.file(path), text);

describe('HTML parser', () => {
  describe('title', () => {
    it('takes the title element', () => {
      const resource = parse(
        '<html><head><title>Projekt &amp; Plan</title></head><body><h1>Other</h1></body></html>'
      );
      expect(resource.title).toEqual('Projekt & Plan');
    });

    it('falls back to the first h1', () => {
      const resource = parse('<h2>Zweitens</h2><h1>Der <em>Plan</em></h1>');
      expect(resource.title).toEqual('Der Plan');
    });

    it('falls back to the file name', () => {
      expect(parse('<p>no heading</p>').title).toEqual('page');
    });
  });

  it('is a note of type html', () => {
    const resource = parse('<p>x</p>');
    expect(resource.type).toEqual('note');
    expect(resource.properties.type).toEqual('html');
  });

  describe('links', () => {
    it('reads the href of anchors as links, with the attribute as raw text', () => {
      const resource = parse(
        '<p>See <a href="../plan.html#ziele">plan</a></p>'
      );
      expect(resource.links).toEqual([
        {
          type: 'link',
          rawText: 'href="../plan.html#ziele"',
          range: Range.create(0, 10, 0, 35),
          isEmbed: false,
        },
      ]);
    });

    it('reads unquoted and single-quoted values', () => {
      const resource = parse("<a href=one.html>1</a><a href='two.html'>2</a>");
      expect(resource.links.map(l => l.rawText)).toEqual([
        'href=one.html',
        "href='two.html'",
      ]);
    });

    it('reads the src of images as embeds', () => {
      const resource = parse('<img alt="x" src="img/chart.png">');
      expect(resource.links).toEqual([
        expect.objectContaining({
          type: 'link',
          rawText: 'src="img/chart.png"',
          isEmbed: true,
        }),
      ]);
    });

    it('reports links with a scheme as external', () => {
      const resource = parse(
        '<a href="https://example.com/x">x</a><a href="mailto:a@b.c">m</a>'
      );
      expect(resource.links.map(l => [l.type, l.definition])).toEqual([
        ['external', 'https://example.com/x'],
        ['external', 'mailto:a@b.c'],
      ]);
    });

    it('leaves out links to the same document, scripts and inline data', () => {
      const resource = parse(
        '<a href="#top">t</a><a href="javascript:void(0)">j</a><img src="data:image/png;base64,AA"><a href="page.html">self</a><a>none</a>'
      );
      expect(resource.links).toEqual([]);
    });

    it('ignores the attributes of other elements', () => {
      const resource = parse(
        '<link rel="stylesheet" href="style.css"><script src="app.js"></script><div href="x.html"></div>'
      );
      expect(resource.links).toEqual([]);
    });

    it('reads wikilinks and embeds in text, with their range', () => {
      const resource = parse(
        '<p>\n  Siehe [[ziele]] und ![[budget.html]]\n</p>'
      );
      expect(resource.links).toEqual([
        {
          type: 'wikilink',
          rawText: '[[ziele]]',
          range: Range.create(1, 8, 1, 17),
          isEmbed: false,
        },
        {
          type: 'wikilink',
          rawText: '![[budget.html]]',
          range: Range.create(1, 22, 1, 38),
          isEmbed: true,
        },
      ]);
    });

    it('does not read wikilinks in attributes, comments, scripts, styles or code', () => {
      const resource = parse(
        [
          '<p title="[[a]]">x</p>',
          '<!-- [[b]] -->',
          '<script>const s = "[[c]]"; if (a < b) {}</script>',
          '<style>/* [[d]] */</style>',
          '<pre><code>[[e]]</code></pre>',
          '<p>[[f]]</p>',
        ].join('\n')
      );
      expect(resource.links.map(l => l.rawText)).toEqual(['[[f]]']);
    });

    it('does not read tags inside scripts', () => {
      const resource = parse(
        '<script>document.write("<a href=\'x.html\'>")</script><a href="y.html">y</a>'
      );
      expect(resource.links.map(l => l.rawText)).toEqual(['href="y.html"']);
    });

    it('keeps reading after a > inside a quoted attribute', () => {
      const resource = parse('<a title="a > b" href="x.html">x</a> [[y]]');
      expect(resource.links.map(l => l.rawText)).toEqual([
        'href="x.html"',
        '[[y]]',
      ]);
    });

    it('treats a < that opens no tag as text', () => {
      const resource = parse('<p>1 < 2 [[x]]</p>');
      expect(resource.links.map(l => l.rawText)).toEqual(['[[x]]']);
    });

    it('keeps a link to a file named like the document without its extension', () => {
      const resource = parse('<a href="page">p</a>');
      expect(resource.links.map(l => l.rawText)).toEqual(['href="page"']);
    });

    it('reads no link from an attribute whose quote is never closed', () => {
      const resource = parse('<a href="x.html>x</a>\n<p>[[y]]</p>');
      expect(resource.links).toEqual([]);
    });
  });

  describe('sections', () => {
    it('reads headings as sections up to the next heading of the same or a higher level', () => {
      const resource = parse(
        [
          '<h1>Plan</h1>', // 0
          '<h2 id="ziele">Ziele</h2>', // 1
          '<p>text</p>', // 2
          '<h3>Unterziel</h3>', // 3
          '<h2>Budget</h2>', // 4
          '<p>end</p>', // 5
        ].join('\n')
      );
      expect(
        resource.sections.map(s => [s.label, s.level, s.range, s.id])
      ).toEqual([
        ['Plan', 1, Range.create(0, 0, 6, 0), undefined],
        ['Ziele', 2, Range.create(1, 0, 4, 0), 'ziele'],
        ['Unterziel', 3, Range.create(3, 0, 4, 0), undefined],
        ['Budget', 2, Range.create(4, 0, 6, 0), undefined],
      ]);
    });

    it('records the range of the heading and of its content', () => {
      const [section] = parse('<h2 class="x">Ziele</h2>').sections;
      expect(section.headingRange).toEqual(Range.create(0, 0, 0, 24));
      expect(section.labelRange).toEqual(Range.create(0, 14, 0, 19));
    });

    it('finds a section by its id, its label or its slug', () => {
      const resource = parse('<h2 id="goals">Unsere Ziele</h2>');
      expect(Resource.findSection(resource, 'goals')?.label).toEqual(
        'Unsere Ziele'
      );
      expect(Resource.findSection(resource, 'Unsere Ziele')).toBeTruthy();
      expect(Resource.findSection(resource, 'unsere-ziele')).toBeTruthy();
    });

    it('skips empty headings', () => {
      expect(parse('<h2> </h2>').sections).toEqual([]);
    });
  });
});

describe('decodeHtmlEntities', () => {
  it('decodes named and numeric references and leaves unknown ones', () => {
    expect(decodeHtmlEntities('&Uuml;ber &#228; &#xE4; &unknown;')).toEqual(
      'Über ä ä &unknown;'
    );
  });
});

describe('createHtmlAwareParser', () => {
  it('parses HTML files as HTML and other files as markdown', () => {
    const parser = createHtmlAwareParser(createMarkdownParser());
    const html = parser.parse(URI.file('/a.HTML'), '<h1>[[x]]</h1>');
    const md = parser.parse(URI.file('/a.md'), '# Title\n[[x]]');
    expect(html.properties.type).toEqual('html');
    expect(md.title).toEqual('Title');
    expect(md.properties.type).toBeUndefined();
  });
});
