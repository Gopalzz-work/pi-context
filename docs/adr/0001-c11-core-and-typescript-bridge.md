# Use a C11 core and a thin TypeScript bridge

## Status

Proposed

## Context

Pi 1.10.0 supports TypeScript and JavaScript extensions but has no native C11 extension interface.
A standalone C program cannot provide the requested menu inside Pi.

## Decision

Keep resource discovery, configuration, validation and launch decisions in a portable ISO C11 core.
Use TypeScript only for Pi integration, including the searchable `/context` menu.
The bridge must not implement a second set of configuration rules.

## Alternatives

A C11-only launcher would need an external menu.
A TypeScript-only extension would not meet the C11 requirement.

## Consequences

Build with CMake for Windows and Linux. Isolate platform-specific code from the core.
Use [c-cpp-skills](https://github.com/Gopalzz-work/c-cpp-skills) for development and verification.
