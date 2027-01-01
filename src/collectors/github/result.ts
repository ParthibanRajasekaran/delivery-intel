// ============================================================================
// Collector result helpers (ADR-002: errors at adapter edges are values)
// ============================================================================

import type {
  CollectorResult,
  ErrorKind,
  ReasonCode,
  SourceCollection,
  SourceId,
} from "../../domain/collection.js";

interface ErrorLike {
  status?: number;
  code?: string;
  name?: string;
  response?: { headers?: Record<string, string | number | undefined> };
}

const TIMEOUT_CODES = new Set(["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT"]);

function header(err: ErrorLike, name: string): string | undefined {
  const v = err.response?.headers?.[name];
  return v === undefined ? undefined : String(v);
}

function isRateLimited(err: ErrorLike): boolean {
  if (err.status === 429) {
    return true;
  }
  return (
    err.status === 403 &&
    (header(err, "x-ratelimit-remaining") === "0" || header(err, "retry-after") !== undefined)
  );
}

/** Map any thrown value to the closed ErrorKind set. Never inspects message text. */
export function classifyError(err: unknown): ErrorKind {
  const e = (typeof err === "object" && err !== null ? err : {}) as ErrorLike;
  if (isRateLimited(e)) {
    return "rate_limited";
  }
  if (e.status === 403 || e.status === 401) {
    return "forbidden";
  }
  if (e.status === 404) {
    return "not_found";
  }
  if (e.name === "TimeoutError" || e.name === "AbortError" || TIMEOUT_CODES.has(e.code ?? "")) {
    return "timeout";
  }
  if (e.status === undefined || e.status >= 500) {
    return "network";
  }
  return "unknown";
}

const REASON_FOR: Partial<Record<ErrorKind, ReasonCode>> = {
  rate_limited: "RATE_LIMITED",
  forbidden: "FORBIDDEN",
};

function reasonsFor(kind: ErrorKind): ReasonCode[] {
  const r = REASON_FOR[kind];
  return r ? [r] : [];
}

/** True when the response advertises another page of results. */
export function hasNextPage(headers: Record<string, unknown> | undefined): boolean {
  const link = headers?.link;
  return typeof link === "string" && link.includes('rel="next"');
}

/** A source that was read in full. */
export function complete<T>(source: SourceId, data: T, fetched?: number): CollectorResult<T> {
  const collection: SourceCollection = { source, state: "complete", reasons: [] };
  if (fetched !== undefined) {
    collection.fetched = fetched;
  }
  return { data, collection };
}

/** A source read up to a cap, with more available. */
export function truncated<T>(
  source: SourceId,
  data: T,
  fetched: number,
  requested?: number,
): CollectorResult<T> {
  const collection: SourceCollection = {
    source,
    state: "partial",
    reasons: ["TRUNCATED"],
    truncated: true,
    fetched,
  };
  if (requested !== undefined) {
    collection.requested = requested;
  }
  return { data, collection };
}

/** A list read in one page: complete, or truncated when a next page exists. */
export function fromPage<T>(
  source: SourceId,
  data: T[],
  headers: Record<string, unknown> | undefined,
): CollectorResult<T[]> {
  return hasNextPage(headers)
    ? truncated(source, data, data.length)
    : complete(source, data, data.length);
}

/** A source that could not be read, for an already-classified reason. */
export function unavailableAs<T>(
  source: SourceId,
  empty: T,
  errorKind: ErrorKind,
): CollectorResult<T> {
  return {
    data: empty,
    collection: { source, state: "unavailable", errorKind, reasons: reasonsFor(errorKind) },
  };
}

/** A source that could not be read. `empty` is the neutral data value. */
export function unavailable<T>(source: SourceId, empty: T, err: unknown): CollectorResult<T> {
  return unavailableAs(source, empty, classifyError(err));
}

/** A source that failed for part of its requests. */
export function partial<T>(
  source: SourceId,
  data: T,
  errorKind: ErrorKind,
  fetched: number,
  requested: number,
): CollectorResult<T> {
  return {
    data,
    collection: {
      source,
      state: "partial",
      errorKind,
      reasons: reasonsFor(errorKind),
      fetched,
      requested,
    },
  };
}

const SEVERITY = { complete: 0, partial: 1, unavailable: 2 } as const;

/** Combine two collections of the same source: the result is as bad as the worse one. */
export function mergeCollections(a: SourceCollection, b: SourceCollection): SourceCollection {
  const worse = SEVERITY[b.state] > SEVERITY[a.state] ? b : a;
  const other = worse === a ? b : a;
  const merged: SourceCollection = {
    ...worse,
    reasons: [...new Set([...a.reasons, ...b.reasons])],
  };
  if (!merged.errorKind && other.errorKind) {
    merged.errorKind = other.errorKind;
  }
  if (a.truncated || b.truncated) {
    merged.truncated = true;
  }
  return merged;
}
