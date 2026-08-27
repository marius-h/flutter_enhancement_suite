import * as vscode from 'vscode';
import { packagePageUrl } from '../api/pubApi';
import { isPubspec } from '../util/flutter';
import { parseRemoteDependencies } from '../util/pubspec';

/**
 * Turns package names in pubspec.yaml into links to pub.dev.
 *
 * Port of `editor/PackageReferenceContributor.kt` (ctrl+B / cmd+B navigation)
 * and `editor/UrlAnnotator.kt`, whose only job was to advertise the shortcut -
 * VS Code shows the ctrl/cmd+click affordance itself.
 */
class PubspecLinkProvider implements vscode.DocumentLinkProvider {
  provideDocumentLinks(document: vscode.TextDocument): vscode.DocumentLink[] {
    if (!isPubspec(document)) {
      return [];
    }

    return parseRemoteDependencies(document.getText()).map((entry) => {
      const link = new vscode.DocumentLink(
        new vscode.Range(entry.line, entry.nameStart, entry.line, entry.nameEnd),
        vscode.Uri.parse(packagePageUrl(entry.name))
      );
      link.tooltip = `Open ${entry.name} on pub.dev`;
      return link;
    });
  }
}

export function registerPubspecLinks(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerDocumentLinkProvider(
      { language: 'yaml', pattern: '**/pubspec.yaml' },
      new PubspecLinkProvider()
    ),
    vscode.commands.registerCommand('flutterEnhancementSuite.openPackagePage', async (packageName?: string) => {
      let name = packageName;
      if (!name) {
        const editor = vscode.window.activeTextEditor;
        if (editor && isPubspec(editor.document)) {
          const line = editor.selection.active.line;
          name = parseRemoteDependencies(editor.document.getText()).find((entry) => entry.line === line)?.name;
        }
      }
      if (!name) {
        name = await vscode.window.showInputBox({ prompt: 'Package name on pub.dev' });
      }
      if (name) {
        await vscode.env.openExternal(vscode.Uri.parse(packagePageUrl(name)));
      }
    })
  );
}
