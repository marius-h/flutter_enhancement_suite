import * as vscode from 'vscode';
import { IconPacks } from './iconPacks';
import { scanIconReferences } from './iconScanner';
import { config, onConfigChanged } from '../../util/config';
import { isDartFile } from '../../util/flutter';

/**
 * Shows icon previews in the gutter and on hover.
 *
 * Port of `editor/FlutterEditorAnnotator.kt` + `editor/FlutterIconRenderer.kt`
 * (gutter icons) and of `completion/FlutterIconCompletionContributor.kt`, whose
 * completion-popup icons have no VS Code equivalent - VS Code only allows the
 * fixed `CompletionItemKind` icons - so the preview is offered on hover, where
 * it is also reachable from the completion documentation flyout.
 */

const RENDER_DEBOUNCE_MS = 150;
/** Generated icon files are huge, so only the area around the viewport is decorated. */
const VISIBLE_RANGE_PADDING_LINES = 200;

class GutterIconDecorator {
  /** One decoration type per icon file; created lazily and reused. */
  private readonly types = new Map<string, vscode.TextEditorDecorationType>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly packs: IconPacks) {}

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    for (const type of this.types.values()) {
      type.dispose();
    }
    this.types.clear();
  }

  private typeFor(iconPath: string): vscode.TextEditorDecorationType {
    let type = this.types.get(iconPath);
    if (!type) {
      type = vscode.window.createTextEditorDecorationType({
        gutterIconPath: vscode.Uri.file(iconPath),
        gutterIconSize: 'contain',
      });
      this.types.set(iconPath, type);
    }
    return type;
  }

  schedule(editor: vscode.TextEditor): void {
    const key = editor.document.uri.toString();
    const existing = this.timers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.render(editor);
      }, RENDER_DEBOUNCE_MS)
    );
  }

  render(editor: vscode.TextEditor): void {
    if (!isDartFile(editor.document)) {
      return;
    }

    const enabled = config.gutterIconsEnabled(editor.document.uri);
    const byIcon = new Map<string, vscode.Range[]>();

    if (enabled) {
      for (const visible of this.scanRanges(editor)) {
        for (const reference of scanIconReferences(editor.document, this.packs, visible)) {
          const ranges = byIcon.get(reference.iconPath) ?? [];
          // Gutter icons are per line, so one range per line is enough.
          if (!ranges.some((range) => range.start.line === reference.range.start.line)) {
            ranges.push(reference.range);
          }
          byIcon.set(reference.iconPath, ranges);
        }
      }
    }

    for (const [iconPath, ranges] of byIcon) {
      editor.setDecorations(this.typeFor(iconPath), ranges);
    }
    for (const [iconPath, type] of this.types) {
      if (!byIcon.has(iconPath)) {
        editor.setDecorations(type, []);
      }
    }
  }

  /** The visible ranges of an editor, padded so scrolling stays smooth. */
  private scanRanges(editor: vscode.TextEditor): vscode.Range[] {
    const lastLine = Math.max(0, editor.document.lineCount - 1);
    const ranges = editor.visibleRanges.length > 0 ? editor.visibleRanges : [new vscode.Range(0, 0, lastLine, 0)];
    return ranges.map(
      (range) =>
        new vscode.Range(
          Math.max(0, range.start.line - VISIBLE_RANGE_PADDING_LINES),
          0,
          Math.min(lastLine, range.end.line + VISIBLE_RANGE_PADDING_LINES),
          editor.document.lineAt(Math.min(lastLine, range.end.line + VISIBLE_RANGE_PADDING_LINES)).text.length
        )
    );
  }

  renderVisible(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      if (isDartFile(editor.document)) {
        this.render(editor);
      }
    }
  }
}

class IconHoverProvider implements vscode.HoverProvider {
  constructor(private readonly packs: IconPacks) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (!config.iconHoverPreviewsEnabled(document.uri)) {
      return undefined;
    }

    const line = new vscode.Range(position.line, 0, position.line, document.lineAt(position.line).text.length);
    const reference = scanIconReferences(document, this.packs, line).find((candidate) =>
      candidate.range.contains(position)
    );
    if (!reference) {
      return undefined;
    }

    const dataUri = reference.pack.dataUri(reference.name);
    const markdown = new vscode.MarkdownString(
      dataUri
        ? `![${reference.name}](${dataUri}|width=32,height=32)\n\n\`${reference.label}\``
        : `\`${reference.label}\``
    );
    markdown.supportHtml = false;
    return new vscode.Hover(markdown, reference.range);
  }
}

export function registerIconPreviews(context: vscode.ExtensionContext): IconPacks {
  const packs = new IconPacks(context.extensionUri);
  const decorator = new GutterIconDecorator(packs);
  context.subscriptions.push(decorator);

  context.subscriptions.push(
    vscode.languages.registerHoverProvider({ language: 'dart' }, new IconHoverProvider(packs)),
    vscode.window.onDidChangeVisibleTextEditors(() => decorator.renderVisible()),
    vscode.window.onDidChangeTextEditorVisibleRanges((event) => decorator.schedule(event.textEditor)),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        decorator.schedule(editor);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document === event.document) {
          decorator.schedule(editor);
        }
      }
    }),
    onConfigChanged(() => decorator.renderVisible())
  );

  decorator.renderVisible();
  return packs;
}
