# ADR-002: Errors at adapter edges are values

Status: Accepted

## Decision

Collectors return a `CollectorResult` with the data and a `SourceCollection` describing how complete it is. They do not swallow failures into empty arrays. Absence of data is `unknown`, never "no findings".

## Why

Issue #78: a 403 on deployment statuses left confidence high because the failure was invisible to metrics.
