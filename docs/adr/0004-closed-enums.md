# ADR-004: Closed enums in domain

Status: Accepted

## Decision

Source ids, collection states, error kinds and reason codes are closed sets defined in `src/domain/collection.ts`. Free-text reasons are not allowed in structured output.

## Why

Ledger, compare and renderers all key off the same values, so they cannot disagree.
