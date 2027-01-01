import type { ParsedDependency } from "../../shared/parsers.js";

export interface DependencyExtractor {
  /** Stable machine-readable identifier (e.g. "npm-package-json"). */
  id: string;
  /** Human-readable name for caveats/source attribution. */
  name: string;
  /** Returns true if any of the provided manifest file paths are handled by this extractor. */
  detect(paths: Iterable<string>): boolean;
  /**
   * Extract dependencies from a map of path → content.
   * Only files relevant to this extractor will be in the map.
   */
  extract(files: Map<string, string>): ParsedDependency[];
}
