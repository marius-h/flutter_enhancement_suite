/**
 * Semantic version helpers.
 *
 * Port of `utils/VersionUtils.kt` and `FileParser.isNewerVersion` from the
 * IntelliJ plugin, extended to handle pre-release identifiers the way pub.dev
 * orders them.
 */

export interface ParsedVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** Dot separated pre-release identifiers, empty for stable releases. */
  readonly preRelease: string[];
}

const VERSION_PATTERN = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

export function parseVersion(raw: string): ParsedVersion | undefined {
  const match = VERSION_PATTERN.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    preRelease: match[4] ? match[4].split('.') : [],
  };
}

export function isPreRelease(raw: string): boolean {
  return parseVersion(raw)?.preRelease.length ? true : false;
}

function comparePreRelease(a: string[], b: string[]): number {
  // A version without a pre-release suffix always sorts above one with it.
  if (a.length === 0 && b.length === 0) {
    return 0;
  }
  if (a.length === 0) {
    return 1;
  }
  if (b.length === 0) {
    return -1;
  }

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) {
      return -1;
    }
    if (right === undefined) {
      return 1;
    }
    const leftIsNumber = /^\d+$/.test(left);
    const rightIsNumber = /^\d+$/.test(right);
    if (leftIsNumber && rightIsNumber) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) {
        return diff < 0 ? -1 : 1;
      }
    } else if (leftIsNumber !== rightIsNumber) {
      return leftIsNumber ? -1 : 1;
    } else if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  return 0;
}

/** Returns a negative number when `a` is older than `b`. Build metadata is ignored. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) {
    if (left) {
      return 1;
    }
    if (right) {
      return -1;
    }
    return 0;
  }

  for (const [x, y] of [
    [left.major, right.major],
    [left.minor, right.minor],
    [left.patch, right.patch],
  ]) {
    if (x !== y) {
      return x < y ? -1 : 1;
    }
  }

  return comparePreRelease(left.preRelease, right.preRelease);
}

/** `true` when `latest` is a newer release than `current`. */
export function isNewerVersion(current: string, latest: string): boolean {
  return compareVersions(current, latest) < 0;
}

/**
 * Extracts the version a dependency constraint is currently pinned to.
 *
 * `^1.2.3`, `>=1.2.3 <2.0.0`, `"~1.2.3"` and `1.2.3` all resolve to `1.2.3`.
 */
export function versionFromConstraint(constraint: string): string | undefined {
  const match = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(constraint);
  return match?.[1];
}

/** Keeps the constraint operator of the original declaration when updating. */
export function applyConstraintOperator(constraint: string, newVersion: string): string {
  const trimmed = constraint.trim();
  const quote = /^["']/.test(trimmed) ? trimmed[0] : '';
  const bare = quote ? trimmed.slice(1, -1).trim() : trimmed;

  // Ranges such as `>=1.0.0 <2.0.0` are replaced by a caret constraint, which
  // is what the IntelliJ plugin's quick fix did as well.
  if (/\s/.test(bare) || bare.startsWith('>') || bare.startsWith('<')) {
    return `${quote}^${newVersion}${quote}`;
  }

  const operator = /^[\^~]/.exec(bare)?.[0] ?? '^';
  return `${quote}${operator}${newVersion}${quote}`;
}
