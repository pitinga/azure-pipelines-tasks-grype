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
