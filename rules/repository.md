# Documentation and Repository

## File Organization

Keep modules cohesive and decoupled, matching the repository's existing layout and conventions. Split files only when distinct responsibilities warrant it; avoid unrequested file-splitting churn.

## Dependencies and Reuse

When implementing new features or components:

- Check existing repository utilities and standard library capabilities before writing new abstractions or adding packages.
- Before adding a dependency, vet maintenance, license, security advisories, and transitive footprint.
- Choose the simplest design that meets the current requirement without speculative extension points.

## Documentation

- Create a new doc only when asked or when the repository's layout calls for one.
- Docs describe current state; history lives in git.
- Keep each contract in one canonical place and link rather than duplicating.
- Follow existing repository conventions for doc naming and navigation links.

## Repository

- Replace instead of forking: no `_v2` copies.
- Keep temporary files in separate temp directories, outside tracked project trees.
