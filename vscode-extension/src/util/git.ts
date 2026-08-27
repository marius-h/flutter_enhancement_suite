import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { findRepositoryRoot, parseBlame, type BlameEntry } from './gitParsing';
import { log } from './log';

const execFileAsync = promisify(execFile);

/**
 * Just enough Git to back the "code contributors" code lens.
 *
 * Port of `codeInsight/codevision/DartVcsCodeVisionContext.kt`, which only had
 * to opt Dart into IntelliJ's built-in VCS code vision. VS Code has no such
 * platform feature, so the blame information is read from `git` directly.
 */

export { findRepositoryRoot, parseBlame, formatRelativeTime } from './gitParsing';
export type { BlameEntry } from './gitParsing';

/**
 * Runs `git blame --line-porcelain` for a whole file.
 *
 * Blaming once per file and slicing the result keeps a document with many
 * declarations from spawning one Git process per code lens.
 */
export async function blameFile(filePath: string): Promise<BlameEntry[] | undefined> {
  const repository = findRepositoryRoot(filePath);
  if (!repository) {
    return undefined;
  }

  try {
    const { stdout } = await execFileAsync('git', ['blame', '--line-porcelain', '--', filePath], {
      cwd: repository,
      timeout: 15_000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return parseBlame(stdout);
  } catch (error) {
    log.debug(`git blame failed for ${filePath}: ${String(error)}`);
    return undefined;
  }
}

/** The blame entries covering a 1-based, inclusive line range. */
export function entriesInRange(entries: BlameEntry[], startLine: number, endLine: number): BlameEntry[] {
  return entries.filter((entry) => entry.line >= startLine && entry.line <= endLine);
}
