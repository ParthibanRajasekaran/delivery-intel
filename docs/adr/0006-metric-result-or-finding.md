# ADR-006: Everything user-visible is a MetricResult or a Finding

Status: Accepted

## Decision

New modules return `MetricResult` or `Finding`. They do not add parallel output trees.

## Why

Renderers, JSON schema and the contract tests stay small when there are two shapes, not many.
