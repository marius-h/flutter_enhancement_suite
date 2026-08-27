import type * as vscode from 'vscode';
import { log } from '../util/log';

/** Thrown when an endpoint could not be reached (`PubApiCouldNotBeReachedException`). */
export class ApiUnreachableError extends Error {
  constructor(url: string, cause?: unknown) {
    super(`Could not reach ${url}`);
    this.name = 'ApiUnreachableError';
    this.cause = cause;
  }
}

/** Thrown when a response could not be parsed (`PubApiUnknownFormatException`). */
export class ApiFormatError extends Error {
  constructor(url: string, cause?: unknown) {
    super(`Unexpected response format from ${url}`);
    this.name = 'ApiFormatError';
    this.cause = cause;
  }
}

const DEFAULT_TIMEOUT_MS = 10_000;

let userAgent = 'flutter-enhancement-suite';

export function setUserAgent(value: string): void {
  userAgent = value;
}

interface RequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  token?: vscode.CancellationToken;
  method?: string;
  body?: string;
  /** Returns `undefined` instead of throwing for these status codes. */
  allowStatus?: number[];
}

async function request(url: string, options: RequestOptions = {}): Promise<Response | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const cancellation = options.token?.onCancellationRequested(() => controller.abort());

  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      body: options.body,
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent,
        ...options.headers,
      },
    });

    if (!response.ok) {
      if (options.allowStatus?.includes(response.status)) {
        return undefined;
      }
      if (response.status === 404) {
        return undefined;
      }
      throw new ApiUnreachableError(url, new Error(`HTTP ${response.status} ${response.statusText}`));
    }

    return response;
  } catch (error) {
    if (controller.signal.aborted && options.token?.isCancellationRequested) {
      return undefined;
    }
    if (error instanceof ApiUnreachableError) {
      throw error;
    }
    throw new ApiUnreachableError(url, error);
  } finally {
    clearTimeout(timeout);
    cancellation?.dispose();
  }
}

export async function getJson<T>(url: string, options: RequestOptions = {}): Promise<T | undefined> {
  const response = await request(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  if (!response) {
    return undefined;
  }
  try {
    return (await response.json()) as T;
  } catch (error) {
    log.warn(`Failed to parse JSON from ${url}`);
    throw new ApiFormatError(url, error);
  }
}

export async function getText(url: string, options: RequestOptions = {}): Promise<string | undefined> {
  const response = await request(url, options);
  return response ? await response.text() : undefined;
}
