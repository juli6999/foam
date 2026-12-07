import { FoamGraph } from '../model/graph';
import { Resource, ResourceLink } from '../model/note';
import { URI } from '../model/uri';
import { FoamWorkspace } from '../model/workspace';
import { MarkdownLink } from './markdown-link';
import { WorkspaceTextEdit } from './text-edit';
import { isPathWithin, relativeTo } from '../utils/path';

/**
 * Builds a future-state workspace reflecting the given renames.
 * Old URIs are removed and new URIs are added, so that getIdentifier correctly
 * disambiguates renamed files against each other and against the rest of the workspace.
 */
function buildFutureWorkspace(
  workspace: FoamWorkspace,
  renames: Array<{ oldResource: Resource; newUri: URI }>
): FoamWorkspace {
  const future = new FoamWorkspace(workspace.roots, workspace.defaultExtension);
  for (const resource of workspace.list()) {
    future.set(resource);
  }
  for (const { oldResource, newUri } of renames) {
    future.delete(oldResource.uri);
    future.set({ ...oldResource, uri: newUri });
  }
  return future;
}

/**
 * `getDirectoryIdentifier` normalizes paths to lowercase for case-insensitive
 * matching, so its return value is always lowercase. This helper restores
 * the correct casing by matching the identifier's segments against the actual
 * path segments of the directory URI.
 *
 * Example: lowerId='folderb', dirPath='/folderB' → 'folderB'
 * Example: lowerId='parent/folderb', dirPath='/parent/folderB' → 'parent/folderB'
 */
function toCorrectCase(lowerId: string, dirUri: URI): string {
  const idSegments = lowerId.split('/');
  const pathSegments = dirUri.path.split('/').filter(Boolean);
  return pathSegments.slice(-idSegments.length).join('/');
}

/**
 * The edit pointing an HTML attribute link, from a file that will be at
 * `sourceUri`, at a file that will be at `targetUri`. A root-relative link
 * stays root-relative, a link to a directory one to its directory. Undefined
 * when the link would not change.
 */
function computeHtmlLinkEdit(
  workspace: FoamWorkspace,
  link: ResourceLink,
  sourceUri: URI,
  targetUri: URI
) {
  const { target } = MarkdownLink.analyzeLink(link);
  const toDirectory =
    target.endsWith('/') && workspace.isDirectoryIndexFile(targetUri);
  const targetPath = toDirectory
    ? targetUri.getDirectory().path
    : targetUri.path;
  const root = target.startsWith('/')
    ? workspace.roots.find(r => isPathWithin(targetPath, r.path))
    : undefined;
  let newTarget = root
    ? '/' + relativeTo(targetPath, root.path)
    : relativeTo(targetPath, sourceUri.getDirectory().path);
  if (toDirectory) {
    newTarget = newTarget.replace(/\/?$/, '/');
  }
  if (!root && newTarget === '/') {
    // The source's own directory
    newTarget = './';
  } else if (target.startsWith('./') && !newTarget.startsWith('../')) {
    newTarget = './' + newTarget;
  }
  const edit = MarkdownLink.createUpdateLinkEdit(link, { target: newTarget });
  return edit.newText === link.rawText ? undefined : edit;
}

/**
 * Core computation: given a list of (oldResource → newUri) pairs, computes
 * all link edits needed in files that link to those resources: wikilinks
 * anywhere, and HTML attribute links, also those of the moved files
 * themselves. Markdown links are left to VS Code, which updates them.
 *
 * Uses a future-state workspace for identifier computation, so that:
 * - Files being renamed don't compete with their own old paths.
 * - Files within the same batch (e.g. a directory rename) correctly disambiguate
 *   against each other in the post-rename state.
 * - Directory-style identifiers (e.g. [[folderA]] → [[folderB]]) are preserved.
 */
function computeRenameEditsForPairs(
  workspace: FoamWorkspace,
  graph: FoamGraph,
  renames: Array<{ oldResource: Resource; newUri: URI }>
): WorkspaceTextEdit[] {
  if (renames.length === 0) {
    return [];
  }

  const futureWorkspace = buildFutureWorkspace(workspace, renames);
  const allEdits: WorkspaceTextEdit[] = [];
  const newUriByOldPath = new Map(
    renames.map(({ oldResource, newUri }) => [oldResource.uri.path, newUri])
  );
  const futureUri = (uri: URI) => newUriByOldPath.get(uri.path) ?? uri;

  for (const { oldResource, newUri } of renames) {
    const connections = graph.getBacklinks(oldResource.uri);
    // getDirectoryIdentifier normalizes to lowercase; comparison must be case-insensitive
    const oldDirIdentifier = workspace.getDirectoryIdentifier(oldResource.uri);

    for (const connection of connections) {
      if (MarkdownLink.isHtmlAttribute(connection.link)) {
        try {
          const edit = computeHtmlLinkEdit(
            workspace,
            connection.link,
            futureUri(connection.source),
            newUri
          );
          if (edit) {
            allEdits.push({ uri: connection.source, edit });
          }
        } catch {
          // A single unparsable link must not abort the whole rename
        }
        continue;
      }
      if (connection.link.type !== 'wikilink') {
        continue;
      }
      // A single unparsable link must not abort the whole rename
      try {
        const { target: linkTarget } = MarkdownLink.analyzeLink(
          connection.link
        );
        let identifier: string;
        if (
          oldDirIdentifier &&
          linkTarget.toLocaleLowerCase() === oldDirIdentifier
        ) {
          // Link uses a directory-style identifier (e.g. [[folderA]]). Compute the
          // new directory identifier and restore its correct casing from the URI.
          const newDirUri = newUri.getDirectory();
          const lowerId = futureWorkspace.getDirectoryIdentifier(newUri);
          identifier = lowerId
            ? toCorrectCase(lowerId, newDirUri)
            : futureWorkspace.getIdentifier(newUri);
        } else {
          identifier = futureWorkspace.getIdentifier(newUri);
        }

        const edit = MarkdownLink.createUpdateLinkEdit(connection.link, {
          target: identifier,
        });
        allEdits.push({ uri: connection.source, edit });
      } catch {
        continue;
      }
    }
  }

  // The relative links of a moved HTML file to files that stay where they are.
  // Links to files that move too were rewritten above, as their backlinks.
  for (const { oldResource, newUri } of renames) {
    for (const link of oldResource.links) {
      if (!MarkdownLink.isHtmlAttribute(link)) {
        continue;
      }
      try {
        // A placeholder keeps pointing at the path it named, for when it is created
        const target = workspace.resolveLink(oldResource, link);
        if (newUriByOldPath.has(target.path)) {
          continue;
        }
        const edit = computeHtmlLinkEdit(workspace, link, newUri, target);
        if (edit) {
          allEdits.push({ uri: oldResource.uri, edit });
        }
      } catch {
        continue;
      }
    }
  }

  return allEdits;
}

export function computeWikilinkRenameEdits(
  workspace: FoamWorkspace,
  graph: FoamGraph,
  oldUri: URI,
  newUri: URI
): WorkspaceTextEdit[] {
  const oldResource = workspace.find(oldUri);
  if (!oldResource) {
    return [];
  }
  return computeRenameEditsForPairs(workspace, graph, [
    { oldResource, newUri },
  ]);
}

/**
 * Lists every resource indexed under `oldDirUri`, paired with the URI it will
 * live at once the directory has been moved to `newDirUri`.
 *
 * Used both to rewrite the links pointing into the directory and to migrate the
 * workspace entries themselves, so the two always agree on what is moving.
 */
export function listDirectoryRenamePairs(
  workspace: FoamWorkspace,
  oldDirUri: URI,
  newDirUri: URI
): Array<{ oldResource: Resource; newUri: URI }> {
  // The trailing slash keeps a sibling that merely shares a name prefix
  // (`notes-archive` next to `notes`) out of the list.
  const oldDirPrefix = oldDirUri.path + '/';
  return workspace
    .list()
    .filter(r => r.uri.path.startsWith(oldDirPrefix))
    .map(r => ({
      oldResource: r,
      newUri: newDirUri.joinPath(r.uri.path.slice(oldDirPrefix.length)),
    }));
}

export function computeDirectoryWikilinkRenameEdits(
  workspace: FoamWorkspace,
  graph: FoamGraph,
  oldDirUri: URI,
  newDirUri: URI
): WorkspaceTextEdit[] {
  return computeRenameEditsForPairs(
    workspace,
    graph,
    listDirectoryRenamePairs(workspace, oldDirUri, newDirUri)
  );
}
