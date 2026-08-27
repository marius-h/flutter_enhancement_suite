import * as vscode from 'vscode';

export const CONFIG_SECTION = 'flutterEnhancementSuite';

function read<T>(key: string, fallback: T, scope?: vscode.Uri): T {
  return vscode.workspace.getConfiguration(CONFIG_SECTION, scope).get<T>(key, fallback);
}

export const config = {
  pubspecCompletionEnabled: (scope?: vscode.Uri) => read('pubspec.completion.enabled', true, scope),
  runPubGetOnInsert: (scope?: vscode.Uri) => read('pubspec.completion.runPubGetOnInsert', true, scope),
  updateChecksEnabled: (scope?: vscode.Uri) => read('pubspec.updateChecks.enabled', true, scope),
  includePrereleases: (scope?: vscode.Uri) => read('pubspec.updateChecks.includePrereleases', false, scope),
  documentationEnabled: (scope?: vscode.Uri) => read('pubspec.documentation.enabled', true, scope),
  changelogEnabled: (scope?: vscode.Uri) => read('pubspec.changelog.enabled', true, scope),
  parameterHintsEnabled: (scope?: vscode.Uri) => read('parameterHints.enabled', true, scope),
  parameterHintsBlackList: (scope?: vscode.Uri) =>
    read<string[]>('parameterHints.blackList', ['dart.core', '(fn)', '(a)', '(a, b)'], scope),
  typeHintsEnabled: (scope?: vscode.Uri) => read('typeHints.enabled', true, scope),
  typeHintsBeforeIdentifier: (scope?: vscode.Uri) => read('typeHints.insertBeforeIdentifier', true, scope),
  referencesCodeLensEnabled: (scope?: vscode.Uri) => read('codeLens.references.enabled', true, scope),
  implementationsCodeLensEnabled: (scope?: vscode.Uri) => read('codeLens.implementations.enabled', true, scope),
  contributorsCodeLensEnabled: (scope?: vscode.Uri) => read('codeLens.contributors.enabled', true, scope),
  gutterIconsEnabled: (scope?: vscode.Uri) => read('icons.gutterPreviews.enabled', true, scope),
  iconHoverPreviewsEnabled: (scope?: vscode.Uri) => read('icons.hoverPreviews.enabled', true, scope),
  visibilityIntentionsEnabled: (scope?: vscode.Uri) => read('visibilityIntentions.enabled', true, scope),
  postfixCompletionEnabled: (scope?: vscode.Uri) => read('postfixCompletion.enabled', true, scope),
  customTemplatesPath: (scope?: vscode.Uri) => read('customTemplatesPath', '.flutter_file_templates', scope),
  githubToken: () => read('github.token', ''),
};

/** Fires whenever any setting of this extension changed. */
export function onConfigChanged(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration(CONFIG_SECTION)) {
      listener();
    }
  });
}
