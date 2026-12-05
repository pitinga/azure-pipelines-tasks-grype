# Project Context: Grype - Installer & Scanner

## Purpose and boundaries

This independent MIT-licensed Azure Pipelines extension installs official Anchore Grype and Syft executables and runs native vulnerability scans. It does not implement vulnerability matching or remediation. Native report output is retained. The companion Gradle plugin and Vulnerability Reports extension are independent; neither is required. README.md and docs/TASK-INPUTS.md describe public configuration; docs/IMPLEMENTATION.md records implementation choices.

## Architecture and source map

- GrypeInstaller/task.json and GrypeInstaller/index.js define and execute the installer; GrypeScan/task.json and GrypeScan/index.js define native flags and the scan orchestration, including optional SBOM generation with Syft, path collision checks and report logging.
- lib/installer.js resolves stable releases from Anchore, restricts HTTPS redirect hosts, validates archive and executable SHA-256, selects platform/architecture assets, extracts, verifies cache markers and uses exclusive installation locks. lib/cli.js locates and invokes executables without a shell and verifies CLI versions. lib/ado.js integrates inputs, variables, PATH and task completion.
- tools/check-grype-contract.js checks the native CLI contract; tools/prepare.js and tools/verify-vsix.js prepare and validate the VSIX. tools/smoke-real.js exercises actual official downloads, concurrent installs and optional Syft SBOM/Grype scan. tests/ contains contract, lock, integration, provenance and task behavior tests.
- .github/workflows/validate-and-package.yml performs pinned real CLI checks and optional manual real downloads. Inspect package.json, vss-extension.json, .github/scripts/ and the isolated TFX lockfile for release and publication integrity.

## Deliberate design decisions

- Node24, minimum Azure agent 4.265.1, existing task Major @0, GUIDs and public inputs remain stable.
- Grype native long flags are authoritative; camelCase maps mechanically to native kebab-case. Unspecified flags preserve native configuration and environment defaults, explicit booleans remain explicit, repeated values preserve argument boundaries. Native exit code 2 is a policy failure; other nonzero exit codes are also failures. Do not silently reinterpret scanner results.
- Separate Grype/Syft versions from scanner flags, verify release assets and cached executable integrity, serialize installation per version/platform, never steal an orphan lock automatically. Protect native inputs and output files including path aliases, hard links and symlinks. Avoid stale report claims.
- GitHub Release and manual OIDC Marketplace Publishing use the exact CI-approved VSIX and SHA-256; no rebuild or stored PAT. English-only project-authored text, no unnecessary version bump for CI-only work.

## Review priorities

Examine flag coverage and optional Syft planning, argument injection and secret exposure, report path safety, streaming limits/timeouts/redirects, extraction and caching, lock races, cross-platform behavior, exit handling, compatibility, test fidelity and negative cases, CI provenance and packaging. Assess whether the current tests cover scanner threshold exit codes and actual CLI behavior without confusing mock tests with live validation.

## How to interpret evidence

Read the current source, manifests, tests, README.md, AGENTS.md, CONTRIBUTING.md and workflow definitions. This file describes intended architecture, not proof of correctness. Verify actual versions and commands in their source files. Identify contradictions and disclose areas not inspected. Static inspection cannot establish live service behavior or successful test execution. The manual AI Project Review writes only docs/ai-reviews/latest.md; it is not a release or implementation gate.
