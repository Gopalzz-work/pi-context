# Separate model exposure from MCP startup

## Status

Proposed

## Context

A deferred tool can belong to an already connected server.
A small initial declaration does not prove that the server stayed offline.

## Decision

Keep activation, exposure and connection timing separate.
Disabled prevents use. For enabled resources, offer Compact, Deferred and Full only where verified.
Compact provides a short description. Deferred omits the individual declaration until discovery.
Full provides the complete declaration immediately.

Test lazy startup independently. A lazy server must not connect during a menu refresh or token estimate.

## Alternatives

A single toggle cannot distinguish discovery from execution.
Treating deferred exposure as lazy startup would promise a connection delay that Pi does not guarantee.

## Consequences

Test the model-visible declarations and the server connection count separately.
Report unsupported combinations instead of silently connecting early.
Show token estimates as estimates, not measured cache savings.
