# Static Repository Review: Grype Installer & Scanner

- Reviewed commit: f019ae0e5ecfc34caef7c878cbd6c7d99ab9e549
- Generated (UTC): 2026-12-05T15:31:12+00:00
- [Workflow run](https://github.com/pitinga/azure-pipelines-tasks-grype/actions/runs/47536458403)
- Copilot CLI: GitHub Copilot CLI 1.0.121. Run 'copilot update' to check for updates.
- Method: static, read-only AI review; findings require human verification.

## Executive summary

The repository has a clear task boundary, shell-free scanner invocation, checksummed downloads, cache locking, path-collision checks, and a release flow that separates GitHub Releases from Marketplace publishing. I found no confirmed critical defect in the main scan path. The most significant conditional risk is that a writable cache’s adjacent hash marker does not protect against a malicious writer on a shared self-hosted agent. I also found a mutable tool installation in a workflow, a gap in testing actual threshold behavior, and two documentation/runtime-language inconsistencies.

## Scope and methodology

I read the project context, agent and contribution guidance, README, implementation and input documentation, manifests, examples, source modules, tests, build and packaging scripts, and workflow and release scripts. I compared the implementation with the documented flags, SBOM flow, cache guarantees, report-path protections, and release provenance. This was static inspection only: I did not run tests, build packages, contact external services, or verify external dependencies.

Binary icons were not inspected. I reviewed the TFX lockfile’s package identity and relevant override entries, not its entire transitive dependency inventory. No generated review or dependency installation directory appeared in the repository inventory.

## Architecture and repository assessment

The two Node24 Azure tasks use shared source libraries copied into their task directories during preparation. The scanner preserves argument boundaries, avoids a shell, distinguishes native flags from positional arguments, and checks report destinations against local inputs, symlinks, and hard links. The installer restricts download hosts, checks release asset hashes, serializes installs with locks, and rehashes cached executables.

Release and Marketplace workflows are separate. The GitHub Release workflow downloads the CI artifact rather than rebuilding it; Marketplace preflight checks release digest and CI provenance before publication. These controls are substantial, though mutable workflow tooling and the cache trust boundary merit attention below.

## Findings, ordered by severity

### P2 — Cache marker is not a trust boundary on shared self-hosted agents

**Confidence: High on the code behavior; conditional on the runner threat model.**  
**Affected:** `lib/installer.js`, `verifiedCache()` and the cache reuse branch of `installTool()` (also copied into `GrypeInstaller/lib/installer.js`).

The installer stores the extracted executable’s SHA-256 in `.verified` beside the executable. On reuse, it accepts the binary when its hash matches that marker. A process able to write to the shared cache can replace **both** files, after which the next job will accept the substituted executable. The version probe does not establish that the executable is authentic. On an agent reused across mutually untrusted jobs running as the same OS identity, this permits cache poisoning; ephemeral or trust-isolated agents are not affected in the same way.

**Recommendation:** Treat caches as trusted only within a single trust boundary. Separate agent pools/cache roots for untrusted and trusted workloads, and document that the marker detects accidental corruption rather than adversarial tampering. If adversarial cache reuse is required, validate against a digest held outside the writable cache.

**Regression test:** With an independent trusted digest in place, tamper with both the executable and marker and assert the cache is rejected. Also verify the documented runner-isolation policy for shared agents.

### P2 — AI review workflow installs an unpinned CLI in a privileged workflow

**Confidence: High.**  
**Affected:** `.github/workflows/ai-project-review.yml:28`; the workflows also reference Actions by mutable major tags such as `actions/checkout@v7`.

The manual review workflow installs `@github/copilot@latest` globally without a lockfile or fixed version. Its output is later passed to a separate job that can write a Markdown report to `main`. The write is constrained to that report path, which limits impact, but an unreviewed package update or compromised package can still execute in the review job and influence the generated artifact. Mutable Action tags similarly do not identify immutable code.

**Recommendation:** Pin the CLI to a reviewed version using a lockfile or other integrity-checked installation. Consider pinning Actions to full commit SHAs and updating them through a reviewed process.

**Regression test:** Add a workflow-policy check that rejects `@latest` installs and non-SHA Action references, allowing updates only when the pinned versions are deliberately changed.

### P2 — No automated test exercises real Grype threshold behavior

**Confidence: High.**  
**Affected:** `tests/integration.test.js:36–42`, `.github/workflows/validate-and-package.yml:61–70`, and `tools/smoke-real.js:54`.

The integration test uses a stub executable that exits with code 2; it verifies task failure handling, not that Grype’s `--fail-on` behavior produces that exit code. Regular CI runs the real CLI contract check, but sets `SMOKE_FULL_SCAN: 'false'`. The optional full scan runs only on manual dispatch and does not exercise `--fail-on`. In addition, the scanner integration tests explicitly skip on Windows (`tests/integration.test.js:24`, `:36`, `:45`, `:93`).

**Impact:** A change in the real CLI’s threshold/exit behavior, or a platform-specific task invocation issue, could pass the current task-level tests.

**Recommendation:** Add a deterministic test using a pinned Grype binary and controlled SBOM/database fixture that verifies both a non-triggering threshold and exit code 2 at the threshold. Include task invocation coverage on Windows where feasible.

**Regression test:** Run Grype through `GrypeScan` against the controlled fixture with and without `failOn`, then assert exit status, Azure task result, and report handling.

### P3 — Dependency override documentation does not match the manifest or lockfile

**Confidence: High.**  
**Affected:** `README.md:138`; `.github/tools/tfx/package.json:12–13`; `.github/tools/tfx/package-lock.json:1092,1962`.

The README says the TFX overrides are `glob 13.0.7` and `minimatch 11.0.1`. The manifest and lockfile instead specify `glob 14.0.6` and `minimatch 11.0.10`.

**Impact:** The documented supply-chain and advisory-mitigation record is stale, so reviewers cannot rely on it to identify the versions actually installed.

**Recommendation:** Update the README’s version and advisory rationale, or remove the hard-coded versions if they are no longer relevant.

**Regression test:** Check that documented override versions match `package.json` and the lockfile, or avoid duplicating those version claims in prose.

### P3 — Installer emits a non-English error message

**Confidence: High.**  
**Affected:** `lib/installer.js:25` and `GrypeInstaller/lib/installer.js:25`.

The asset-size-limit error is `Asset excedeu limite de tamanho.` Project guidance requires US English for runtime messages. This message is user-visible on an oversized download, and the language checker’s marker list does not appear to catch this wording.

**Recommendation:** Replace it with an English equivalent in the shared source and regenerate the task copy.

**Regression test:** Exercise the oversized-stream path and assert the resulting error is English; retain the language checker as a broader regression guard.

## Testing and coverage gaps

The tests cover native flag mapping, shell-free argument handling, cache tampering, installation locking, report path aliases, and synthetic exit-code handling. The real CLI check inspects help/parser compatibility and version output, but does not close the threshold-behavior gap described above. Windows task-level integration is skipped; macOS CI is temporarily suspended according to the workflow comment. No test results are claimed here.

## Security and supply-chain review

The installer’s HTTPS host allowlist, checksum verification, bounded asset size, extraction constraints, and lock behavior are positive controls. The Marketplace workflow uses short-lived OIDC credentials and checks release provenance; TFX is isolated and locked. The main security caveat is the cache marker’s dependence on the cache being trusted. The manually installed Copilot CLI and major-tag Action references are additional supply-chain hardening opportunities.

## Prioritized improvement roadmap

1. **High impact, medium effort:** Define and enforce cache isolation for shared self-hosted agents; do not treat a marker writable by the workload as adversarial integrity protection.
2. **Medium impact, low effort:** Pin the Copilot CLI and establish an immutable-reference policy for Actions.
3. **Medium impact, medium effort:** Add deterministic real-Grype threshold coverage and platform task-level coverage where practical.
4. **Low impact, low effort:** Correct the TFX override documentation and the installer error text.

## Limitations

This review cannot establish live GitHub, Marketplace, Azure Pipelines, or upstream Grype/Syft behavior. I did not run tests or packaging checks, inspect binary assets, audit every locked transitive dependency, or verify the current state of external releases and runner images.
