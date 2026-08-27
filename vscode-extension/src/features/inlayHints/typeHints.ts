import * as vscode from 'vscode';
import { findUntypedDeclarations, typeFromHover } from '../../util/dartScan';
import { config, onConfigChanged } from '../../util/config';

/**
 * Inlay hints showing the inferred type of `var`/`final`/`const` variables.
 *
 * Port of `codeInsight/hints/types/DartTypeInlayHintsProvider.kt` and
 * `DartTypeHintsCollector.kt`. Instead of calling
 * `DartAnalysisServerService.analysis_getHover` directly, the same information
 * is pulled from the Dart language server through VS Code's built-in
 * `vscode.executeHoverProvider` command.
 */

const MAX_REQUESTS_PER_PASS = 80;

export class DartTypeHintsProvider implements vscode.InlayHintsProvider {
  private readonly onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.onDidChange.event;

  /** `uri#version#offset` -> resolved type (or `null` when there is none). */
  private readonly cache = new Map<string, string | null>();

  refresh(): void {
    this.cache.clear();
    this.onDidChange.fire();
  }

  dispose(): void {
    this.onDidChange.dispose();
  }

  async provideInlayHints(
    document: vscode.TextDocument,
    range: vscode.Range,
    token: vscode.CancellationToken
  ): Promise<vscode.InlayHint[]> {
    if (!config.typeHintsEnabled(document.uri)) {
      return [];
    }

    const before = config.typeHintsBeforeIdentifier(document.uri);
    const base = document.offsetAt(range.start);
    const declarations = findUntypedDeclarations(document.getText(range)).slice(0, MAX_REQUESTS_PER_PASS);
    const hints: vscode.InlayHint[] = [];

    for (const declaration of declarations) {
      if (token.isCancellationRequested) {
        break;
      }

      const position = document.positionAt(base + declaration.identifierStart);
      const type = await this.resolveType(document, position, declaration.identifier);
      if (!type) {
        continue;
      }

      const hint = before
        ? new vscode.InlayHint(position, type, vscode.InlayHintKind.Type)
        : new vscode.InlayHint(
            document.positionAt(base + declaration.identifierEnd),
            `: ${type}`,
            vscode.InlayHintKind.Type
          );
      hint.paddingRight = before;
      hint.tooltip = new vscode.MarkdownString(`\`${type} ${declaration.identifier}\``);
      hints.push(hint);
    }

    return hints;
  }

  private async resolveType(
    document: vscode.TextDocument,
    position: vscode.Position,
    identifier: string
  ): Promise<string | undefined> {
    const key = `${document.uri.toString()}#${document.version}#${document.offsetAt(position)}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      return cached ?? undefined;
    }

    let type: string | undefined;
    try {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        document.uri,
        position
      );
      const markdown = (hovers ?? [])
        .flatMap((hover) => hover.contents)
        .map((content) => (typeof content === 'string' ? content : content.value))
        .join('\n');
      type = markdown ? typeFromHover(markdown, identifier) : undefined;
    } catch {
      type = undefined;
    }

    if (this.cache.size > 5_000) {
      this.cache.clear();
    }
    this.cache.set(key, type ?? null);
    return type;
  }
}

export function registerTypeHints(context: vscode.ExtensionContext): void {
  const provider = new DartTypeHintsProvider();
  context.subscriptions.push(
    provider,
    vscode.languages.registerInlayHintsProvider({ language: 'dart' }, provider),
    onConfigChanged(() => provider.refresh())
  );
}
