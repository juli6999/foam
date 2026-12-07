#!/usr/bin/env node
//
// Packages this fork's VS Code extension as a .vsix to install on another
// machine: `yarn package:fork`, then on that machine
// `code --install-extension foam-vscode-html-<version>-<commit>.vsix`
// (or Extensions view → … → Install from VSIX…).
//
// The package gets its own identity, `local.foam-vscode-html`, so that the
// Marketplace never updates it to the official Foam, which has the same
// commands and settings: uninstall or disable that one where this is used.
//
// Pass --skip-build to package what the last build left in `out/`.
//
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const extensionDir = path.join(root, 'packages/foam-vscode');
const distDir = path.join(root, 'dist');
const stagingDir = path.join(distDir, 'foam-vscode-html');

const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });
const git = args =>
  execSync(`git ${args}`, { cwd: root, encoding: 'utf8' }).trim();

// 1. Build every package, then the extension minified, as a release does
if (!process.argv.includes('--skip-build')) {
  run('yarn build');
  run('yarn build:node --production', extensionDir);
  run('yarn build:web --production', extensionDir);
}
for (const required of ['out/bundles/extension-node.js', 'static/dataviz']) {
  if (!fs.existsSync(path.join(extensionDir, required))) {
    throw new Error(`Missing ${required}: run without --skip-build`);
  }
}

// 2. Stage the extension with the fork's identity; the checkout stays as is
const commit = git('rev-parse --short HEAD');
const dirty = git('status --porcelain') !== '';
fs.rmSync(stagingDir, { recursive: true, force: true });
const skipped = new Set([
  'node_modules',
  '.test-workspace',
  'src',
  'test-data',
]);
fs.cpSync(extensionDir, stagingDir, {
  recursive: true,
  filter: source =>
    !skipped.has(path.relative(extensionDir, source).split(path.sep)[0]),
});

const manifestPath = path.join(stagingDir, 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const origin = dirty ? `${commit} with uncommitted changes` : commit;
const description = manifest.description.replace(/\.?$/, '.');
Object.assign(manifest, {
  name: 'foam-vscode-html',
  publisher: 'local',
  displayName: 'Foam (HTML notes fork)',
  description: `${description} Fork with HTML notes, built from ${origin}.`,
});
// Their lifecycle hooks would run in the staging copy, without the workspace
delete manifest.scripts;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

// 3. Package; the bundles hold every dependency but `vscode`
const vsix = path.join(
  distDir,
  `foam-vscode-html-${manifest.version}-${commit}${dirty ? '-dirty' : ''}.vsix`
);
run(
  `npx --yes @vscode/vsce@4.1.0 package --no-dependencies --out "${vsix}"`,
  stagingDir
);

console.log(`
Packaged ${path.relative(root, vsix)}

On the other machine:
  1. Uninstall or disable the official Foam extension, if installed.
  2. code --install-extension ${path.basename(vsix)}
     (or Extensions view → … → Install from VSIX…)
  3. Reload VS Code.
`);
