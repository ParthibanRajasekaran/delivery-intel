/**
 * Fixture sanitiser. Recorded API responses must never put real people into
 * the repository. Replaces identity-bearing fields with stable fakes so the
 * same person maps to the same fake everywhere in one run.
 */

const LOGIN_KEYS = new Set(["login", "author", "committer", "user", "assignee", "reviewer"]);
const EMAIL_KEYS = new Set(["email"]);
const TEXT_KEYS = new Set(["title", "body", "message", "description", "name"]);

export interface SanitizeOptions {
  /** Keep these keys untouched, for example product metric names. */
  keep?: readonly string[];
}

export function createSanitizer(opts: SanitizeOptions = {}) {
  const keep = new Set(opts.keep ?? []);
  const logins = new Map<string, string>();
  let textCounter = 0;

  const fakeLogin = (real: string): string => {
    let fake = logins.get(real);
    if (!fake) {
      fake = `contributor-${String.fromCharCode(97 + (logins.size % 26))}${
        logins.size >= 26 ? Math.floor(logins.size / 26) : ""
      }`;
      logins.set(real, fake);
    }
    return fake;
  };

  const walk = (value: unknown, key?: string): unknown => {
    if (Array.isArray(value)) {
      return value.map((v) => walk(v, key));
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, walk(v, k)]),
      );
    }
    if (typeof value !== "string" || !key || keep.has(key)) {
      return value;
    }
    if (LOGIN_KEYS.has(key)) {
      return fakeLogin(value);
    }
    if (EMAIL_KEYS.has(key)) {
      return `${fakeLogin(value)}@example.invalid`;
    }
    if (TEXT_KEYS.has(key)) {
      textCounter += 1;
      return `${key} ${textCounter}`;
    }
    return value;
  };

  return { sanitize: <T>(v: T): T => walk(v) as T, logins };
}

/** Header stamped on every recorded fixture so its origin is auditable. */
export function fixtureProvenance(source: string, recordedAt: string) {
  return {
    _fixture: {
      source,
      recordedAt,
      sanitized: true,
      note: "Identity-bearing fields replaced by createSanitizer().",
    },
  };
}
