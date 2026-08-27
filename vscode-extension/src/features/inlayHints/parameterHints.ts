import * as vscode from 'vscode';
import { findCalls, parameterName, type DartCall } from '../../util/dartScan';
import { config, onConfigChanged } from '../../util/config';

/**
 * Inlay hints that put parameter names in front of positional arguments.
 *
 * Port of `codeInsight/hints/DartInlayParameterHintsProvider.kt`. The IntelliJ
 * version resolved the callee through `DartFunctionDescription`; here the same
 * signature comes from the Dart language server via
 * `vscode.executeSignatureHelpProvider`.
 */

const MAX_CALLS_PER_PASS = 60;

/** Arguments that are self-explanatory never get a hint (as in the original). */
function isSelfDescribing(argument: string, name: string): boolean {
  const normalized = argument.replace(/^(?:this|widget)\./, '');
  return normalized === name || normalized.replace(/^_/, '') === name;
}

export class DartParameterHintsProvider implements vscode.InlayHintsProvider {
  private readonly onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.onDidChange.event;

  /** `uri#version#offset` -> parameter names of the call's signature. */
  private readonly cache = new Map<string, string[] | null>();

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
    if (!config.parameterHintsEnabled(document.uri)) {
      return [];
    }

    const blackList = new Set(config.parameterHintsBlackList(document.uri));
    const base = document.offsetAt(range.start);
    const calls = findCalls(document.getText(range))
      .filter((call) => call.args.some((argument) => !argument.name))
      .slice(0, MAX_CALLS_PER_PASS);

    const hints: vscode.InlayHint[] = [];

    for (const call of calls) {
      if (token.isCancellationRequested) {
        break;
      }

      const parameters = await this.signatureParameters(document, base, call);
      if (!parameters || parameters.length === 0) {
        continue;
      }
      if (blackList.has(`(${parameters.join(', ')})`) || blackList.has(call.name)) {
        continue;
      }

      for (let index = 0; index < call.args.length; index++) {
        const argument = call.args[index];
        if (argument.name) {
          // Named arguments already carry their name in the source.
          continue;
        }
        const name = parameters[index];
        if (!name || isSelfDescribing(argument.text, name)) {
          continue;
        }

        const hint = new vscode.InlayHint(
          document.positionAt(base + argument.start),
          `${name}:`,
          vscode.InlayHintKind.Parameter
        );
        hint.paddingRight = true;
        hints.push(hint);
      }
    }

    return hints;
  }

  private async signatureParameters(
    document: vscode.TextDocument,
    base: number,
    call: DartCall
  ): Promise<string[] | undefined> {
    const offset = base + call.argsStart;
    const key = `${document.uri.toString()}#${document.version}#${offset}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      return cached ?? undefined;
    }

    let parameters: string[] | undefined;
    try {
      const help = await vscode.commands.executeCommand<vscode.SignatureHelp | undefined>(
        'vscode.executeSignatureHelpProvider',
        document.uri,
        document.positionAt(offset)
      );
      const signature = help?.signatures?.[help.activeSignature ?? 0];
      if (signature) {
        parameters = signature.parameters.map((parameter) =>
          parameterName(
            typeof parameter.label === 'string'
              ? parameter.label
              : signature.label.slice(parameter.label[0], parameter.label[1])
          )
        );
      }
    } catch {
      parameters = undefined;
    }

    if (this.cache.size > 5_000) {
      this.cache.clear();
    }
    this.cache.set(key, parameters ?? null);
    return parameters;
  }
}

export function registerParameterHints(context: vscode.ExtensionContext): void {
  const provider = new DartParameterHintsProvider();
  context.subscriptions.push(
    provider,
    vscode.languages.registerInlayHintsProvider({ language: 'dart' }, provider),
    onConfigChanged(() => provider.refresh())
  );
}
