/**
 * pubspec.yaml parsing.
 *
 * Port of `utils/PubUtils.kt` (`isPubPackageName`, `getPubPackageName`,
 * `getCurrentPubPackageVersion`, `readPackageLines`). The IntelliJ version
 * worked on character offsets; VS Code needs line/column ranges, so the parser
 * is line based and also reports where a dependency's name and version start.
 */

export const DEPENDENCY_SECTIONS = ['dependencies', 'dev_dependencies', 'dependency_overrides'] as const;

export type DependencySection = (typeof DEPENDENCY_SECTIONS)[number];

export interface DependencyEntry {
  /** Package name as written in the file. */
  readonly name: string;
  readonly section: DependencySection;
  readonly line: number;
  readonly nameStart: number;
  readonly nameEnd: number;
  /** Raw constraint, e.g. `^1.2.3` or `">=1.0.0 <2.0.0"`. Absent for git/path/sdk dependencies. */
  readonly constraint?: string;
  readonly constraintStart?: number;
  readonly constraintEnd?: number;
  /** `true` for `sdk:`, `path:` or `git:` dependencies, which pub.dev knows nothing about. */
  readonly isLocal: boolean;
}

const SECTION_PATTERN = /^(dependencies|dev_dependencies|dependency_overrides)\s*:\s*(#.*)?$/;
const SIMPLE_ENTRY_PATTERN = /^(\s+)([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*?)\s*(?:#.*)?$/;
const VERSION_CONSTRAINT_PATTERN = /^["']?[\^~<>=\s]*\d+\.\d+/;
const NON_PUB_SOURCE_PATTERN = /^(sdk|path|git|hosted)\s*:/;

/** Regex equivalent of `REGEX_DEPENDENCY` in the IntelliJ plugin. */
export const DEPENDENCY_REGEX = /^\s*(?!version|sdk|ref)\S+:\s*["']?[<|=>^~\s]*(\d+\.\d+\.\d+\+?\S*)/;

export function isPubPackageName(line: string): boolean {
  return DEPENDENCY_REGEX.test(line);
}

export function getPubPackageName(line: string): string {
  return line.trim().split(':')[0].trim();
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function stripComment(value: string): string {
  // A `#` only starts a comment when it is not inside quotes.
  let quote: string | undefined;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (quote) {
      if (char === quote) {
        quote = undefined;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '#' && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i);
    }
  }
  return value;
}

/** Reads the project name declared at the top of a pubspec. */
export function getProjectName(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const match = /^name\s*:\s*(["']?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(line);
    if (match) {
      return match[2];
    }
  }
  return undefined;
}

/** `true` when the pubspec declares a Flutter dependency, i.e. `flutter pub` should be used. */
export function isFlutterProject(text: string): boolean {
  return /^\s*(flutter\s*:\s*$|sdk\s*:\s*flutter\s*$)/m.test(text) || /^\s+flutter\s*:\s*\n\s+sdk\s*:/m.test(text);
}

/**
 * Lists all dependencies of a pubspec together with their positions.
 *
 * Nested blocks (`git:`, `path:`, `hosted:`) are collapsed into a single entry
 * that is flagged as local so callers do not query pub.dev for them.
 */
export function parseDependencies(text: string): DependencyEntry[] {
  const lines = text.split(/\r?\n/);
  const entries: DependencyEntry[] = [];

  let section: DependencySection | undefined;
  let entryIndent: number | undefined;
  let pending: { entry: DependencyEntry; index: number } | undefined;

  const flushPending = (isLocal: boolean) => {
    if (pending) {
      entries.push(isLocal ? { ...pending.entry, isLocal: true } : pending.entry);
      pending = undefined;
    }
  };

  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index];
    const withoutComment = stripComment(rawLine);
    if (withoutComment.trim() === '') {
      continue;
    }

    const indent = indentOf(withoutComment);

    if (indent === 0) {
      flushPending(false);
      const sectionMatch = SECTION_PATTERN.exec(withoutComment.trim());
      section = sectionMatch ? (sectionMatch[1] as DependencySection) : undefined;
      entryIndent = undefined;
      continue;
    }

    if (!section) {
      continue;
    }

    if (entryIndent === undefined) {
      entryIndent = indent;
    }

    if (indent > entryIndent) {
      // Nested key of the previous entry: `sdk: flutter`, `git: …`, `path: …`,
      // `hosted: …` or an explicit `version:`.
      if (pending) {
        const nested = withoutComment.trim();
        const nestedVersion = /^version\s*:\s*(.+)$/.exec(nested);
        if (nestedVersion && VERSION_CONSTRAINT_PATTERN.test(nestedVersion[1])) {
          const constraint = nestedVersion[1].trim();
          const start = withoutComment.indexOf(constraint);
          pending = {
            index: pending.index,
            entry: {
              ...pending.entry,
              constraint,
              constraintStart: start,
              constraintEnd: start + constraint.length,
              line: index,
            },
          };
        } else if (NON_PUB_SOURCE_PATTERN.test(nested)) {
          // git/path/sdk/hosted dependencies do not resolve through pub.dev.
          pending = { index: pending.index, entry: { ...pending.entry, isLocal: true } };
        }
      }
      continue;
    }

    flushPending(false);

    const match = SIMPLE_ENTRY_PATTERN.exec(withoutComment);
    if (!match) {
      continue;
    }

    const [, leading, name, value] = match;
    const nameStart = leading.length;
    const constraint = value.trim();
    const hasVersion = constraint !== '' && VERSION_CONSTRAINT_PATTERN.test(constraint);
    const constraintStart = constraint === '' ? undefined : withoutComment.indexOf(constraint, nameStart + name.length);

    const entry: DependencyEntry = {
      name,
      section,
      line: index,
      nameStart,
      nameEnd: nameStart + name.length,
      constraint: hasVersion ? constraint : undefined,
      constraintStart: hasVersion ? constraintStart : undefined,
      constraintEnd: hasVersion && constraintStart !== undefined ? constraintStart + constraint.length : undefined,
      isLocal: !hasVersion && constraint !== '' && constraint !== 'any',
    };

    if (constraint === '') {
      // Followed by a nested block - decide once the block was read.
      pending = { entry, index };
    } else {
      entries.push(entry);
    }
  }

  flushPending(false);
  return entries;
}

/** Dependencies that can be resolved through the pub.dev API. */
export function parseRemoteDependencies(text: string): DependencyEntry[] {
  return parseDependencies(text).filter((entry) => !entry.isLocal && entry.name !== 'flutter' && entry.name !== 'dart');
}
