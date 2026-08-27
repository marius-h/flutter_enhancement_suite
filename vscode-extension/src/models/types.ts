/** Port of the `models` package of the IntelliJ plugin. */

export interface PubspecInfo {
  version?: string;
  author?: string;
  authors?: string[];
  description?: string;
  homepage?: string;
  repository?: string;
  documentation?: string;
  issue_tracker?: string;
}

export interface PubVersion {
  version: string;
  retracted?: boolean;
  published?: string;
  pubspec: PubspecInfo;
}

export interface PubPackage {
  name: string;
  latest: PubVersion;
  versions: PubVersion[];
}

export interface PubScore {
  grantedPoints: number;
  maxPoints: number;
  likeCount: number;
  popularityScore: number | null;
  downloadCount30Days?: number;
  tags: string[];
  lastUpdated: string;
}

export interface PubPackageSearchResult {
  package: string;
}

export interface PubPackageSearch {
  packages: PubPackageSearchResult[];
  next?: string;
}

export interface RepositoryInfo {
  default_branch: string;
}

export interface RepositoryReadme {
  content: string;
  encoding: string;
}

export const FLUTTER_FAVORITE_TAG = 'is:flutter-favorite';
export const PLUGIN_TAG = 'is:plugin';
export const DART_3_COMPATIBLE_TAG = 'is:dart3-compatible';

/** Port of `PubPackage.getAuthorName()`. */
export function getAuthorName(pubspec: PubspecInfo): string {
  if (pubspec.author) {
    return pubspec.author.split('<')[0].trim();
  }
  if (pubspec.authors && pubspec.authors.length > 0) {
    const suffix = pubspec.authors.length - 1 > 0 ? ` & ${pubspec.authors.length - 1} more` : '';
    return `${pubspec.authors[0].split('<')[0].trim()}${suffix}`;
  }
  return '';
}
