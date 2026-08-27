import * as vscode from 'vscode';
import * as path from 'node:path';
import { toSnakeCase, toUpperCamelCase } from '../util/strings';
import { config } from '../util/config';
import { log } from '../util/log';

/**
 * "New Flutter Widget" file creation.
 *
 * Port of `actions/NewFlutterWidgetAction.kt` and
 * `actions/CustomFlutterTemplateManager.kt`. The built-in templates live in
 * `templates/`; user templates are still read from `.flutter_file_templates`
 * inside the workspace, and the Velocity boilerplate IntelliJ needed to build
 * `${CamelCaseName}` is stripped so existing templates keep working.
 */

interface WidgetTemplate {
  readonly label: string;
  readonly description: string;
  readonly fileName: string;
  readonly custom: boolean;
}

const BUILT_IN_TEMPLATES: WidgetTemplate[] = [
  {
    label: 'Stateless widget',
    description: 'A widget that never changes its own state',
    fileName: 'stateless_widget.dart.tpl',
    custom: false,
  },
  {
    label: 'Stateful widget',
    description: 'A widget with a mutable State object',
    fileName: 'stateful_widget.dart.tpl',
    custom: false,
  },
  {
    label: 'Stateful widget with AnimationController',
    description: 'A stateful widget wired up with a SingleTickerProviderStateMixin',
    fileName: 'animated_widget.dart.tpl',
    custom: false,
  },
  {
    label: 'Inherited widget',
    description: 'Propagates data down the widget tree',
    fileName: 'inherited_widget.dart.tpl',
    custom: false,
  },
];

/**
 * Renders a template.
 *
 * Supports `${CamelCaseName}` / `$CamelCaseName` and `${NAME}` / `$NAME` and
 * removes the Velocity directives (`#set`, `#foreach`, `#end`, `#parse`) that
 * IntelliJ templates use to derive the class name.
 */
export function renderTemplate(template: string, snakeName: string): string {
  const camelName = toUpperCamelCase(snakeName);
  const now = new Date();

  return template
    .split(/\r?\n/)
    .filter((line) => !/^\s*#(set|foreach|end|parse|if|else|elseif)\b/.test(line))
    .join('\n')
    .replace(/\$\{?CamelCaseName\}?/g, camelName)
    .replace(/\$\{?NAME\}?/g, snakeName)
    .replace(/\$\{?DATE\}?/g, now.toLocaleDateString())
    .replace(/\$\{?TIME\}?/g, now.toLocaleTimeString())
    .replace(/\$\{?YEAR\}?/g, String(now.getFullYear()))
    .replace(/^\n+/, '');
}

async function findCustomTemplates(scope: vscode.Uri): Promise<WidgetTemplate[]> {
  const folder = vscode.workspace.getWorkspaceFolder(scope);
  if (!folder) {
    return [];
  }

  const directory = vscode.Uri.joinPath(folder.uri, config.customTemplatesPath(scope));
  try {
    const entries = await vscode.workspace.fs.readDirectory(directory);
    return entries
      .filter(([, type]) => type === vscode.FileType.File)
      .map(([name]) => ({
        label: toUpperCamelCase(name.split('.')[0]).replace(/([a-z])([A-Z])/g, '$1 $2'),
        description: 'Custom template',
        fileName: vscode.Uri.joinPath(directory, name).fsPath,
        custom: true,
      }));
  } catch {
    return [];
  }
}

async function readTemplate(context: vscode.ExtensionContext, template: WidgetTemplate): Promise<string> {
  const uri = template.custom
    ? vscode.Uri.file(template.fileName)
    : vscode.Uri.joinPath(context.extensionUri, 'templates', template.fileName);
  return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
}

async function resolveTargetDirectory(contextUri?: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (contextUri) {
    try {
      const stat = await vscode.workspace.fs.stat(contextUri);
      return stat.type === vscode.FileType.Directory ? contextUri : vscode.Uri.file(path.dirname(contextUri.fsPath));
    } catch {
      // Fall through to the editor / workspace based guesses.
    }
  }

  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document.uri.scheme === 'file') {
    return vscode.Uri.file(path.dirname(editor.document.uri.fsPath));
  }

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return undefined;
  }

  const lib = vscode.Uri.joinPath(folder.uri, 'lib');
  try {
    await vscode.workspace.fs.stat(lib);
    return lib;
  } catch {
    return folder.uri;
  }
}

async function createWidget(context: vscode.ExtensionContext, contextUri?: vscode.Uri): Promise<void> {
  const directory = await resolveTargetDirectory(contextUri);
  if (!directory) {
    void vscode.window.showWarningMessage('Open a folder before creating a widget.');
    return;
  }

  const templates = [...BUILT_IN_TEMPLATES, ...(await findCustomTemplates(directory))];
  const picked = await vscode.window.showQuickPick(
    templates.map((template) => ({ label: template.label, detail: template.description, template })),
    { title: 'New Flutter Widget', placeHolder: 'Select the type of widget' }
  );
  if (!picked) {
    return;
  }

  const name = await vscode.window.showInputBox({
    title: 'New Flutter Widget',
    prompt: `Name of the widget (created in ${vscode.workspace.asRelativePath(directory)})`,
    placeHolder: 'MyAwesomeWidget',
    validateInput: (value) =>
      /^[A-Za-z][A-Za-z0-9_ ]*$/.test(value.trim()) ? undefined : 'Use letters, digits and underscores only.',
  });
  if (!name) {
    return;
  }

  const snakeName = toSnakeCase(name.trim());
  const target = vscode.Uri.joinPath(directory, `${snakeName}.dart`);

  try {
    await vscode.workspace.fs.stat(target);
    void vscode.window.showErrorMessage(`${snakeName}.dart already exists.`);
    return;
  } catch {
    // The file does not exist yet, which is what we want.
  }

  try {
    const contents = renderTemplate(await readTemplate(context, picked.template), snakeName);
    await vscode.workspace.fs.writeFile(target, Buffer.from(contents, 'utf8'));
    const document = await vscode.workspace.openTextDocument(target);
    await vscode.window.showTextDocument(document);
  } catch (error) {
    log.error('Could not create the widget', error);
    void vscode.window.showErrorMessage(`Could not create the widget: ${String(error)}`);
  }
}

export function registerNewWidget(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('flutterEnhancementSuite.newWidget', (uri?: vscode.Uri) =>
      createWidget(context, uri)
    )
  );
}
