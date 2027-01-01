# ADR-003: Coverage to confidence

Status: Accepted

## Decision

Every metric declares the sources it requires. One function, `capConfidence`, turns collection state into a confidence ceiling: partial caps at medium, unavailable gives unknown.

## Why

Hand-editing every metric drifts. One function with tests keeps the rule in one place.
