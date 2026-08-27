import type * as vscode from 'vscode';
import { getJson, getText } from './http';
import { TtlCache, RequestCoalescer } from '../util/cache';
import { config } from '../util/config';
import { decodeBase64 } from '../util/strings';
import type { RepositoryInfo, RepositoryReadme } from '../models/types';

/**
 * Port of `utils/GithubApi.kt`.
 *
 * The IntelliJ plugin had to POST the Markdown to GitHub's `/markdown`
 * endpoint because its documentation popups only understand HTML. VS Code
 * renders Markdown natively, so the raw file is returned as-is and only
 * cleaned up (badges removed, relative links absolutised).
 */

const ONE_HOUR = 60 * 60 * 1000;

const fileCache = new TtlCache<string | null>(ONE_HOUR);
const branchCache = new TtlCache<string | null>(6 * ONE_HOUR);
const coalescer = new RequestCoalescer<string | undefined>();

interface RepoCoordinates {
  owner: string;
  repo: string;
  /** Sub path inside the repository, e.g. `packages/foo` for monorepos. */
  subPath: string;
  branch?: string;
}

/** Splits `https://github.com/owner/repo/tree/main/packages/foo` into its parts. */
export function parseRepositoryUrl(repositoryUrl: string): RepoCoordinates | undefined {
  const match = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(.*)$/i.exec(repositoryUrl.trim());
  if (!match) {
    return undefined;
  }

  const owner = match[1];
  const repo = match[2].replace(/\.git$/, '');
  let rest = (match[3] ?? '').replace(/[#?].*$/, '').replace(/\/+$/, '');

  let branch: string | undefined;
  const treeMatch = /^\/(?:tree|blob)\/([^/]+)(.*)$/.exec(rest);
  if (treeMatch) {
    branch = treeMatch[1];
    rest = treeMatch[2] ?? '';
  }

  return { owner, repo, subPath: rest.replace(/^\/+/, ''), branch };
}

function githubHeaders(): Record<string, string> {
  const token = config.githubToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function defaultBranch(coordinates: RepoCoordinates, token?: vscode.CancellationToken): Promise<string> {
  if (coordinates.branch) {
    return coordinates.branch;
  }

  const key = `${coordinates.owner}/${coordinates.repo}`;
  const cached = branchCache.get(key);
  if (cached !== undefined) {
    return cached ?? 'master';
  }

  try {
    const info = await getJson<RepositoryInfo>(`https://api.github.com/repos/${key}`, {
      headers: githubHeaders(),
      token,
    });
    branchCache.set(key, info?.default_branch ?? null);
    return info?.default_branch ?? 'master';
  } catch {
    branchCache.set(key, null);
    return 'master';
  }
}

/**
 * Fetches `readme` or `changelog` for a repository.
 *
 * Mirrors `GithubApi.fetchContentsFromFile`: raw.githubusercontent.com is tried
 * with an upper- and lowercase file name before falling back to the REST API.
 */
export async function fetchRepositoryFile(
  repositoryUrl: string,
  fileName: 'readme' | 'changelog',
  token?: vscode.CancellationToken
): Promise<string | undefined> {
  const coordinates = parseRepositoryUrl(repositoryUrl);
  if (!coordinates) {
    return undefined;
  }

  const cacheKey = `${coordinates.owner}/${coordinates.repo}/${coordinates.subPath}#${fileName}`;
  const cached = fileCache.get(cacheKey);
  if (cached !== undefined) {
    return cached ?? undefined;
  }

  return coalescer.run(cacheKey, async () => {
    const branch = await defaultBranch(coordinates, token);
    const base = `https://raw.githubusercontent.com/${coordinates.owner}/${coordinates.repo}/${branch}`;
    const prefix = coordinates.subPath ? `${base}/${coordinates.subPath}` : base;

    const candidates = [
      `${prefix}/${fileName.toUpperCase()}.md`,
      `${prefix}/${fileName.toLowerCase()}.md`,
      `${base}/${fileName.toUpperCase()}.md`,
      `${base}/${fileName.toLowerCase()}.md`,
    ];

    for (const candidate of new Set(candidates)) {
      const contents = await getText(candidate, { token });
      if (contents) {
        fileCache.set(cacheKey, contents);
        return contents;
      }
    }

    if (fileName === 'readme') {
      const readme = await getJson<RepositoryReadme>(
        `https://api.github.com/repos/${coordinates.owner}/${coordinates.repo}/readme`,
        { headers: githubHeaders(), token }
      );
      if (readme?.content) {
        const decoded = decodeBase64(readme.content);
        fileCache.set(cacheKey, decoded);
        return decoded;
      }
    }

    fileCache.set(cacheKey, null);
    return undefined;
  });
}

/**
 * Cleans a README/CHANGELOG for display inside a hover.
 *
 * The IntelliJ plugin stripped the leading title and shields.io badges; the
 * same happens here, plus relative links are rewritten so they stay clickable.
 */
export function sanitizeMarkdown(markdown: string, repositoryUrl?: string, options?: { dropTitle?: boolean }): string {
  const coordinates = repositoryUrl ? parseRepositoryUrl(repositoryUrl) : undefined;
  const rawBase = coordinates
    ? `https://raw.githubusercontent.com/${coordinates.owner}/${coordinates.repo}/${coordinates.branch ?? 'HEAD'}/${
        coordinates.subPath ? `${coordinates.subPath}/` : ''
      }`
    : undefined;
  const blobBase = coordinates
    ? `https://github.com/${coordinates.owner}/${coordinates.repo}/blob/${coordinates.branch ?? 'HEAD'}/${
        coordinates.subPath ? `${coordinates.subPath}/` : ''
      }`
    : undefined;

  const lines = markdown.split(/\r?\n/);
  const result: string[] = [];
  let insideCodeFence = false;

  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];

    if (/^\s*```/.test(line)) {
      insideCodeFence = !insideCodeFence;
      result.push(line);
      continue;
    }

    if (!insideCodeFence) {
      if (options?.dropTitle && index === 0 && /^\s*#\s/.test(line)) {
        continue;
      }

      // Badges and inline HTML add nothing to a hover.
      line = line.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '');
      line = line.replace(/!\[[^\]]*\]\([^)]*(?:\.svg|shields\.io|badge)[^)]*\)/gi, '');
      line = line.replace(/<img[^>]*>/gi, '');
      line = line.replace(/<\/?(?:p|br|div|center|h[1-6]|a|b|i|small|em|strong)[^>]*>/gi, '');

      if (rawBase && blobBase) {
        line = line.replace(/!\[([^\]]*)\]\((?!https?:|data:)([^)]+)\)/g, (_m, alt, target) => {
          return `![${alt}](${rawBase}${String(target).replace(/^\.?\//, '')})`;
        });
        line = line.replace(/(?<!!)\[([^\]]*)\]\((?!https?:|mailto:|#)([^)]+)\)/g, (_m, text, target) => {
          return `[${text}](${blobBase}${String(target).replace(/^\.?\//, '')})`;
        });
      }
    }

    result.push(line);
  }

  return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
