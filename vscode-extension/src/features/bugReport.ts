import * as vscode from 'vscode';
import { getFlutterVersion } from '../util/flutter';

/**
 * "Create Bug Report".
 *
 * Port of `diagnostics/PluginBugReportSubmitter.kt`. IntelliJ hooked this into
 * its crash reporter; VS Code has no equivalent extension point, so the report
 * is offered as a command that pre-fills a GitHub issue.
 */

const ISSUES_URL = 'https://github.com/marius-h/flutter_enhancement_suite/issues/new';
const MAX_URL_LENGTH = 6_000;

function extensionVersion(id: string): string | undefined {
  return vscode.extensions.getExtension(id)?.packageJSON?.version as string | undefined;
}

export async function buildBugReport(context: vscode.ExtensionContext): Promise<string> {
  const lines: string[] = [];

  lines.push('## What happened');
  lines.push('');
  lines.push('(please describe what you were doing when the problem occurred)');
  lines.push('');
  lines.push('## Version information');
  lines.push('');
  lines.push(`- VS Code \`${vscode.version}\` (${process.platform} ${process.arch})`);
  lines.push(`- Flutter Enhancement Suite \`${context.extension.packageJSON.version}\``);

  const dartExtension = extensionVersion('Dart-Code.dart-code');
  if (dartExtension) {
    lines.push(`- Dart extension \`${dartExtension}\``);
  }
  const flutterExtension = extensionVersion('Dart-Code.flutter');
  if (flutterExtension) {
    lines.push(`- Flutter extension \`${flutterExtension}\``);
  }

  const workspace = vscode.workspace.workspaceFolders?.[0];
  const flutterVersion = await getFlutterVersion(workspace ? workspace.uri.fsPath : undefined);
  lines.push('');
  if (flutterVersion) {
    lines.push('```');
    lines.push(flutterVersion);
    lines.push('```');
  } else {
    lines.push('No Flutter SDK found on the PATH.');
  }

  lines.push('');
  lines.push('## Logs');
  lines.push('');
  lines.push('(paste the output of the "Flutter Enhancement Suite" output channel here)');
  lines.push('');

  return lines.join('\n');
}

async function reportIssue(context: vscode.ExtensionContext): Promise<void> {
  const body = await buildBugReport(context);
  const url = `${ISSUES_URL}?title=${encodeURIComponent('')}&body=${encodeURIComponent(body)}`;

  if (url.length > MAX_URL_LENGTH) {
    await vscode.env.clipboard.writeText(body);
    const open = await vscode.window.showInformationMessage(
      'The report was copied to your clipboard. Open GitHub to paste it?',
      'Open GitHub'
    );
    if (open) {
      await vscode.env.openExternal(vscode.Uri.parse(ISSUES_URL));
    }
    return;
  }

  const document = await vscode.workspace.openTextDocument({ content: body, language: 'markdown' });
  await vscode.window.showTextDocument(document, { preview: false });

  const action = await vscode.window.showInformationMessage(
    'Review the report, then file it on GitHub.',
    'Open GitHub issue',
    'Copy to clipboard'
  );
  if (action === 'Open GitHub issue') {
    await vscode.env.openExternal(vscode.Uri.parse(url));
  } else if (action === 'Copy to clipboard') {
    await vscode.env.clipboard.writeText(body);
  }
}

export function registerBugReport(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('flutterEnhancementSuite.reportIssue', () => reportIssue(context))
  );
}
