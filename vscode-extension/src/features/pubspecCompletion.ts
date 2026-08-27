import * as vscode from 'vscode';
import { getPackage, getPackageScore, getLatestVersion, searchPackages, packagePageUrl } from '../api/pubApi';
import { getPackageDoc } from '../api/packageDocs';
import { config } from '../util/config';
import { isPubspec, runPubGet } from '../util/flutter';
import { DEPENDENCY_SECTIONS } from '../util/pubspec';
import { formatNumberWithK } from '../util/strings';
import { FLUTTER_FAVORITE_TAG, PLUGIN_TAG, getAuthorName } from '../models/types';
import { log } from '../util/log';

/**
 * Auto-completes pub.dev packages inside pubspec.yaml.
 *
 * Port of `completion/PubspecCompletionContributor.kt`.
 *
 * IntelliJ let the contributor push results asynchronously into an open lookup;
 * VS Code expects a list per keystroke, so results are marked incomplete and
 * the popular/expensive parts (score, documentation) are loaded lazily in
 * `resolveCompletionItem`.
 */

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 20;
const DETAIL_CONCURRENCY = 8;
const POST_INSERT_COMMAND = 'flutterEnhancementSuite.packageInserted';

class PubCompletionItem extends vscode.CompletionItem {
  constructor(
    label: string,
    readonly packageName: string
  ) {
    super(label, vscode.CompletionItemKind.Module);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) {
        return;
      }
      results[index] = await mapper(items[index]);
    }
  });

  await Promise.all(workers);
  return results;
}

/** `true` when the cursor sits on a dependency key inside a dependency section. */
export function isDependencyKeyPosition(document: vscode.TextDocument, position: vscode.Position): boolean {
  const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
  if (!/^\s+[A-Za-z0-9_]*$/.test(linePrefix)) {
    return false;
  }

  for (let line = position.line - 1; line >= 0; line--) {
    const text = document.lineAt(line).text;
    if (text.trim() === '' || text.trimStart().startsWith('#')) {
      continue;
    }
    if (/^\S/.test(text)) {
      const key = text.split(':')[0].trim();
      return (DEPENDENCY_SECTIONS as readonly string[]).includes(key);
    }
  }
  return false;
}

class PubspecCompletionProvider implements vscode.CompletionItemProvider<PubCompletionItem> {
  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken
  ): Promise<vscode.CompletionList<PubCompletionItem> | undefined> {
    if (!isPubspec(document) || !config.pubspecCompletionEnabled(document.uri)) {
      return undefined;
    }
    if (!isDependencyKeyPosition(document, position)) {
      return undefined;
    }

    const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z0-9_]+/);
    const query = wordRange ? document.getText(wordRange) : '';
    if (query.length < MIN_QUERY_LENGTH) {
      return new vscode.CompletionList([], true);
    }

    try {
      const pages = await Promise.all([
        searchPackages(query, 1, token),
        searchPackages(query, 2, token),
      ]);
      if (token.isCancellationRequested) {
        return undefined;
      }

      const names = pages
        .flatMap((page) => page?.packages ?? [])
        .map((entry) => entry.package.replace(/^dart:/, ''))
        .filter((name, index, all) => all.indexOf(name) === index)
        .slice(0, MAX_RESULTS);

      const existing = new Set(
        document
          .getText()
          .split(/\r?\n/)
          .map((line) => line.trim().split(':')[0])
      );

      const packages = await mapWithConcurrency(names, DETAIL_CONCURRENCY, (name) =>
        getPackage(name, token).catch(() => undefined)
      );
      if (token.isCancellationRequested) {
        return undefined;
      }

      const items: PubCompletionItem[] = [];
      packages.forEach((pubPackage, index) => {
        if (!pubPackage) {
          return;
        }
        const latest = getLatestVersion(pubPackage, config.includePrereleases(document.uri));
        if (!latest) {
          return;
        }

        const item = new PubCompletionItem(pubPackage.name, pubPackage.name);
        item.insertText = `${pubPackage.name}: ^${latest}`;
        item.filterText = pubPackage.name;
        item.range = wordRange;
        // Keep pub.dev's relevance order instead of VS Code's alphabetical one.
        item.sortText = String(index).padStart(3, '0');
        item.detail = `^${latest}`;
        if (existing.has(pubPackage.name)) {
          item.tags = [vscode.CompletionItemTag.Deprecated];
          item.detail = `^${latest} · already in pubspec.yaml`;
        }
        item.command = {
          command: POST_INSERT_COMMAND,
          title: 'Run pub get',
          arguments: [document.uri],
        };
        items.push(item);
      });

      return new vscode.CompletionList(items, true);
    } catch (error) {
      log.warn(`Package completion failed: ${String(error)}`);
      return new vscode.CompletionList([], true);
    }
  }

  async resolveCompletionItem(
    item: PubCompletionItem,
    token: vscode.CancellationToken
  ): Promise<PubCompletionItem> {
    const [pubPackage, score, doc] = await Promise.all([
      getPackage(item.packageName, token).catch(() => undefined),
      getPackageScore(item.packageName, token).catch(() => undefined),
      getPackageDoc(item.packageName, { short: true, token }).catch(() => undefined),
    ]);

    const badges: string[] = [];
    if (item.detail) {
      badges.push(item.detail);
    }
    if (score) {
      const favorite = score.tags.includes(FLUTTER_FAVORITE_TAG) ? '👍' : '♡';
      badges.push(`${favorite} ${formatNumberWithK(score.likeCount)}`);
      if (score.tags.includes(PLUGIN_TAG)) {
        badges.push('plugin');
      }
    }
    const author = pubPackage ? getAuthorName(pubPackage.latest?.pubspec ?? {}) : '';
    if (author) {
      badges.push(author);
    }
    item.detail = badges.join(' · ');

    const documentation = new vscode.MarkdownString(
      doc ?? `[${item.packageName}](${packagePageUrl(item.packageName)})`
    );
    documentation.isTrusted = false;
    item.documentation = documentation;

    return item;
  }
}

export function registerPubspecCompletion(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      { language: 'yaml', pattern: '**/pubspec.yaml' },
      new PubspecCompletionProvider()
    ),
    vscode.commands.registerCommand(POST_INSERT_COMMAND, async (uri: vscode.Uri) => {
      if (config.runPubGetOnInsert(uri)) {
        await runPubGet(uri);
      }
    })
  );
}
