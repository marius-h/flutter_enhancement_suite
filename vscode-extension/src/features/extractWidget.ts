import * as vscode from 'vscode';
import * as path from 'node:path';
import { getDartProjectName, findPubRoot } from '../util/flutter';
import { toSnakeCase } from '../util/strings';
import { log } from '../util/log';

/**
 * "Extract Widget to File".
 *
 * Port of `refactoring/ExtractWidgetToFileAction.kt` and
 * `refactoring/ExtractWidgetDialog.kt`.
 *
 * The IntelliJ plugin ran the Flutter plugin's `ExtractWidgetRefactoring` and
 * then listened for the new class appearing in the PSI tree to move it into its
 * own file. The same two steps happen here: the Dart extension's
 * `refactor.extract` code action performs the extraction (and asks for the
 * widget name), then the class that appeared is moved into a new file and
 * imported back.
 */

const NEW_CLASS_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 150;

async function classSymbols(uri: vscode.Uri): Promise<vscode.DocumentSymbol[]> {
  const symbols =
    (await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', uri)) ?? [];
  return symbols.filter((symbol) => symbol.kind === vscode.SymbolKind.Class);
}

async function waitForNewClass(uri: vscode.Uri, before: Set<string>): Promise<vscode.DocumentSymbol | undefined> {
  const deadline = Date.now() + NEW_CLASS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const added = (await classSymbols(uri)).find((symbol) => !before.has(symbol.name));
    if (added) {
      return added;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return undefined;
}

/** Builds the import the original file needs to keep compiling. */
export function buildImportPath(projectName: string | undefined, pubRootDir: string, newFilePath: string): string {
  const relativeToRoot = path.relative(pubRootDir, newFilePath).split(path.sep).join('/');
  if (projectName && relativeToRoot.startsWith('lib/')) {
    return `package:${projectName}/${relativeToRoot.slice('lib/'.length)}`;
  }
  return `./${path.basename(newFilePath)}`;
}

function collectImports(document: vscode.TextDocument): string[] {
  const imports: string[] = [];
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    if (/^\s*import\s+['"]/.test(text)) {
      imports.push(text.trim());
    } else if (/^\s*(class|mixin|enum|extension|void|final|const)\b/.test(text)) {
      break;
    }
  }
  return imports;
}

function importInsertPosition(document: vscode.TextDocument): vscode.Position {
  let lastImportLine = -1;
  for (let line = 0; line < document.lineCount; line++) {
    if (/^\s*import\s+['"]/.test(document.lineAt(line).text)) {
      lastImportLine = line;
    } else if (lastImportLine >= 0 && document.lineAt(line).text.trim() !== '') {
      break;
    }
  }
  return lastImportLine >= 0 ? new vscode.Position(lastImportLine + 1, 0) : new vscode.Position(0, 0);
}

async function moveClassToOwnFile(uri: vscode.Uri, className: string): Promise<vscode.Uri | undefined> {
  const document = await vscode.workspace.openTextDocument(uri);
  const symbol = (await classSymbols(uri)).find((candidate) => candidate.name === className);
  if (!symbol) {
    return undefined;
  }

  const directory = path.dirname(uri.fsPath);
  const newFilePath = path.join(directory, `${toSnakeCase(className)}.dart`);
  const newUri = vscode.Uri.file(newFilePath);

  try {
    await vscode.workspace.fs.stat(newUri);
    void vscode.window.showErrorMessage(`${path.basename(newFilePath)} already exists - the widget was kept in place.`);
    return undefined;
  } catch {
    // Good: the target file is free.
  }

  const pubspecUri = await findPubRoot(uri);
  const projectName = await getDartProjectName(uri);
  const importPath = buildImportPath(
    projectName,
    pubspecUri ? path.dirname(pubspecUri.fsPath) : directory,
    newFilePath
  );

  const classText = document.getText(symbol.range);
  const imports = collectImports(document);
  const newFileContents = `${imports.join('\n')}\n\n${classText}\n`;

  // Remove the class from the original file including the blank lines above it.
  let startLine = symbol.range.start.line;
  while (startLine > 0 && document.lineAt(startLine - 1).text.trim() === '') {
    startLine--;
  }
  const lastLine = document.lineCount - 1;
  const removalEnd =
    symbol.range.end.line >= lastLine
      ? document.lineAt(lastLine).range.end
      : new vscode.Position(symbol.range.end.line + 1, 0);
  const removalRange = new vscode.Range(new vscode.Position(startLine, 0), removalEnd);

  const edit = new vscode.WorkspaceEdit();
  edit.createFile(newUri, { overwrite: false, contents: Buffer.from(newFileContents, 'utf8') });
  edit.delete(uri, removalRange);
  edit.insert(uri, importInsertPosition(document), `import '${importPath}';\n`);

  if (!(await vscode.workspace.applyEdit(edit))) {
    void vscode.window.showErrorMessage('Could not move the extracted widget into its own file.');
    return undefined;
  }

  await document.save();

  const newDocument = await vscode.workspace.openTextDocument(newUri);
  const newEditor = await vscode.window.showTextDocument(newDocument, { preview: false });
  await vscode.commands.executeCommand('editor.action.formatDocument');
  await vscode.commands.executeCommand('editor.action.organizeImports');
  await newDocument.save();
  newEditor.revealRange(new vscode.Range(0, 0, 0, 0));

  return newUri;
}

async function extractWidgetToFile(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'dart') {
    void vscode.window.showWarningMessage('Open a Dart file and select the widget you want to extract.');
    return;
  }

  const uri = editor.document.uri;
  const selection = editor.selection.isEmpty
    ? editor.document.getWordRangeAtPosition(editor.selection.active) ?? editor.selection
    : editor.selection;

  let actions: vscode.CodeAction[] | undefined;
  try {
    actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      'vscode.executeCodeActionProvider',
      uri,
      selection,
      vscode.CodeActionKind.RefactorExtract.value,
      20
    );
  } catch (error) {
    log.error('Could not query refactorings', error);
  }

  const extract = actions?.find((action) => /extract\s+widget/i.test(action.title));
  if (!extract) {
    void vscode.window.showWarningMessage(
      'The Dart extension did not offer "Extract Widget" here. Select a widget expression inside a build method and try again.'
    );
    return;
  }

  const before = new Set((await classSymbols(uri)).map((symbol) => symbol.name));

  if (extract.edit) {
    await vscode.workspace.applyEdit(extract.edit);
  }
  if (extract.command) {
    await vscode.commands.executeCommand(extract.command.command, ...(extract.command.arguments ?? []));
  }

  const added = await waitForNewClass(uri, before);
  if (!added) {
    // The user dismissed the Dart extension's name prompt.
    return;
  }

  const newUri = await moveClassToOwnFile(uri, added.name);
  if (newUri) {
    void vscode.window.setStatusBarMessage(
      `Extracted ${added.name} to ${vscode.workspace.asRelativePath(newUri)}`,
      5_000
    );
  }
}

export function registerExtractWidget(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('flutterEnhancementSuite.extractWidgetToFile', extractWidgetToFile)
  );
}
