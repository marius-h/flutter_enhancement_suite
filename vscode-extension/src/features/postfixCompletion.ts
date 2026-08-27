import * as vscode from 'vscode';
import { config } from '../util/config';
import { maskLiterals } from '../util/dartScan';

/**
 * Postfix completion for Dart, e.g. `value.var` -> `var name = value;`.
 *
 * Port of `templates/postfixtemplates/FlutterPostfixTemplateProvider.kt` and
 * the `VarPostfixTemplate` resource. IntelliJ resolved the target expression
 * through the PSI; here the expression in front of the dot is found by walking
 * backwards over balanced brackets.
 */

interface PostfixTemplate {
  readonly key: string;
  readonly description: string;
  /** Snippet inserted in place of `expression.<key>`. */
  readonly build: (expression: string) => vscode.SnippetString;
  /** Plain-text rendering used for the completion documentation. */
  readonly preview: (expression: string) => string;
}

function declaration(keyword: 'var' | 'final' | 'const'): PostfixTemplate {
  return {
    key: keyword,
    description: `Create a new '${keyword}' variable`,
    build: (expression) =>
      new vscode.SnippetString(`${keyword} `)
        .appendPlaceholder('name', 1)
        .appendText(' = ')
        .appendText(expression)
        .appendText(';')
        .appendTabstop(0),
    preview: (expression) => `${keyword} name = ${expression};`,
  };
}

const TEMPLATES: PostfixTemplate[] = [
  declaration('var'),
  declaration('final'),
  declaration('const'),
  {
    key: 'return',
    description: 'Return the expression',
    build: (expression) => new vscode.SnippetString('return ').appendText(expression).appendText(';').appendTabstop(0),
    preview: (expression) => `return ${expression};`,
  },
  {
    key: 'await',
    description: 'Await the expression',
    build: (expression) => new vscode.SnippetString('await ').appendText(expression).appendTabstop(0),
    preview: (expression) => `await ${expression}`,
  },
  {
    key: 'print',
    description: 'Print the expression',
    build: (expression) =>
      new vscode.SnippetString('print(').appendText(expression).appendText(');').appendTabstop(0),
    preview: (expression) => `print(${expression});`,
  },
  {
    key: 'notnull',
    description: 'Check the expression for null',
    build: (expression) =>
      new vscode.SnippetString('if (')
        .appendText(expression)
        .appendText(' != null) {\n\t')
        .appendTabstop(0)
        .appendText('\n}'),
    preview: (expression) => 'if (' + expression + ' != null) { … }',
  },
];

const CLOSING = { ')': '(', ']': '[', '}': '{', '>': '<' } as const;

/** Finds the start offset of the expression that ends right before `dotOffset`. */
export function expressionStart(line: string, dotOffset: number): number {
  const masked = maskLiterals(line);
  let index = dotOffset - 1;
  const stack: string[] = [];

  while (index >= 0) {
    const char = masked[index];

    if (char in CLOSING) {
      stack.push(CLOSING[char as keyof typeof CLOSING]);
      index--;
      continue;
    }
    if (stack.length > 0) {
      if (char === stack[stack.length - 1]) {
        stack.pop();
      }
      index--;
      continue;
    }
    if (/[A-Za-z0-9_$.!?'"]/.test(char)) {
      index--;
      continue;
    }
    break;
  }

  return index + 1;
}

class PostfixCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    if (!config.postfixCompletionEnabled(document.uri)) {
      return undefined;
    }

    const lineText = document.lineAt(position.line).text;
    const prefix = lineText.slice(0, position.character);
    const match = /\.([A-Za-z]*)$/.exec(prefix);
    if (!match) {
      return undefined;
    }

    const dotOffset = position.character - match[0].length;
    const start = expressionStart(lineText, dotOffset);
    const expression = lineText.slice(start, dotOffset).trim();
    if (expression === '' || /[;{}]$/.test(expression)) {
      return undefined;
    }

    const replaceRange = new vscode.Range(position.line, start, position.line, position.character);

    return TEMPLATES.map((template) => {
      const item = new vscode.CompletionItem(template.key, vscode.CompletionItemKind.Snippet);
      item.detail = template.description;
      item.filterText = `${expression}.${template.key}`;
      item.sortText = `zz_${template.key}`;
      item.range = replaceRange;
      item.insertText = template.build(expression);
      item.documentation = new vscode.MarkdownString(`\`\`\`dart\n${template.preview(expression)}\n\`\`\``);
      return item;
    });
  }
}

export function registerPostfixCompletion(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider({ language: 'dart' }, new PostfixCompletionProvider(), '.')
  );
}
