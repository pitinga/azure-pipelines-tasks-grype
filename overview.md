# Grype - Installer & Scanner — Azure Pipelines

Independent extension with two Node24 tasks to install the Anchore tools and scan for vulnerabilities.

- **GrypeInstaller@0**: official Grype and Syft downloads, SHA-256 verification and cache by OS/architecture. Supports latest or pinned versions.
- **GrypeScan@0**: scan images, directories, files, registries and SBOMs. Native options include --fail-on, --only-fixed, --by-cve, --output, --file, --vex and --exclude.

```yaml
- task: GrypeInstaller@0
  inputs:
    grypeVersion: latest
    syftVersion: latest

- task: GrypeScan@0
  inputs:
    workingDirectory: '$(Build.SourcesDirectory)'
    target: 'dir:.'
    output: json
    file: '$(Build.ArtifactStagingDirectory)/grype.json'
    failOn: high
    onlyFixed: true
```

Both installer version inputs default to latest and may be omitted. Pin versions for reproducible scans. Requires Azure Pipelines agent >= 4.265.1 (Node24). No bundled credentials, sudo or third-party installation scripts. Authenticate to private ACR in the same job before scanning. Native --fail-on returns exit code 2 when its threshold is reached; nonzero exit codes fail the task.

38 native properties, SHA-256 cache revalidation, dynamic version banners and report identification.

[Documentation, parameters and examples](https://github.com/pitinga/azure-pipelines-tasks-grype) · [Complete input reference](https://github.com/pitinga/azure-pipelines-tasks-grype/blob/main/docs/TASK-INPUTS.md)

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


**Self-hosted agents:** keep each agent's physical `$(Agent.ToolsDirectory)` separate when scanners run concurrently. Sharing it is not recommended; administrators must manage concurrency if overriding it. The installer prepares an agent-local database by default; use `prepareDatabase: false` for binary-only installation.
