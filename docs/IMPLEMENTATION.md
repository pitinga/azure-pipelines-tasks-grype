# Implementation, compatibility and validation

## Architecture

- Independent GrypeInstaller@0 and GrypeScan@0 tasks using Node24, each with index.js and local CommonJS libraries; no bundled node_modules dependencies.
- Installer resolves official Anchore releases and assets, downloads tar.gz/ZIP, verifies SHA-256, extracts the executable on Linux/macOS and uses PowerShell for ZIP extraction on Windows. The cache is marked verified.
- Scanner passes argument arrays to spawn with shell:false; targets are not interpreted by a shell.
- Platform detection uses process.platform (linux, darwin, win32) and process.arch (x64, arm64). Assets must exist in the release.
- Native --fail-on high returns exit code 2 for relevant findings; any nonzero exit code fails the task.

## Differences from Trivy

| Trivy | Grype |
| --- | --- |
| TrivyInstaller@0 | GrypeInstaller@0 installs Grype and Syft |
| TrivyScan@0 | GrypeScan@0 |
| --exit-code | --fail-on (exit code 2 at threshold) |
| --ignore-unfixed | --only-fixed or --ignore-states not-fixed,unknown,wont-fix |
| --severity HIGH,CRITICAL | No equivalent primary CLI severity filter; --fail-on high gates findings, not filters low severity results |
| --format json | --output json |
| --output file | --file file |
| --skip-db-update | GRYPE_DB_AUTO_UPDATE=false |
| image / fs subcommands | target with docker:, dir:, sbom: prefixes or --from |

## Security strategy

- No automatic remote curl-to-shell installation scripts.
- Only official GitHub HTTPS hosts and authorized githubusercontent.com redirects.
- SHA-256 verified against the release's official checksums.
- Shell-free process invocation and job-local PATH without global privileges.
- Stable versions only; no prereleases.
- Cache by tool, version, OS and architecture.
- GITHUB_TOKEN is used only for API requests, never sent to the CDN.

## Validation checklist

1. Test pinned and latest installations on Ubuntu x64; verify grype version and syft version.
2. Repeat to verify cache, variables and PATH across tasks in the same job.
3. Test Windows x64 and macOS ARM64 with actual downloads when available.
4. Scan dir:., Docker/ACR images, Syft JSON SBOMs and JAR files.
5. Verify table/JSON/SARIF output, report files, Syft SBOMs and artifacts.
6. Test omitted failOn and failOn: high with exit code 2 for findings.
7. Validate onlyFixed, ignoreStates, exclude, VEX, configuration files and offline database.
8. Verify the VSIX in real Azure Pipelines before publication.
9. Confirm versions, README, immutable tag and GitHub Release VSIX.

## Native contract

camelCase properties map mechanically to native flags, including subcommands. Omitted flags remain omitted; explicit booleans are preserved. Grype validates native values. command, arguments and target define invocation. options is a JSON object for future flags. env uses native Azure Pipelines settings. Syft generation forwards explicit from, exclude, scope, platform and name (as --source-name); Grype-specific configuration is not reinterpreted as Syft configuration.

The 0.1.5 revision added all for config locations, executable SHA-256 cache revalidation and legacy marker repair, real CLI contract/parser positive and negative controls, dynamic version banners and report identification on exit 2. Canonical paths and inodes protect explicit scan inputs from report overwrite.

GitHub CI uses Node24. GitHub Release and Marketplace publication are independent.
