import type * as vscode from 'vscode';
import { getPackage, getLatestVersion, packagePageUrl } from './pubApi';
import { fetchRepositoryFile, sanitizeMarkdown } from './githubApi';
import { getAuthorName } from '../models/types';

/**
 * Builds the Markdown shown in hovers.
 *
 * Ports `PubApi.getPackageDoc` and `PubApi.getPackageChangelog`, which produced
 * HTML for IntelliJ's documentation component.
 */

const MAX_DOC_LENGTH = 20_000;

function truncate(markdown: string, sourceUrl?: string): string {
  if (markdown.length <= MAX_DOC_LENGTH) {
    return markdown;
  }
  const cut = markdown.slice(0, MAX_DOC_LENGTH);
  const suffix = sourceUrl ? `\n\n…[read the rest on GitHub](${sourceUrl})` : '\n\n…';
  return `${cut.slice(0, cut.lastIndexOf('\n'))}${suffix}`;
}

export interface PackageDocOptions {
  /** Short docs skip the README and only show name, author and description. */
  short?: boolean;
  token?: vscode.CancellationToken;
}

export async function getPackageDoc(name: string, options: PackageDocOptions = {}): Promise<string | undefined> {
  const pubPackage = await getPackage(name, options.token);
  if (!pubPackage) {
    return undefined;
  }

  const pubspec = pubPackage.latest?.pubspec ?? {};
  const parts: string[] = [];

  const latestVersion = getLatestVersion(pubPackage);
  parts.push(`### [${pubPackage.name}](${packagePageUrl(pubPackage.name)})${latestVersion ? ` \`${latestVersion}\`` : ''}`);

  const author = getAuthorName(pubspec);
  if (author) {
    parts.push(`*by ${author}*`);
  }

  if (pubspec.description) {
    parts.push(pubspec.description.trim());
  }

  if (options.short) {
    return parts.join('\n\n');
  }

  const repository = pubspec.repository ?? pubspec.homepage;
  const links: string[] = [];
  if (repository) {
    links.push(`[Homepage](${repository})`);
    if (/^https?:\/\/(www\.)?github\.com\//i.test(repository)) {
      const examplePath = repository.includes('/tree/') ? '/example' : '/tree/HEAD/example';
      links.push(`[Example](${repository.replace(/\/+$/, '')}${examplePath})`);
    }
  }
  links.push(`[pub.dev](${packagePageUrl(pubPackage.name)})`);
  parts.push(links.join(' · '));

  if (repository) {
    const readme = await fetchRepositoryFile(repository, 'readme', options.token);
    if (readme) {
      parts.push('---');
      parts.push(truncate(sanitizeMarkdown(readme, repository, { dropTitle: true }), repository));
    }
  }

  return parts.join('\n\n');
}

export async function getPackageChangelog(
  name: string,
  token?: vscode.CancellationToken
): Promise<string | undefined> {
  const pubPackage = await getPackage(name, token);
  const repository = pubPackage?.latest?.pubspec?.repository ?? pubPackage?.latest?.pubspec?.homepage;
  if (!repository) {
    return undefined;
  }

  const changelog = await fetchRepositoryFile(repository, 'changelog', token);
  if (!changelog) {
    return undefined;
  }

  return [
    `### ${name} changelog`,
    truncate(sanitizeMarkdown(changelog, repository, { dropTitle: true }), repository),
  ].join('\n\n');
}
