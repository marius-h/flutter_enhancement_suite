import * as vscode from 'vscode';
import { getPackageLatestVersion } from '../api/pubApi';
import { config } from '../util/config';
import { isPubspec, runPubGet } from '../util/flutter';
import { parseRemoteDependencies, type DependencyEntry } from '../util/pubspec';
import { applyConstraintOperator, isNewerVersion, versionFromConstraint } from '../util/version';
import { log } from '../util/log';

/**
 * Marks outdated dependencies in pubspec.yaml and offers a quick fix.
 *
 * Port of `inspections/PackageUpdateExternalAnnotator.kt` and
 * `inspections/DependencyQuickFix.kt`.
 */

const DIAGNOSTIC_SOURCE = 'Flutter Enhancement Suite';
const OUTDATED_CODE = 'outdated-package';
const DEBOUNCE_MS = 800;
const UPDATE_COMMAND = 'flutterEnhancementSuite.updatePackage';

interface OutdatedPackage {
  entry: DependencyEntry;
  latestVersion: string;
}

interface PendingUpdate {
  readonly packageName: string;
  readonly latestVersion: string;
  readonly line: number;
  readonly startCharacter: number;
  readonly endCharacter: number;
}

function toDiagnostic(update: PendingUpdate): vscode.Diagnostic {
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(update.line, update.startCharacter, update.line, update.endCharacter),
    `There's a new version available: ${update.latestVersion}`,
    vscode.DiagnosticSeverity.Information
  );
  diagnostic.source = DIAGNOSTIC_SOURCE;
  diagnostic.code = OUTDATED_CODE;
  return diagnostic;
}

export async function findOutdatedPackages(
  document: vscode.TextDocument,
  token?: vscode.CancellationToken
): Promise<OutdatedPackage[]> {
  const includePrereleases = config.includePrereleases(document.uri);
  const entries = parseRemoteDependencies(document.getText());

  const results = await Promise.all(
    entries.map(async (entry) => {
      const current = entry.constraint ? versionFromConstraint(entry.constraint) : undefined;
      if (!current) {
        return undefined;
      }
      try {
        const latest = await getPackageLatestVersion(entry.name, includePrereleases, token);
        if (!latest || !isNewerVersion(current, latest)) {
          return undefined;
        }
        return { entry, latestVersion: latest } satisfies OutdatedPackage;
      } catch (error) {
        log.debug(`Could not check ${entry.name}: ${String(error)}`);
        return undefined;
      }
    })
  );

  return results.filter((result): result is OutdatedPackage => result !== undefined);
}

function rangeOf(entry: DependencyEntry): vscode.Range {
  if (entry.constraintStart !== undefined && entry.constraintEnd !== undefined) {
    return new vscode.Range(entry.line, entry.constraintStart, entry.line, entry.constraintEnd);
  }
  return new vscode.Range(entry.line, entry.nameStart, entry.line, entry.nameEnd);
}

class PubspecUpdateChecker {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('flutterEnhancementSuite');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly inFlight = new Map<string, vscode.CancellationTokenSource>();
  /** Diagnostics lose their identity on the way through the API, so the payload is kept here. */
  private readonly pending = new Map<string, PendingUpdate[]>();

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    for (const source of this.inFlight.values()) {
      source.cancel();
      source.dispose();
    }
    this.diagnostics.dispose();
  }

  clear(document: vscode.TextDocument): void {
    this.diagnostics.delete(document.uri);
    this.pending.delete(document.uri.toString());
  }

  schedule(document: vscode.TextDocument, delay = DEBOUNCE_MS): void {
    if (!isPubspec(document)) {
      return;
    }
    const key = document.uri.toString();
    const existing = this.timers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.refresh(document);
      }, delay)
    );
  }

  async refresh(document: vscode.TextDocument): Promise<void> {
    if (!isPubspec(document)) {
      return;
    }
    if (!config.updateChecksEnabled(document.uri)) {
      this.diagnostics.delete(document.uri);
      this.pending.delete(document.uri.toString());
      return;
    }

    const key = document.uri.toString();
    this.inFlight.get(key)?.cancel();
    this.inFlight.get(key)?.dispose();
    const source = new vscode.CancellationTokenSource();
    this.inFlight.set(key, source);

    try {
      const outdated = await findOutdatedPackages(document, source.token);
      if (source.token.isCancellationRequested) {
        return;
      }
      const updates = outdated.map(({ entry, latestVersion }) => {
        const range = rangeOf(entry);
        return {
          packageName: entry.name,
          latestVersion,
          line: range.start.line,
          startCharacter: range.start.character,
          endCharacter: range.end.character,
        } satisfies PendingUpdate;
      });
      this.pending.set(document.uri.toString(), updates);
      this.diagnostics.set(document.uri, updates.map(toDiagnostic));
    } catch (error) {
      log.warn(`Update check failed: ${String(error)}`);
    } finally {
      if (this.inFlight.get(key) === source) {
        this.inFlight.delete(key);
      }
      source.dispose();
    }
  }

  refreshAllOpen(): void {
    for (const document of vscode.workspace.textDocuments) {
      if (isPubspec(document)) {
        this.schedule(document, 0);
      }
    }
  }

  outdatedFor(uri: vscode.Uri): PendingUpdate[] {
    return this.pending.get(uri.toString()) ?? [];
  }
}

class UpdatePackageActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  constructor(private readonly checker: PubspecUpdateChecker) {}

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    const all = this.checker.outdatedFor(document.uri);
    const relevant = all.filter((update) => {
      const updateRange = new vscode.Range(update.line, update.startCharacter, update.line, update.endCharacter);
      return updateRange.intersection(range) !== undefined || update.line === range.start.line;
    });

    for (const update of relevant) {
      for (const runPubGetAfterwards of [true, false]) {
        const action = new vscode.CodeAction(
          runPubGetAfterwards
            ? `Update ${update.packageName} to ${update.latestVersion}`
            : `Update ${update.packageName} without running pub get`,
          vscode.CodeActionKind.QuickFix
        );
        action.diagnostics = [toDiagnostic(update)];
        action.isPreferred = runPubGetAfterwards;
        action.command = {
          command: UPDATE_COMMAND,
          title: action.title,
          arguments: [document.uri, [update], runPubGetAfterwards],
        };
        actions.push(action);
      }
    }

    if (all.length > 1) {
      const updateAll = new vscode.CodeAction(
        `Update all ${all.length} outdated packages`,
        vscode.CodeActionKind.QuickFix
      );
      updateAll.command = {
        command: UPDATE_COMMAND,
        title: updateAll.title,
        arguments: [document.uri, all, true],
      };
      actions.push(updateAll);
    }

    return actions;
  }
}

async function applyUpdates(uri: vscode.Uri, updates: PendingUpdate[], runPubGetAfterwards: boolean): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const edit = new vscode.WorkspaceEdit();

  for (const update of updates) {
    const range = new vscode.Range(update.line, update.startCharacter, update.line, update.endCharacter);
    const currentText = document.getText(range);
    // The range covers the constraint; if it covers the name instead the
    // dependency had no inline version and is skipped.
    if (!/\d/.test(currentText)) {
      continue;
    }
    edit.replace(uri, range, applyConstraintOperator(currentText, update.latestVersion));
  }

  if (edit.size === 0) {
    return;
  }

  await vscode.workspace.applyEdit(edit);
  await document.save();

  if (runPubGetAfterwards) {
    await runPubGet(uri);
  }
}

export function registerPubspecUpdates(context: vscode.ExtensionContext): void {
  const checker = new PubspecUpdateChecker();
  context.subscriptions.push(checker);

  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      { language: 'yaml', pattern: '**/pubspec.yaml' },
      new UpdatePackageActionProvider(checker),
      { providedCodeActionKinds: UpdatePackageActionProvider.providedCodeActionKinds }
    ),
    vscode.commands.registerCommand(
      UPDATE_COMMAND,
      async (uri: vscode.Uri, updates: PendingUpdate[], runPubGetAfterwards: boolean) => {
        await applyUpdates(uri, updates, runPubGetAfterwards);
        const document = await vscode.workspace.openTextDocument(uri);
        checker.schedule(document, 0);
      }
    ),
    vscode.commands.registerCommand('flutterEnhancementSuite.updateAllPackages', async () => {
      const editor = vscode.window.activeTextEditor;
      const uri = editor && isPubspec(editor.document) ? editor.document.uri : undefined;
      if (!uri) {
        void vscode.window.showWarningMessage('Open a pubspec.yaml file to update its packages.');
        return;
      }
      const outdated = checker.outdatedFor(uri);
      if (outdated.length === 0) {
        void vscode.window.showInformationMessage('All packages are up to date.');
        return;
      }
      await applyUpdates(uri, outdated, true);
      checker.schedule(await vscode.workspace.openTextDocument(uri), 0);
    }),
    vscode.commands.registerCommand('flutterEnhancementSuite.checkPackageUpdates', () => {
      checker.refreshAllOpen();
    }),
    vscode.workspace.onDidOpenTextDocument((document) => checker.schedule(document, 0)),
    vscode.workspace.onDidChangeTextDocument((event) => checker.schedule(event.document)),
    vscode.workspace.onDidSaveTextDocument((document) => checker.schedule(document, 0)),
    vscode.workspace.onDidCloseTextDocument((document) => checker.clear(document))
  );

  checker.refreshAllOpen();
}
