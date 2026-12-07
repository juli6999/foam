/* @unit-ready */
import * as vscode from 'vscode';
import { createTestWorkspace } from '../../../test/test-utils';
import {
  cleanWorkspace,
  closeEditors,
  createFile,
  showInEditor,
} from '../../../test/test-utils-vscode';
import { NavigationProvider } from './navigation-provider';
import { updateDiagnostics } from '../lint/wikilink-diagnostics';
import {
  createHtmlAwareParser,
  createMarkdownParser,
  FoamGraph,
  FoamTags,
} from '@foam/core';

describe('Navigation in HTML documents', () => {
  const parser = createHtmlAwareParser(createMarkdownParser([]));

  beforeAll(async () => {
    await cleanWorkspace();
  });

  afterAll(async () => {
    await cleanWorkspace();
  });

  beforeEach(async () => {
    await closeEditors();
  });

  const setup = async (html: string) => {
    const plan = await createFile('# Plan\n\n## Ziele\n\nText\n', [
      'html-nav',
      'plan.md',
    ]);
    const page = await createFile(html, ['html-nav', 'page.html']);
    const ws = createTestWorkspace()
      .set(parser.parse(plan.uri, plan.content))
      .set(parser.parse(page.uri, page.content));
    const provider = new NavigationProvider(
      ws,
      FoamGraph.fromWorkspace(ws),
      parser,
      FoamTags.fromWorkspace(ws)
    );
    const { doc } = await showInEditor(page.uri);
    return { plan, page, ws, provider, doc };
  };

  it('goes to the note a wikilink in an HTML document names', async () => {
    const { plan, provider, doc } = await setup('<p>See [[plan]]</p>');
    expect(doc.languageId).toEqual('html');

    const definitions = await provider.provideDefinition(
      doc,
      new vscode.Position(0, 10)
    );

    expect(definitions[0].targetUri.path).toEqual(plan.uri.path);
  });

  it('goes to the section an href names', async () => {
    const { plan, provider, doc } = await setup(
      '<a href="plan.md#ziele">Ziele</a>'
    );

    const definitions = await provider.provideDefinition(
      doc,
      new vscode.Position(0, 10)
    );

    expect(definitions[0].targetUri.path).toEqual(plan.uri.path);
    expect(definitions[0].targetSelectionRange.start.line).toEqual(2);
  });

  it('reports link problems in HTML documents', async () => {
    const { ws, doc } = await setup('<p>[[plan#Nowhere]]</p>');
    const collection = vscode.languages.createDiagnosticCollection('test');

    updateDiagnostics(ws, parser, doc, collection);

    expect(collection.get(doc.uri)?.length).toEqual(1);
    collection.dispose();
  });
});
