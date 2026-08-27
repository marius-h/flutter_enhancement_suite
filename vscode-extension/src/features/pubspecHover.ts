import * as vscode from 'vscode';
import { getPackageChangelog, getPackageDoc } from '../api/packageDocs';
import { packagePageUrl } from '../api/pubApi';
import { config } from '../util/config';
import { isPubspec } from '../util/flutter';
import { parseRemoteDependencies, type DependencyEntry } from '../util/pubspec';
import { log } from '../util/log';

/**
 * Documentation and changelog hovers for pubspec.yaml.
 *
 * Port of `codeInsight/documentation/PubDocumentationProvider.kt` and
 * `codeInsight/documentation/PubChangelogProvider.kt`. IntelliJ needed two
 * providers because a documentation provider is bound to one element; VS Code
 * hovers get the position, so one provider covers both cases: the package name
 * shows the docs, the version shows the changelog.
 */

type HoverTarget = { entry: DependencyEntry; kind: 'name' | 'version'; range: vscode.Range };

function findTarget(document: vscode.TextDocument, position: vscode.Position): HoverTarget | undefined {
  const entries = parseRemoteDependencies(document.getText());
  const entry = entries.find((candidate) => candidate.line === position.line);
  if (!entry) {
    return undefined;
  }

  const nameRange = new vscode.Range(entry.line, entry.nameStart, entry.line, entry.nameEnd);
  if (nameRange.contains(position)) {
    return { entry, kind: 'name', range: nameRange };
  }

  if (entry.constraintStart !== undefined && entry.constraintEnd !== undefined) {
    const versionRange = new vscode.Range(entry.line, entry.constraintStart, entry.line, entry.constraintEnd);
    if (versionRange.contains(position)) {
      return { entry, kind: 'version', range: versionRange };
    }
  }

  return undefined;
}

class PubspecHoverProvider implements vscode.HoverProvider {
  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken
  ): Promise<vscode.Hover | undefined> {
    if (!isPubspec(document)) {
      return undefined;
    }

    const target = findTarget(document, position);
    if (!target) {
      return undefined;
    }

    if (target.kind === 'version' && !config.changelogEnabled(document.uri)) {
      return undefined;
    }
    if (target.kind === 'name' && !config.documentationEnabled(document.uri)) {
      return undefined;
    }

    try {
      const markdown =
        target.kind === 'name'
          ? await getPackageDoc(target.entry.name, { token })
          : (await getPackageChangelog(target.entry.name, token)) ??
            `No changelog available for [${target.entry.name}](${packagePageUrl(target.entry.name)}).`;

      if (!markdown || token.isCancellationRequested) {
        return undefined;
      }

      const contents = new vscode.MarkdownString(markdown);
      contents.isTrusted = false;
      contents.supportHtml = false;
      return new vscode.Hover(contents, target.range);
    } catch (error) {
      log.debug(`Hover for ${target.entry.name} failed: ${String(error)}`);
      return undefined;
    }
  }
}

export function registerPubspecHover(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerHoverProvider({ language: 'yaml', pattern: '**/pubspec.yaml' }, new PubspecHoverProvider())
  );
}
