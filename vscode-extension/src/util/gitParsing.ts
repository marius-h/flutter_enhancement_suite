import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Pure Git helpers (no VS Code API), used by the "code contributors" code lens
 * and covered by the unit tests.
 */

export interface BlameEntry {
  readonly author: string;
  readonly authorMail: string;
  readonly timestamp: number;
  readonly summary: string;
  readonly commit: string;
  /** 1-based line in the current revision of the file. */
  readonly line: number;
}

export function findRepositoryRoot(filePath: string): string | undefined {
  let current = path.dirname(filePath);
  for (;;) {
    if (fs.existsSync(path.join(current, '.git'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

/** Parses the output of `git blame --line-porcelain`. */
export function parseBlame(output: string): BlameEntry[] {
  const entries: BlameEntry[] = [];
  let current: { -readonly [K in keyof BlameEntry]?: BlameEntry[K] } = {};

  for (const line of output.split(/\r?\n/)) {
    const headerMatch = /^([0-9a-f]{40})\s\d+\s(\d+)/.exec(line);
    if (headerMatch) {
      current = { commit: headerMatch[1], line: Number(headerMatch[2]) };
      continue;
    }
    if (line.startsWith('author ')) {
      current.author = line.slice('author '.length).trim();
    } else if (line.startsWith('author-mail ')) {
      current.authorMail = line.slice('author-mail '.length).trim().replace(/^<|>$/g, '');
    } else if (line.startsWith('author-time ')) {
      current.timestamp = Number(line.slice('author-time '.length).trim()) * 1000;
    } else if (line.startsWith('summary ')) {
      current.summary = line.slice('summary '.length).trim();
    } else if (line.startsWith('\t')) {
      if (current.author && current.commit) {
        entries.push({
          author: current.author,
          authorMail: current.authorMail ?? '',
          timestamp: current.timestamp ?? 0,
          summary: current.summary ?? '',
          commit: current.commit,
          line: current.line ?? 0,
        });
      }
      current = {};
    }
  }

  return entries;
}

/** `3 days ago`, `2 months ago`, … */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];

  let value = seconds;
  for (const [limit, unit] of units) {
    if (value < limit) {
      return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-Math.round(value), unit);
    }
    value /= limit;
  }
  return 'a long time ago';
}
