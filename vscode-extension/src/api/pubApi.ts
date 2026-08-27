import type * as vscode from 'vscode';
import { getJson } from './http';
import { TtlCache, RequestCoalescer } from '../util/cache';
import { compareVersions, isPreRelease } from '../util/version';
import type { PubPackage, PubPackageSearch, PubScore, PubVersion } from '../models/types';

/**
 * pub.dev client - port of `utils/PubApi.kt`.
 *
 * Retrofit's `enqueue`/`execute` split is replaced by plain promises; results
 * are cached with a TTL and concurrent requests for the same package share one
 * network round trip.
 */

const PUB_API = 'https://pub.dev/api';
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const packageCache = new TtlCache<PubPackage | null>(ONE_HOUR);
const scoreCache = new TtlCache<PubScore | null>(ONE_HOUR);
const searchCache = new TtlCache<PubPackageSearch | null>(FIFTEEN_MINUTES);

const packageRequests = new RequestCoalescer<PubPackage | undefined>();
const scoreRequests = new RequestCoalescer<PubScore | undefined>();
const searchRequests = new RequestCoalescer<PubPackageSearch | undefined>();

export const PUB_PACKAGE_BASE_URL = 'https://pub.dev/packages/';

export function packagePageUrl(name: string): string {
  return `${PUB_PACKAGE_BASE_URL}${encodeURIComponent(name)}`;
}

export async function searchPackages(
  query: string,
  page: number,
  token?: vscode.CancellationToken
): Promise<PubPackageSearch | undefined> {
  const key = `${query}#${page}`;
  const cached = searchCache.get(key);
  if (cached !== undefined) {
    return cached ?? undefined;
  }

  return searchRequests.run(key, async () => {
    const result = await getJson<PubPackageSearch>(
      `${PUB_API}/search?q=${encodeURIComponent(query)}&page=${page}`,
      { token }
    );
    searchCache.set(key, result ?? null);
    return result;
  });
}

export async function getPackage(name: string, token?: vscode.CancellationToken): Promise<PubPackage | undefined> {
  const cached = packageCache.get(name);
  if (cached !== undefined) {
    return cached ?? undefined;
  }

  return packageRequests.run(name, async () => {
    const result = await getJson<PubPackage>(`${PUB_API}/packages/${encodeURIComponent(name)}`, { token });
    packageCache.set(name, result ?? null);
    return result;
  });
}

export async function getPackageScore(name: string, token?: vscode.CancellationToken): Promise<PubScore | undefined> {
  const cached = scoreCache.get(name);
  if (cached !== undefined) {
    return cached ?? undefined;
  }

  return scoreRequests.run(name, async () => {
    const result = await getJson<PubScore>(`${PUB_API}/packages/${encodeURIComponent(name)}/score`, { token });
    scoreCache.set(name, result ?? null);
    return result;
  });
}

/**
 * Port of `PubPackage.getLatestVersion()`.
 *
 * Retracted and (unless asked for) pre-release versions are skipped; the
 * newest remaining version wins.
 */
export function getLatestVersion(pubPackage: PubPackage, includePrereleases = false): string | undefined {
  const acceptable = (version: PubVersion): boolean => {
    if (version.retracted) {
      return false;
    }
    return includePrereleases || !isPreRelease(version.version);
  };

  if (pubPackage.latest && acceptable(pubPackage.latest)) {
    return pubPackage.latest.version.trim();
  }

  const candidates = (pubPackage.versions ?? []).filter(acceptable);
  if (candidates.length === 0) {
    return undefined;
  }

  return candidates
    .slice()
    .sort((a, b) => compareVersions(a.version, b.version))
    .pop()
    ?.version.trim();
}

export async function getPackageLatestVersion(
  name: string,
  includePrereleases = false,
  token?: vscode.CancellationToken
): Promise<string | undefined> {
  const pubPackage = await getPackage(name, token);
  return pubPackage ? getLatestVersion(pubPackage, includePrereleases) : undefined;
}

/** `name: ^1.2.3` - port of `PubPackage.generateDependencyString()`. */
export function generateDependencyString(pubPackage: PubPackage, includePrereleases = false): string {
  return `${pubPackage.name}: ^${getLatestVersion(pubPackage, includePrereleases) ?? '0.0.0'}`;
}

export function clearCaches(): void {
  packageCache.clear();
  scoreCache.clear();
  searchCache.clear();
}
