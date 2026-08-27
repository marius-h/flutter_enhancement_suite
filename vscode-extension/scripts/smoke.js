/**
 * Manual smoke test against the live pub.dev and GitHub APIs.
 *
 * Run with `npm run compile && node scripts/smoke.js`. It stubs the `vscode`
 * module so the API layer can run outside an extension host.
 */
const Module = require('node:module');

const stub = {
  workspace: {
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: { createOutputChannel: () => ({ debug() {}, info() {}, warn() {}, error() {}, show() {}, dispose() {} }) },
  Uri: { file: (p) => ({ fsPath: p }) },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') {
    return stub;
  }
  return originalLoad(request, parent, isMain);
};

(async () => {
  const { getPackage, getPackageScore, getLatestVersion, searchPackages } = require('../out/api/pubApi.js');
  const { getPackageDoc, getPackageChangelog } = require('../out/api/packageDocs.js');

  const search = await searchPackages('provider', 1);
  console.log('search:', search?.packages?.slice(0, 3).map((p) => p.package));

  const provider = await getPackage('provider');
  console.log('latest:', getLatestVersion(provider), '| repository:', provider.latest.pubspec.repository);

  const score = await getPackageScore('provider');
  console.log('likes:', score.likeCount, '| tags:', score.tags.slice(0, 4));

  const doc = await getPackageDoc('provider', { short: true });
  console.log('short doc:\n', doc);

  const full = await getPackageDoc('http');
  console.log('full doc length:', full?.length);
  console.log(full?.slice(0, 400));

  const changelog = await getPackageChangelog('http');
  console.log('changelog length:', changelog?.length);
  console.log(changelog?.slice(0, 300));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
