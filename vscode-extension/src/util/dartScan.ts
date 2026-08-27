/**
 * Minimal lexical scanning of Dart source.
 *
 * The IntelliJ plugin could walk the Dart PSI (`DartCallExpression`,
 * `DartVarAccessDeclaration`, …). Extensions have no access to the analysis
 * server's AST, so the few constructs the ported features need are recognised
 * lexically. Strings and comments are masked out first so nothing matches
 * inside them.
 */

/** Replaces the contents of comments and string literals with spaces, keeping every offset intact. */
export function maskLiterals(source: string): string {
  const out = source.split('');
  let index = 0;

  const blank = (from: number, to: number): void => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== '\n') {
        out[i] = ' ';
      }
    }
  };

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (char === '/' && next === '/') {
      const end = source.indexOf('\n', index);
      blank(index, end === -1 ? source.length : end);
      index = end === -1 ? source.length : end;
      continue;
    }

    if (char === '/' && next === '*') {
      let depth = 1;
      let cursor = index + 2;
      while (cursor < source.length && depth > 0) {
        if (source[cursor] === '/' && source[cursor + 1] === '*') {
          depth++;
          cursor += 2;
        } else if (source[cursor] === '*' && source[cursor + 1] === '/') {
          depth--;
          cursor += 2;
        } else {
          cursor++;
        }
      }
      blank(index, cursor);
      index = cursor;
      continue;
    }

    if (char === '"' || char === "'") {
      const isRaw = index > 0 && source[index - 1] === 'r';
      const tripleQuote = source.startsWith(char.repeat(3), index);
      const terminator = tripleQuote ? char.repeat(3) : char;
      let cursor = index + terminator.length;

      while (cursor < source.length) {
        if (!isRaw && source[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (source.startsWith(terminator, cursor)) {
          cursor += terminator.length;
          break;
        }
        if (!tripleQuote && source[cursor] === '\n') {
          break;
        }
        cursor++;
      }

      blank(index + terminator.length, cursor - terminator.length);
      index = cursor;
      continue;
    }

    index++;
  }

  return out.join('');
}

export interface DartArgument {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** Set for named arguments such as `child: Text('hi')`. */
  readonly name?: string;
}

export interface DartCall {
  readonly name: string;
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly argsStart: number;
  readonly argsEnd: number;
  readonly args: DartArgument[];
}

const OPENING = { '(': ')', '[': ']', '{': '}', '<': '>' } as const;

function findMatching(masked: string, openIndex: number): number {
  const open = masked[openIndex] as keyof typeof OPENING;
  const close = OPENING[open];
  let depth = 0;

  for (let index = openIndex; index < masked.length; index++) {
    const char = masked[index];
    if (char === open) {
      depth++;
    } else if (char === close) {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function splitArguments(masked: string, source: string, start: number, end: number): DartArgument[] {
  const args: DartArgument[] = [];
  let depth = 0;
  let cursor = start;

  const push = (from: number, to: number): void => {
    const raw = source.slice(from, to);
    const trimmedStart = from + (raw.length - raw.trimStart().length);
    const trimmedEnd = to - (raw.length - raw.trimEnd().length);
    if (trimmedEnd <= trimmedStart) {
      return;
    }
    const text = source.slice(trimmedStart, trimmedEnd);
    const named = /^([A-Za-z_$][\w$]*)\s*:(?!:)/.exec(masked.slice(trimmedStart, trimmedEnd));
    args.push({
      start: trimmedStart,
      end: trimmedEnd,
      text,
      name: named?.[1],
    });
  };

  for (let index = start; index < end; index++) {
    const char = masked[index];
    if (char === '(' || char === '[' || char === '{') {
      depth++;
    } else if (char === ')' || char === ']' || char === '}') {
      depth--;
    } else if (char === ',' && depth === 0) {
      push(cursor, index);
      cursor = index + 1;
    }
  }
  push(cursor, end);

  return args;
}

const CALL_PATTERN = /(?:\b(?:new|const)\s+)?\b([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*(?:<[^<>()]*>\s*)?\(/g;
const KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'assert',
  'super',
  'this',
  'await',
  'yield',
  'throw',
  'set',
  'get',
  'is',
  'as',
  'in',
]);

/** Finds call and constructor invocations, including their argument spans. */
export function findCalls(source: string, masked = maskLiterals(source)): DartCall[] {
  const calls: DartCall[] = [];
  CALL_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = CALL_PATTERN.exec(masked)) !== null) {
    const qualifiedName = match[1].replace(/\s+/g, '');
    const simpleName = qualifiedName.split('.').pop() ?? qualifiedName;
    if (KEYWORDS.has(simpleName)) {
      continue;
    }

    const openIndex = masked.indexOf('(', match.index + match[0].length - 1);
    const closeIndex = findMatching(masked, openIndex);
    if (closeIndex === -1) {
      continue;
    }

    const nameStart = match.index + match[0].indexOf(match[1]);
    calls.push({
      name: qualifiedName,
      nameStart,
      nameEnd: nameStart + match[1].length,
      argsStart: openIndex + 1,
      argsEnd: closeIndex,
      args: splitArguments(masked, source, openIndex + 1, closeIndex),
    });

    CALL_PATTERN.lastIndex = openIndex + 1;
  }

  return calls;
}

export interface DartVariableDeclaration {
  readonly keyword: 'var' | 'final' | 'const';
  readonly identifier: string;
  readonly identifierStart: number;
  readonly identifierEnd: number;
}

const UNTYPED_DECLARATION_PATTERN =
  /\b(var|final|const)\s+([a-zA-Z_$][\w$]*)\s*(?=[=;,)]|\bin\b)/g;

/**
 * Finds `var`/`final`/`const` declarations that do not spell out their type -
 * the case `DartTypeHintsCollector` decorated with an inlay hint.
 */
export function findUntypedDeclarations(source: string, masked = maskLiterals(source)): DartVariableDeclaration[] {
  const declarations: DartVariableDeclaration[] = [];
  UNTYPED_DECLARATION_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = UNTYPED_DECLARATION_PATTERN.exec(masked)) !== null) {
    const identifierStart = match.index + match[0].indexOf(match[2], match[1].length);
    declarations.push({
      keyword: match[1] as DartVariableDeclaration['keyword'],
      identifier: match[2],
      identifierStart,
      identifierEnd: identifierStart + match[2].length,
    });
  }

  return declarations;
}

/** Extracts the parameter name out of a signature label such as `{Key? key}` or `String name`. */
export function parameterName(label: string): string {
  const cleaned = label
    .replace(/^[[{]/, '')
    .replace(/[\]}]$/, '')
    .split('=')[0]
    .trim();
  const withoutDefault = cleaned.replace(/\bthis\./, '');
  const tokens = withoutDefault.match(/[A-Za-z_$][\w$]*/g);
  return tokens?.[tokens.length - 1] ?? withoutDefault;
}

/**
 * Reads the declared type out of a Dart hover.
 *
 * The Dart analysis server answers with a fenced `dart` block such as
 * ```dart
 * String name
 * ```
 */
export function typeFromHover(hover: string, identifier: string): string | undefined {
  const fenced = /```dart\s*\n([\s\S]*?)```/.exec(hover);
  const firstLine = (fenced?.[1] ?? hover).split('\n').find((line) => line.trim() !== '');
  if (!firstLine) {
    return undefined;
  }

  const declaration = firstLine.trim().replace(/;$/, '');
  const pattern = new RegExp(`^(.*?)\\b${identifier}\\b\\s*$`);
  const match = pattern.exec(declaration);
  if (!match) {
    return undefined;
  }

  const type = match[1].replace(/\b(final|const|var|late|static|covariant)\b/g, '').trim();
  if (type === '' || type === 'dynamic') {
    return undefined;
  }
  return type;
}
