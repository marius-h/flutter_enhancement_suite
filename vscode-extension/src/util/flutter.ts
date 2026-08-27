import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { getProjectName, isFlutterProject } from './pubspec';
import { log } from './log';

const execFileAsync = promisify(execFile);

/**
 * Port of `utils/FlutterProjectUtils.kt` and the SDK parts of
 * `utils/VersionUtils.kt`.
 */

export const PUBSPEC_FILE_NAME = 'pubspec.yaml';

export function isPubspec(document: vscode.TextDocument | vscode.Uri): boolean {
  const uri = 'uri' in document ? document.uri : document;
  return path.basename(uri.fsPath) === PUBSPEC_FILE_NAME;
}

export function isDartFile(document: vscode.TextDocument | vscode.Uri): boolean {
  const uri = 'uri' in document ? document.uri : document;
  return uri.fsPath.endsWith('.dart');
}

/** Walks up from `uri` until a `pubspec.yaml` is found - the equivalent of `PubRoot.forDescendant`. */
export async function findPubRoot(uri: vscode.Uri): Promise<vscode.Uri | undefined> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
  const stopAt = workspaceFolder ? path.dirname(workspaceFolder.uri.fsPath) : path.parse(uri.fsPath).root;

  let current = uri.fsPath;
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.Directory) {
      current = path.dirname(current);
    }
  } catch {
    current = path.dirname(current);
  }

  while (current && current !== stopAt && current !== path.dirname(current)) {
    const candidate = vscode.Uri.file(path.join(current, PUBSPEC_FILE_NAME));
    try {
      await vscode.workspace.fs.stat(candidate);
      return candidate;
    } catch {
      current = path.dirname(current);
    }
  }

  return undefined;
}

async function readPubspec(pubspecUri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === pubspecUri.toString());
  if (open) {
    return open.getText();
  }
  return Buffer.from(await vscode.workspace.fs.readFile(pubspecUri)).toString('utf8');
}

/** Dart package name declared in the closest pubspec, used to build `package:` imports. */
export async function getDartProjectName(uri: vscode.Uri): Promise<string | undefined> {
  const pubspecUri = await findPubRoot(uri);
  if (!pubspecUri) {
    return undefined;
  }
  return getProjectName(await readPubspec(pubspecUri));
}

/**
 * Runs `flutter pub get` (or `dart pub get`) for the project owning `uri`.
 *
 * The Dart extension exposes the same thing as `dart.getPackages`, which
 * respects the user's configured SDK, so that is preferred; a shell task is
 * used as a fallback.
 */
export async function runPubGet(uri: vscode.Uri): Promise<void> {
  const pubspecUri = await findPubRoot(uri);
  if (!pubspecUri) {
    void vscode.window.showWarningMessage('Unable to find a pubspec.yaml file in your project.');
    return;
  }

  await vscode.workspace.saveAll(false);

  try {
    await vscode.commands.executeCommand('dart.getPackages', pubspecUri);
    return;
  } catch (error) {
    log.debug(`dart.getPackages unavailable, falling back to a shell task: ${String(error)}`);
  }

  const useFlutter = isFlutterProject(await readPubspec(pubspecUri));
  const cwd = path.dirname(pubspecUri.fsPath);
  const task = new vscode.Task(
    { type: 'shell' },
    vscode.workspace.getWorkspaceFolder(pubspecUri) ?? vscode.TaskScope.Workspace,
    'pub get',
    'Flutter Enhancement Suite',
    new vscode.ShellExecution(useFlutter ? 'flutter pub get' : 'dart pub get', { cwd })
  );
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Silent, panel: vscode.TaskPanelKind.Shared };
  await vscode.tasks.executeTask(task);
}

/** Port of `getFlutterVersion(sdk)` - used by the bug report command. */
export async function getFlutterVersion(cwd?: string): Promise<string | undefined> {
  const command = process.platform === 'win32' ? 'flutter.bat' : 'flutter';
  try {
    const { stdout } = await execFileAsync(command, ['--version'], { cwd, timeout: 10_000, windowsHide: true });
    return stdout.trim();
  } catch (error) {
    log.debug(`Could not determine the Flutter version: ${String(error)}`);
    return undefined;
  }
}

/** `true` when the given file belongs to a test suite (port of `DartTestSourcesFilter`). */
export function isTestFile(uri: vscode.Uri): boolean {
  const normalized = uri.fsPath.split(path.sep).join('/');
  return /(^|\/)(test|integration_test|test_driver)\//.test(normalized) || /_test\.dart$/.test(normalized);
}
