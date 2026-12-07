import { Resource, ResourceLink, ResourceParser } from '../model/note';
import { URI } from '../model/uri';
import { FoamWorkspace } from '../model/workspace';
import { ResourceProvider } from '../model/provider';
import { isSome } from '../utils';
import { IDataStore } from './datastore';
import { createHtmlParser, htmlExtensions, isHtmlUri } from './html-parser';
import { resolveResourceLink } from './markdown-provider';
import { getOffset } from './text-edit';

/**
 * Reads HTML files as notes, so that they take part in the graph, backlinks
 * and link maintenance like markdown notes do.
 */
export class HtmlResourceProvider implements ResourceProvider {
  constructor(
    private readonly dataStore: IDataStore,
    private readonly parser: ResourceParser = createHtmlParser(),
    public readonly extensions: string[] = htmlExtensions,
    private readonly directoryMode: 'disabled' | 'resolve' = 'resolve'
  ) {}

  supports(uri: URI) {
    return isHtmlUri(uri, this.extensions);
  }

  /**
   * The HTML as written, or the section the fragment names, from its heading
   * to the next. Markdown renders HTML, so previews and embeds show it as a page.
   */
  async readAsMarkdown(uri: URI): Promise<string | null> {
    const content = await this.dataStore.read(uri);
    if (!isSome(content) || !uri.fragment) {
      return content;
    }
    const section = Resource.findSection(
      this.parser.parse(uri, content),
      uri.fragment
    );
    if (!section) {
      return content;
    }
    return content
      .slice(
        getOffset(content, section.range.start),
        getOffset(content, section.range.end)
      )
      .trimEnd();
  }

  async fetch(uri: URI) {
    const content = await this.dataStore.read(uri);
    return isSome(content) ? this.parser.parse(uri, content) : null;
  }

  resolveLink(
    workspace: FoamWorkspace,
    resource: Resource,
    link: ResourceLink
  ): URI {
    return resolveResourceLink(workspace, resource, link, this.directoryMode);
  }

  dispose() {}
}
