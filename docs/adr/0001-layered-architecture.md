# ADR-001: Layered architecture and dependency direction

Status: Accepted

## Decision

Dependencies point toward `src/domain`, which is a dependency-free leaf. Core layers (normalize, metrics, scoring) import only domain and lower core layers. Adapters (collectors, security) import domain and shared, never core or each other. Only the CLI wires them together. The rules are enforced by dependency-cruiser (`npm run arch`) in CI.

## Why

Clear direction keeps the engine testable without the network and lets later layers be added without cycles.
