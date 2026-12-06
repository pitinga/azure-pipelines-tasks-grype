# Grype - Installer & Scanner — Azure Pipelines

Two independent Node24 tasks (agent >= 4.265.1). GrypeInstaller@0 installs official Grype and Syft releases, verifies SHA-256, caches by version/platform and exposes both binaries in the same job. GrypeScan@0 maps native Grype long flags mechanically from camelCase, following [gradle-plugin-grype](https://github.com/pitinga/gradle-plugin-grype). The [Grype CLI reference](https://oss.anchore.com/docs/reference/grype/cli/) is the source of truth.

## Usage

```yaml
- task: GrypeInstaller@0
  displayName: Install Grype and Syft
  inputs:
    grypeVersion: latest
    syftVersion: latest
- task: GrypeScan@0
  displayName: Scan project
  inputs:
    workingDirectory: '$(Build.SourcesDirectory)'
    target: 'dir:.'
    output: |
      table
      json=$(Build.ArtifactStagingDirectory)/grype.json
    onlyFixed: true
    failOn: high
    sortBy: severity
    byCve: true
    exclude: |
      **/node_modules/**
      **/.git/**
```

Unspecified flags are omitted; explicit true and false are sent. Strings are native values; repeated flags use one value per line or JSON arrays. The task does not maintain allowlists of output formats, severity, scope, or sort values; Grype validates them. Exit code 2 from Grype fails the step, as do other nonzero exit codes. Use Azure's `continueOnError` only when intended.


## Agent-local databases and concurrent scanners

Each self-hosted agent should have its own physical `$(Agent.ToolsDirectory)` (normally `$(Agent.WorkFolder)/_tool`). **Do not configure multiple concurrently scanning agents to share this directory.** A shared override can cause database/cache contention or corruption; administrators are responsible for coordination in that configuration. Existing binary installation locks remain, but they do not coordinate database reads and updates. Separate agents and VMs with independent directories do not need shared database locks.

The installer uses verified version-specific executables from the agent tools directory, not system-installed binaries. By default, `prepareDatabase: true` prepares the persistent database at `$(Agent.ToolsDirectory)/pitinga-scanner-cache/grype` on each Installer invocation, including binary cache hits, using native update/freshness checks. Set `prepareDatabase: false` for binary-only installation. Update failure fails the Installer; the managed database path is only exposed after successful preparation. No automatic remote fallback or relaxed native validation is added. In the same job, Scan uses the Installer's executable and prepared database, disables automatic database updates unless explicitly overridden, and retains native analysis behavior. Syft has no Grype vulnerability database to update. Explicit cache environment or configuration inputs opt out of managed cache defaults; explicit update settings remain native overrides. Database management commands remain available. Standalone Scan without a prepared database preserves existing native behavior, including PATH lookup. Keep managed scans and database preparation sequential within each agent job; path isolation is not a security boundary between workloads sharing an OS account. The adjacent `.verified` digest detects accidental corruption, not deliberate replacement of both the binary and marker by a process with write access. Use separate trusted agent pools, OS identities and cache directories for mutually untrusted workloads; do not reuse a writable cache across trust boundaries.

## Complete task input reference

See [all Installer and Scan inputs, declared types, required status and task defaults](docs/TASK-INPUTS.md). Empty native inputs preserve configuration and environment defaults except for managed database settings.

## Native CLI inputs

| Property | Grype flag | Value |
| --- | --- | --- |
| `addCpesIfNone` | `--add-cpes-if-none` | true / false |
| `all` | `--all` | true / false (config locations) |
| `byCve` | `--by-cve` | true / false |
| `config` | `--config` | Value(s) |
| `distro` | `--distro` | Value(s), depending on subcommand |
| `exclude` | `--exclude` | Value(s) |
| `failOn` | `--fail-on` | Native value |
| `file` | `--file` | Native value |
| `from` | `--from` | Value(s) |
| `help` | `--help` | true / false |
| `ignoreStates` | `--ignore-states` | Value(s) |
| `name` | `--name` | Native value |
| `onlyFixed` | `--only-fixed` | true / false |
| `onlyNotfixed` | `--only-notfixed` | true / false |
| `output` | `--output` | Value(s) |
| `platform` | `--platform` | Native value |
| `profile` | `--profile` | Value(s) |
| `quiet` | `--quiet` | true / false |
| `scope` | `--scope` | Native value |
| `showSuppressed` | `--show-suppressed` | true / false |
| `sortBy` | `--sort-by` | Native value |
| `template` | `--template` | Native value |
| `verbose` | `--verbose` | Native value |
| `version` | `--version` | true / false |
| `vex` | `--vex` | Value(s) |
| `load` | `--load` | true / false |
| `packages` | `--packages` | true / false |
| `vulns` | `--vulns` | true / false |
| `broadCpeMatching` | `--broad-cpe-matching` | true / false |
| `ecosystem` | `--ecosystem` | Native value |
| `fixedState` | `--fixed-state` | Value(s) |
| `limit` | `--limit` | Native value |
| `modifiedAfter` | `--modified-after` | Native value |
| `pkg` | `--pkg` | Value(s) |
| `provider` | `--provider` | Value(s) |
| `publishedAfter` | `--published-after` | Native value |
| `vuln` | `--vuln` | Value(s) |
| `id` | `--id` | Value(s) |

Some flags are subcommand-specific. For example:

```yaml
- task: GrypeScan@0
  displayName: Database status
  inputs:
    command: 'db status'
    output: json
- task: GrypeScan@0
  displayName: Search CVE
  inputs:
    command: 'db search'
    vuln: 'CVE-2021-44228'
    output: json
```

Use `command` for subcommand tokens (space-separated or JSON array), `arguments` for positional arguments (newline-separated or JSON array), and `target` for the final positional argument. No target is required for native help, version, subcommands or stdin use. All subprocesses run without a shell. Use `options` (JSON object with camelCase keys) for newly introduced flags, e.g. `{"futureFlag":true}`; this is not required for any of the declared 38 flags. Duplicate options are rejected.

## Azure-specific settings

| Input | Purpose |
| --- | --- |
| `workingDirectory` | Defaults to $(System.DefaultWorkingDirectory). |
| `generateSbom` | Optional independent Syft cataloging before Grype scans the resulting SBOM. Requires a single scan target. |
| `sbomFile` | Persist generated Syft JSON; omit to use and clean up a temporary file. |
| `command`, `arguments`, `target`, `options` | Native invocation structure and future options. |

With generateSbom, explicit from, exclude, scope, platform and name (mapped to Syft's --source-name) options go to Syft, not Grype; Grype-specific config/profile and other flags apply to the Grype scan only. Use SYFT_* environment variables for independent Syft configuration. Do not use a report path equal to the target or generated SBOM. Use step-level `env` for GRYPE_DB_AUTO_UPDATE, GRYPE_DB_CACHE_DIR and other native environment settings. Use native Azure YAML step properties (displayName, condition, continueOnError, timeoutInMinutes, env, enabled, name); dependsOn is a job/stage property, not a task input. Install and authenticate registries in the same job before scanning.

## Installer

Both grypeVersion and syftVersion default to latest; use fixed stable release versions for reproducibility. The installer exposes GRYPE_PATH, GRYPE_VERSION, SYFT_PATH, SYFT_VERSION and updates job PATH. No sudo, no bundled npm runtime dependencies. Syft CLI is optional for direct Grype scans.

## Releases and development

Version 0.1.4 intentionally changes the experimental GrypeScan@0 inputs to the native contract; no legacy aliases. Installer unchanged. Extension ID, task GUIDs, Node24 and Major @0 remain unchanged. The one-time approved pre-stable transition is documented in version governance; subsequent incompatible changes continue to require Major increments. See [examples](examples/) and [implementation](docs/IMPLEMENTATION.md).

```powershell
npm run check
npm run package:vsix
npm run verify:vsix
```

CI validates Node24 on Linux, Windows and macOS and packages the VSIX with MIT license. The GitHub Release workflow remains independent of Marketplace and uses immutable tags; the Marketplace workflow is manual. Actual Azure agent homologation remains separate. To test selected official downloads, manually run `Validate and Package` with `realDownloads: true`, select `grypeVersion` and `syftVersion` (default `latest`), and enable `fullScan` for the optional Linux SBOM scan. Normal pinned CI tests still run.

- [Grype CLI](https://oss.anchore.com/docs/reference/grype/cli/)
- [Grype configuration](https://oss.anchore.com/docs/reference/grype/configuration/)
- [Syft CLI](https://oss.anchore.com/docs/reference/syft/cli/)

## 0.1.5 improvements

The installer rehashes cached executables using SHA-256 recorded after verified extraction; legacy or invalid markers trigger reinstall. GrypeScan logs its internal version, the actual CLI version, Node.js and agent version (Syft when used). Explicit output files are checked against canonical input paths and hard links before execution; newly written reports are logged on success or vulnerability threshold exit 2. The pinned real CLI contract is checked in Linux CI against 0.122.0, and the optional manual real-download checks in `Validate and Package` test selected versions for drift. All 0.1.4 inputs, GUIDs and Major @0 are preserved.

## Marketplace Trusted Publishing

The manual `publish-public.yml` workflow defaults to `publish-oidc`, which submits the existing CI-approved GitHub Release VSIX using a short-lived Marketplace credential obtained from GitHub OIDC. The `oidc-probe` mode is read-only and remains available for diagnostics. Configure the Marketplace trusted publishing policy for this repository, the workflow filename and the `marketplace-production` GitHub environment restricted to `main`. Publication checks the release digest, CI provenance, task identity and duplicate Marketplace versions. No permanent PAT or repository secret is required. Marketplace publication is manual and independent of GitHub Releases.

TFX tooling is isolated under .github/tools/tfx with an npm lockfile; npm ci and npm audit gate packaging and manual Marketplace workflows. The exact TFX version and security overrides are maintained in [.github/tools/tfx/package.json](.github/tools/tfx/package.json) and its lockfile; these are the authoritative dependency versions. These are CI-only dependencies, not bundled into the VSIX. Use Node24 for all tooling. No force audit fix or downgrade.

## 0.1.6 improvements

Grype and Syft installation uses an exclusive directory lock per tool, resolved version, OS and architecture. Concurrent jobs wait up to 15 minutes (500 ms polling), recheck the SHA-256 cache under lock, and download only once. A crash-orphan lock is not stolen; inspect `owner.json` (PID, hostname, start time) and remove the lock manually only after confirming no installation is running. Verified staging is on the same filesystem and published via atomic rename; Windows ZIP extraction reads only the expected root executable through .NET. The mandatory CI runs concurrent real installations and CLI checks on each enabled platform. The temporary macOS suspension remains until December 11, 2026. No changes to GrypeScan or task Major @0.

## Complementary security extensions

Extend Grype scans with independent vulnerability detection and consolidated reporting.

| Extension | Purpose | Links |
| --- | --- | --- |
| Trivy - Installer & Scanner | Complement Grype with Trivy vulnerability scanning for container images and other supported targets. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.azure-pipelines-tasks-trivy) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-trivy) |
| Vulnerability Reports & Quality Gates | Consolidate native Trivy and/or Grype JSON reports, deduplicate findings and apply fix-aware security quality gates. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.pitinga-vulnerability-report-tasks) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-vulnerability-reports) |

All three extensions can be installed and used independently.

## Explore more extensions by pitinga

| Extension | Purpose | Links |
| --- | --- | --- |
| Azure Repos Git - Tasks | Automate Azure Repos Git operations in Azure Pipelines. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.azure-pipelines-tasks-git) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-git) |
| Database Migration Tasks for Flyway OSS | Install, execute and audit Flyway OSS migrations. | [Marketplace](https://marketplace.visualstudio.com/items?itemName=pitinga.pitinga-database-migration-tasks) · [GitHub](https://github.com/pitinga/azure-pipelines-tasks-flyway) |

[Complete extension catalog](https://github.com/pitinga/azure-pipelines-tasks-vulnerability-reports/blob/main/docs/EXTENSIONS.md) · [View all Marketplace extensions](https://marketplace.visualstudio.com/publishers/pitinga) · [GitHub projects](https://github.com/pitinga)


### Cancellation and lock recovery

On SIGINT, SIGTERM or Windows SIGBREAK, the Node task requests cancellation, stops the active direct native child (escalating after one second on Unix), waits for closure and prevents subsequent native commands or success publication. Installer HTTP requests and lock waits observe cancellation. This supplements Azure agent process-tree cleanup; forced termination and detached descendants are not guaranteed to be cleaned up. Windows retries transient owned lock cleanup errors for at most two seconds without recursive deletion or lock stealing. Persistent failures require operator inspection. A valid observed lock has a 15-minute wait; unobservable Windows EPERM is retried for at most two seconds to distinguish deletion races from permission denial.

Version probes use the same cancellation-aware asynchronous child lifecycle as scans, with a 30-second timeout and a 1 MiB limit per output stream. The regular validation matrix exercises a real critical vulnerability threshold and clean fixture on every enabled OS, including Windows.

GitHub Actions are pinned to full upstream commit SHAs with their major version recorded in comments. To update a pin, resolve the intended upstream release, verify its Node24 runtime and review the change in a pull request; keep validation and packaging green. The manual Copilot review CLI update policy remains separate from release CI.
