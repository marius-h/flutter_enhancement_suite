import * as vscode from 'vscode';
import { initLogger, log } from './util/log';
import { setUserAgent } from './api/http';
import { clearCaches } from './api/pubApi';
import { runPubGet } from './util/flutter';
import { registerPubspecCompletion } from './features/pubspecCompletion';
import { registerPubspecUpdates } from './features/pubspecUpdates';
import { registerPubspecHover } from './features/pubspecHover';
import { registerPubspecLinks } from './features/pubspecLinks';
import { registerIconPreviews } from './features/icons/iconPreviews';
import { registerTypeHints } from './features/inlayHints/typeHints';
import { registerParameterHints } from './features/inlayHints/parameterHints';
import { registerDartCodeLens } from './features/codeLens/dartCodeLens';
import { registerVisibilityActions } from './features/visibility';
import { registerExtractWidget } from './features/extractWidget';
import { registerNewWidget } from './features/newWidget';
import { registerPostfixCompletion } from './features/postfixCompletion';
import { registerBugReport } from './features/bugReport';

export function activate(context: vscode.ExtensionContext): void {
  initLogger(context);

  const version = context.extension.packageJSON.version as string;
  setUserAgent(`flutter-enhancement-suite/${version} (VS Code ${vscode.version})`);
  log.info(`Flutter Enhancement Suite ${version} activated`);

  // pubspec.yaml
  registerPubspecCompletion(context);
  registerPubspecUpdates(context);
  registerPubspecHover(context);
  registerPubspecLinks(context);

  // Dart editor features
  registerIconPreviews(context);
  registerTypeHints(context);
  registerParameterHints(context);
  registerDartCodeLens(context);
  registerVisibilityActions(context);
  registerPostfixCompletion(context);

  // Commands
  registerNewWidget(context);
  registerExtractWidget(context);
  registerBugReport(context);

  context.subscriptions.push(
    vscode.commands.registerCommand('flutterEnhancementSuite.runPubGet', async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri ?? vscode.workspace.workspaceFolders?.[0]?.uri;
      if (!target) {
        void vscode.window.showWarningMessage('Open a Flutter or Dart project first.');
        return;
      }
      await runPubGet(target);
    }),
    vscode.commands.registerCommand('flutterEnhancementSuite.clearCaches', () => {
      clearCaches();
      void vscode.window.showInformationMessage('pub.dev cache cleared.');
    })
  );
}

export function deactivate(): void {
  // Everything is registered through `context.subscriptions`.
}
