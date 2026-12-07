import { FoamGraph } from '../model/graph';
import { URI } from '../model/uri';
import {
  createNoteFromHtml,
  createNoteFromMarkdown,
  createTestWorkspace,
  InMemoryDataStore,
} from '../../test/test-utils';
import { HtmlResourceProvider } from './html-provider';
import { MarkdownLink } from './markdown-link';

const root = URI.file('/workspace');

describe('HtmlResourceProvider', () => {
  it('supports HTML files in any case of extension', () => {
    const provider = new HtmlResourceProvider(new InMemoryDataStore());
    expect(provider.supports(root.joinPath('a.html'))).toBe(true);
    expect(provider.supports(root.joinPath('a.HTM'))).toBe(true);
    expect(provider.supports(root.joinPath('a.md'))).toBe(false);
  });

  it('reads a resource from the data store', async () => {
    const store = new InMemoryDataStore();
    const uri = root.joinPath('plan.html');
    await store.write(uri, '<title>Plan</title><a href="ziele.md">z</a>');
    const resource = await new HtmlResourceProvider(store).fetch(uri);
    expect(resource?.title).toEqual('Plan');
    expect(resource?.links).toHaveLength(1);
  });

  it('reads the lines of the section a fragment names', async () => {
    const store = new InMemoryDataStore();
    const uri = root.joinPath('plan.html');
    await store.write(
      uri,
      [
        '<h1>Plan</h1>',
        '<h2 id="ziele">Ziele</h2>',
        '<p>Z</p>',
        '<h2>B</h2>',
      ].join('\n')
    );
    const provider = new HtmlResourceProvider(store);
    expect(
      await provider.readAsMarkdown(uri.with({ fragment: 'ziele' }))
    ).toEqual('<h2 id="ziele">Ziele</h2>\n<p>Z</p>');
  });

  it('reads a section of a document written on one line', async () => {
    const store = new InMemoryDataStore();
    const uri = root.joinPath('plan.html');
    await store.write(uri, '<h2 id="a">A</h2><p>x</p><h2>B</h2><p>y</p>');
    const provider = new HtmlResourceProvider(store);
    expect(await provider.readAsMarkdown(uri.with({ fragment: 'a' }))).toEqual(
      '<h2 id="a">A</h2><p>x</p>'
    );
  });

  describe('link resolution', () => {
    const setup = () => {
      const workspace = createTestWorkspace([root]);
      const page = createNoteFromHtml(
        '/workspace/docs/page.html',
        [
          '<a href="../plan.md#ziele">plan</a>',
          '<a href="other%20page.html">other</a>',
          '<a href="/docs/missing.html">missing</a>',
          '<img src="img/chart.png">',
          '<a href="https://example.com">ext</a>',
          '<p>[[plan]] [[other page.html]]</p>',
        ].join('\n'),
        root
      );
      const plan = createNoteFromMarkdown(
        '/workspace/plan.md',
        '# Plan\n## Ziele\nSee [the page](docs/page.html)',
        root
      );
      const other = createNoteFromHtml(
        '/workspace/docs/other page.html',
        '<p>x</p>',
        root
      );
      [page, plan, other].forEach(r => workspace.set(r));
      return { workspace, page, plan, other };
    };

    it('resolves relative, encoded and root-relative paths, and wikilinks', () => {
      const { workspace, page, plan, other } = setup();
      const targets = page.links.map(l => workspace.resolveLink(page, l));
      expect(targets.map(t => t.toString())).toEqual([
        plan.uri.with({ fragment: 'ziele' }).toString(),
        other.uri.toString(),
        URI.placeholder('/workspace/docs/missing.html').toString(),
        URI.placeholder('/workspace/docs/img/chart.png').toString(),
        'https://example.com',
        plan.uri.toString(),
        other.uri.toString(),
      ]);
    });

    it('resolves a target written with character references', () => {
      const workspace = createTestWorkspace([root]);
      const page = createNoteFromHtml(
        '/workspace/page.html',
        '<a href="Tom&amp;Jerry.html">x</a>',
        root
      );
      const target = createNoteFromHtml('/workspace/Tom&Jerry.html', '', root);
      [page, target].forEach(r => workspace.set(r));
      expect(workspace.resolveLink(page, page.links[0])).toEqual(target.uri);
    });

    it('connects HTML and markdown both ways in the graph', () => {
      const { workspace, page, plan } = setup();
      const graph = FoamGraph.fromWorkspace(workspace);
      expect(graph.getBacklinks(plan.uri).map(c => c.source)).toEqual([
        page.uri,
        page.uri,
      ]);
      expect(graph.getBacklinks(page.uri).map(c => c.source)).toEqual([
        plan.uri,
      ]);
    });
  });
});

describe('MarkdownLink with HTML attribute links', () => {
  const linkIn = (html: string) =>
    createNoteFromHtml('/workspace/page.html', html).links[0];

  it('analyzes target and section of an attribute', () => {
    const link = linkIn('<a href="../plan.html?v=2#ziele">x</a>');
    expect(MarkdownLink.isHtmlAttribute(link)).toBe(true);
    expect(MarkdownLink.analyzeLink(link)).toEqual({
      target: '../plan.html',
      section: 'ziele',
      blockId: '',
      alias: '',
    });
  });

  it('does not count markdown links as HTML attributes', () => {
    const link = createNoteFromMarkdown('/a.md', '[x](b.md)').links[0];
    expect(MarkdownLink.isHtmlAttribute(link)).toBe(false);
  });

  it('finds the range of the section', () => {
    const link = linkIn('<a href="plan.html#ziele">x</a>');
    expect(MarkdownLink.getSectionRange(link)).toEqual({
      start: { line: 0, character: 19 },
      end: { line: 0, character: 24 },
    });
  });

  it('rewrites target and section, keeping quotes and query', () => {
    const link = linkIn("<a href='plan.html?v=2#ziele'>x</a>");
    expect(
      MarkdownLink.createUpdateLinkEdit(link, { target: '../neu/plan b.html' })
        .newText
    ).toEqual("href='../neu/plan%20b.html?v=2#ziele'");
    expect(
      MarkdownLink.createUpdateLinkEdit(link, { section: 'budget' }).newText
    ).toEqual("href='plan.html?v=2#budget'");
  });

  it('quotes an unquoted value only when it must', () => {
    const link = linkIn('<img src=a.png>');
    expect(
      MarkdownLink.createUpdateLinkEdit(link, { target: 'b.png' }).newText
    ).toEqual('src=b.png');
    expect(
      MarkdownLink.createUpdateLinkEdit(link, { target: "it's.png" }).newText
    ).toEqual('src="it\'s.png"');
  });

  it('encodes the characters a new target cannot hold as written', () => {
    const link = linkIn('<a href="plan.html#ziele">x</a>');
    const rewrite = (target: string) =>
      MarkdownLink.createUpdateLinkEdit(link, { target }).newText;
    expect(rewrite('C#.html')).toEqual('href="C%23.html#ziele"');
    expect(rewrite('100%? b.html')).toEqual('href="100%25%3F%20b.html#ziele"');
    expect(rewrite('Tom&Jerry.html')).toEqual(
      'href="Tom&amp;Jerry.html#ziele"'
    );
    expect(rewrite('say "hi".html')).toEqual(
      'href="say%20&quot;hi&quot;.html#ziele"'
    );
  });

  it('keeps a target and section that do not change as written', () => {
    const link = linkIn('<a href="Tom&amp;Jerry.html#a%20b">x</a>');
    expect(
      MarkdownLink.createUpdateLinkEdit(link, { alias: 'ignored' }).newText
    ).toEqual('href="Tom&amp;Jerry.html#a%20b"');
  });

  it('refuses to turn an attribute into a wikilink', () => {
    const link = linkIn('<a href="plan.html">x</a>');
    expect(() =>
      MarkdownLink.createUpdateLinkEdit(link, { type: 'wikilink' })
    ).toThrow();
  });
});
