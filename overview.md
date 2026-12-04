# Grype - Installer & Scanner — Azure Pipelines

Extensão independente com duas tasks Node24 para instalar os scanners Anchore e analisar vulnerabilidades.

- **GrypeInstaller@0**: downloads oficiais do Grype e Syft com verificação SHA-256 e cache por SO/arquitetura. Suporte a `latest` ou versões fixas.
- **GrypeScan@0**: scans de imagens, diretórios, arquivos, registries e SBOMs. Opções nativas como `--fail-on`, `--only-fixed`, `--by-cve`, `--output`, `--file`, `--vex`, `--exclude`.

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

**Requer agente Azure Pipelines >= 4.265.1 (Node24).** Não contém credenciais, não exige sudo e não executa scripts de instalação de terceiros. Para ACR, autentique-se antes no mesmo job. `--fail-on` retorna código 2 quando o limiar configurado é atingido.

Documentação, parâmetros e exemplos: https://github.com/pitinga/azure-pipelines-tasks-grype

Versão 0.1.5: 38 propriedades nativas, revalidação SHA-256 do cache, banner dinâmico e identificação dos relatórios gerados.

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
