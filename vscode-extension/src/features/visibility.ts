import * as vscode from 'vscode';
import { config } from '../util/config';
import { log } from '../util/log';

/**
 * "Make private" / "Make public" quick fixes for Dart declarations.
 *
 * Port of `intentions/MakePrivateIntention.kt`, `MakePublicIntention.kt` and
 * `ModifyVisibilityInspection.kt`. Both used the analysis server's rename
 * refactoring; the same refactoring is reachable in VS Code through
 * `vscode.executeDocumentRenameProvider`, so all references are updated too.
 */

const PRIVATE_MODIFIER = '_';
const APPLY_COMMAND = 'flutterEnhancementSuite.applyRename';

const DART_KEYWORDS = new Set([
  'abstract', 'as', 'assert', 'async', 'await', 'base', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'covariant', 'default', 'deferred', 'do', 'dynamic', 'else', 'enum', 'export', 'extends', 'extension', 'external',
  'factory', 'false', 'final', 'finally', 'for', 'get', 'hide', 'if', 'implements', 'import', 'in', 'interface', 'is',
  'late', 'library', 'mixin', 'new', 'null', 'on', 'operator', 'part', 'required', 'rethrow', 'return', 'sealed',
  'set', 'show', 'static', 'super', 'switch', 'sync', 'this', 'throw', 'true', 'try', 'typedef', 'var', 'void',
  'when', 'while', 'with', 'yield',
]);

interface VisibilityTarget {
  readonly range: vscode.Range;
  readonly identifier: string;
  readonly newName: string;
  readonly title: string;
}

export function planVisibilityChange(identifier: string): { newName: string; title: string } | undefined {
  if (identifier === '' || DART_KEYWORDS.has(identifier) || /^\d/.test(identifier)) {
    return undefined;
  }
  if (identifier.startsWith(PRIVATE_MODIFIER)) {
    const newName = identifier.slice(1);
    // `_` alone is a private constructor / wildcard - nothing to make public.
    return newName === '' ? undefined : { newName, title: 'Make public' };
  }
  return { newName: `${PRIVATE_MODIFIER}${identifier}`, title: 'Make private' };
}

class VisibilityActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.Refactor];

  async provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    _context: vscode.CodeActionContext,
    token: vscode.CancellationToken
  ): Promise<vscode.CodeAction[]> {
    if (!config.visibilityIntentionsEnabled(document.uri)) {
      return [];
    }

    const target = await this.findTarget(document, range.start, token);
    if (!target) {
      return [];
    }

    const action = new vscode.CodeAction(target.title, vscode.CodeActionKind.Refactor);
    action.command = {
      command: APPLY_COMMAND,
      title: target.title,
      arguments: [document.uri, target.range.start, target.newName],
    };
    return [action];
  }

  private async findTarget(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken
  ): Promise<VisibilityTarget | undefined> {
    const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z_$][\w$]*/);
    if (!wordRange) {
      return undefined;
    }

    const identifier = document.getText(wordRange);
    const plan = planVisibilityChange(identifier);
    if (!plan) {
      return undefined;
    }

    // The analysis server tells us whether the symbol can be renamed at all.
    try {
      const prepared = await vscode.commands.executeCommand<
        vscode.Range | { range: vscode.Range; placeholder: string } | undefined
      >('vscode.prepareRename', document.uri, wordRange.start);
      if (!prepared || token.isCancellationRequested) {
        return undefined;
      }
    } catch {
      return undefined;
    }

    return { range: wordRange, identifier, newName: plan.newName, title: plan.title };
  }
}

async function applyRename(uri: vscode.Uri, position: vscode.Position, newName: string): Promise<void> {
  try {
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
      'vscode.executeDocumentRenameProvider',
      uri,
      new vscode.Position(position.line, position.character),
      newName
    );
    if (!edit || edit.size === 0) {
      void vscode.window.showWarningMessage(`Could not rename to "${newName}".`);
      return;
    }
    await vscode.workspace.applyEdit(edit);
  } catch (error) {
    log.error('Visibility change failed', error);
    void vscode.window.showErrorMessage(`Could not rename to "${newName}": ${String(error)}`);
  }
}

export function registerVisibilityActions(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider({ language: 'dart' }, new VisibilityActionProvider(), {
      providedCodeActionKinds: VisibilityActionProvider.providedCodeActionKinds,
    }),
    vscode.commands.registerCommand(APPLY_COMMAND, applyRename)
  );
}
