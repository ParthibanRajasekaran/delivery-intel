/** Split a JSON key into lower-case word tokens: topContributor, top_contributor, top-contributor. */
export function tokenizeKey(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .split(" ")
    .filter(Boolean);
}

/** Every object key in a JSON-compatible value, with its dotted path. */
export function collectKeys(value: unknown, path = ""): Array<{ path: string; key: string }> {
  if (Array.isArray(value)) {
    return value.flatMap((v) => collectKeys(v, `${path}[]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, v]) => [
      { path: path ? `${path}.${key}` : key, key },
      ...collectKeys(v, path ? `${path}.${key}` : key),
    ]);
  }
  return [];
}
