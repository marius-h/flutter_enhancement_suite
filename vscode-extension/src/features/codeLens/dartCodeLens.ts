import * as vscode from 'vscode';
import { config, onConfigChanged } from '../../util/config';
import { isTestFile } from '../../util/flutter';
import { blameFile, entriesInRange, formatRelativeTime, type BlameEntry } from '../../util/git';
import { log } from '../../util/log';

/**
 * Code lenses above Dart declarations: usages, implementations and the last
 * code contributor.
 *
 * Port of `codeInsight/codevision/DartReferencesCodeVisionProvider.kt`,
 * `DartInheritorsCodeVisionProvider.kt` and `DartVcsCodeVisionContext.kt`.
 * IntelliJ's "code vision" maps onto VS Code's code lenses; the counts come
 * from the Dart language server through the built-in `vscode.execute*Provider`
 * commands instead of `DartServerFindUsagesHandler`.
 */

const MAX_USAGES = 100;
const LENSABLE_KINDS = new Set([
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Enum,
  vscode.SymbolKind.Function,
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
  vscode.SymbolKind.Field,
  vscode.SymbolKind.Property,
  vscode.SymbolKind.Variable,
  vscode.SymbolKind.Constant,
]);

type LensKind = 'references' | 'implementations' | 'contributors';

class DartCodeLens extends vscode.CodeLens {
  constructor(
    range: vscode.Range,
    readonly kind: LensKind,
    readonly uri: vscode.Uri,
    readonly symbol: vscode.DocumentSymbol,
    readonly abstract: boolean
  ) {
    super(range);
  }
}

/** Flattens the symbol tree, remembering whether a member sits in an abstract class. */
function collectSymbols(
  document: vscode.TextDocument,
  symbols: vscode.DocumentSymbol[],
  insideAbstract = false,
  result: { symbol: vscode.DocumentSymbol; abstract: boolean }[] = []
): { symbol: vscode.DocumentSymbol; abstract: boolean }[] {
  for (const symbol of symbols) {
    const declarationLine = document.lineAt(symbol.selectionRange.start.line).text;
    const isAbstractClass = /\babstract\s+(?:base\s+|interface\s+|mixin\s+|final\s+|sealed\s+)*class\b/.test(
      declarationLine
    );
    const isSealed = /\bsealed\s+class\b/.test(declarationLine);
    const declaresNoBody = /;\s*(\/\/.*)?$/.test(declarationLine.trim());

    const abstract =
      symbol.kind === vscode.SymbolKind.Class || symbol.kind === vscode.SymbolKind.Interface
        ? isAbstractClass || isSealed
        : insideAbstract && declaresNoBody;

    if (LENSABLE_KINDS.has(symbol.kind)) {
      result.push({ symbol, abstract });
    }

    if (symbol.children.length > 0) {
      const childrenInsideAbstract =
        symbol.kind === vscode.SymbolKind.Class || symbol.kind === vscode.SymbolKind.Interface
          ? isAbstractClass || isSealed
          : insideAbstract;
      collectSymbols(document, symbol.children, childrenInsideAbstract, result);
    }
  }
  return result;
}

/** Command arguments cross the extension-host boundary as plain JSON. */
interface SerializedLocation {
  uri: string | { external?: string; path?: string; scheme?: string };
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
}

function toLocation(location: SerializedLocation): vscode.Location {
  const uri =
    typeof location.uri === 'string'
      ? vscode.Uri.parse(location.uri)
      : vscode.Uri.parse(location.uri.external ?? `${location.uri.scheme ?? 'file'}://${location.uri.path ?? ''}`);
  return new vscode.Location(
    uri,
    new vscode.Range(
      location.range.start.line,
      location.range.start.character,
      location.range.end.line,
      location.range.end.character
    )
  );
}

export class DartCodeLensProvider implements vscode.CodeLensProvider {
  private readonly onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.onDidChange.event;

  /** `uri` -> blame of the whole file, so one Git process serves every lens. */
  private readonly blameCache = new Map<string, Promise<BlameEntry[] | undefined>>();

  refresh(): void {
    this.blameCache.clear();
    this.onDidChange.fire();
  }

  dispose(): void {
    this.onDidChange.dispose();
  }

  async provideCodeLenses(document: vscode.TextDocument, token: vscode.CancellationToken): Promise<vscode.CodeLens[]> {
    const wantsReferences = config.referencesCodeLensEnabled(document.uri);
    const wantsImplementations = config.implementationsCodeLensEnabled(document.uri);
    const wantsContributors = config.contributorsCodeLensEnabled(document.uri);
    if (!wantsReferences && !wantsImplementations && !wantsContributors) {
      return [];
    }

    let symbols: vscode.DocumentSymbol[] | undefined;
    try {
      symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        document.uri
      );
    } catch (error) {
      log.debug(`Document symbols unavailable: ${String(error)}`);
      return [];
    }
    if (!symbols || token.isCancellationRequested) {
      return [];
    }

    const lenses: vscode.CodeLens[] = [];
    for (const { symbol, abstract } of collectSymbols(document, symbols)) {
      const range = new vscode.Range(symbol.selectionRange.start, symbol.selectionRange.start);
      if (wantsReferences) {
        lenses.push(new DartCodeLens(range, 'references', document.uri, symbol, abstract));
      }
      if (wantsImplementations && abstract) {
        lenses.push(new DartCodeLens(range, 'implementations', document.uri, symbol, abstract));
      }
      if (wantsContributors) {
        lenses.push(new DartCodeLens(range, 'contributors', document.uri, symbol, abstract));
      }
    }
    return lenses;
  }

  async resolveCodeLens(lens: vscode.CodeLens): Promise<vscode.CodeLens> {
    if (!(lens instanceof DartCodeLens)) {
      return lens;
    }

    try {
      switch (lens.kind) {
        case 'references':
          await this.resolveReferences(lens);
          break;
        case 'implementations':
          await this.resolveImplementations(lens);
          break;
        case 'contributors':
          await this.resolveContributors(lens);
          break;
      }
    } catch (error) {
      log.debug(`Could not resolve ${lens.kind} lens: ${String(error)}`);
    }

    return lens;
  }

  private async resolveReferences(lens: DartCodeLens): Promise<void> {
    const locations =
      (await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeReferenceProvider',
        lens.uri,
        lens.symbol.selectionRange.start
      )) ?? [];

    const usages = locations.filter(
      (location) =>
        !(location.uri.toString() === lens.uri.toString() && location.range.isEqual(lens.symbol.selectionRange))
    );
    const testUsages = usages.filter((location) => isTestFile(location.uri)).length;
    const total = Math.min(usages.length, MAX_USAGES);

    let title: string;
    if (total === 0) {
      if (lens.abstract) {
        // Abstract members are expected to have no direct usages; leaving the
        // command unset hides the lens entirely.
        return;
      }
      title = 'No usages';
    } else {
      title = total === 1 ? '1 usage' : `${total}${usages.length > MAX_USAGES ? '+' : ''} usages`;
      if (testUsages > 0) {
        title += ` (${testUsages} in tests)`;
      }
    }

    lens.command = {
      title,
      command: 'flutterEnhancementSuite.showReferences',
      arguments: [lens.uri, lens.symbol.selectionRange.start, usages],
    };
  }

  private async resolveImplementations(lens: DartCodeLens): Promise<void> {
    const locations =
      (await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeImplementationProvider',
        lens.uri,
        lens.symbol.selectionRange.start
      )) ?? [];

    const implementations = locations.filter(
      (location) =>
        !(location.uri.toString() === lens.uri.toString() && location.range.isEqual(lens.symbol.selectionRange))
    );
    if (implementations.length === 0) {
      return;
    }

    const inTests = implementations.filter((location) => isTestFile(location.uri)).length;
    let title = implementations.length === 1 ? '1 implementation' : `${implementations.length} implementations`;
    if (inTests > 0) {
      title += ` (${inTests} in tests)`;
    }

    lens.command = {
      title,
      command: 'flutterEnhancementSuite.showImplementations',
      arguments: [lens.uri, lens.symbol.selectionRange.start, implementations],
    };
  }

  private async resolveContributors(lens: DartCodeLens): Promise<void> {
    const key = lens.uri.toString();
    let blame = this.blameCache.get(key);
    if (!blame) {
      blame = blameFile(lens.uri.fsPath);
      this.blameCache.set(key, blame);
    }

    const fileBlame = await blame;
    if (!fileBlame) {
      return;
    }

    const entries = entriesInRange(fileBlame, lens.symbol.range.start.line + 1, lens.symbol.range.end.line + 1);
    if (entries.length === 0) {
      return;
    }

    const newest = entries.reduce((latest, entry) => (entry.timestamp > latest.timestamp ? entry : latest));
    const authors = new Set(entries.map((entry) => entry.author));
    const others = authors.size - 1;

    lens.command = {
      title: `${newest.author}, ${formatRelativeTime(newest.timestamp)}${others > 0 ? ` (+${others})` : ''}`,
      command: 'flutterEnhancementSuite.showBlame',
      arguments: [lens.uri, entries],
    };
  }
}

export function registerDartCodeLens(context: vscode.ExtensionContext): void {
  const provider = new DartCodeLensProvider();

  context.subscriptions.push(
    provider,
    vscode.languages.registerCodeLensProvider({ language: 'dart' }, provider),
    onConfigChanged(() => provider.refresh()),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.languageId === 'dart') {
        provider.refresh();
      }
    }),
    vscode.commands.registerCommand(
      'flutterEnhancementSuite.showReferences',
      async (uri: vscode.Uri, position: vscode.Position, locations: SerializedLocation[]) => {
        if (locations.length === 0) {
          void vscode.window.showInformationMessage('No usages found.');
          return;
        }
        await vscode.commands.executeCommand(
          'editor.action.showReferences',
          vscode.Uri.parse(String(uri)),
          new vscode.Position(position.line, position.character),
          locations.map(toLocation)
        );
      }
    ),
    vscode.commands.registerCommand(
      'flutterEnhancementSuite.showImplementations',
      async (uri: vscode.Uri, position: vscode.Position, locations: SerializedLocation[]) => {
        await vscode.commands.executeCommand(
          'editor.action.showReferences',
          vscode.Uri.parse(String(uri)),
          new vscode.Position(position.line, position.character),
          locations.map(toLocation)
        );
      }
    ),
    vscode.commands.registerCommand(
      'flutterEnhancementSuite.showBlame',
      async (_uri: vscode.Uri, entries: { author: string; timestamp: number; summary: string; commit: string }[]) => {
        const seen = new Set<string>();
        const items = entries
          .filter((entry) => (seen.has(entry.commit) ? false : (seen.add(entry.commit), true)))
          .sort((a, b) => b.timestamp - a.timestamp)
          .map((entry) => ({
            label: entry.author,
            description: formatRelativeTime(entry.timestamp),
            detail: `${entry.commit.slice(0, 8)} · ${entry.summary}`,
          }));
        await vscode.window.showQuickPick(items, { title: 'Code contributors', matchOnDetail: true });
      }
    )
  );
}
