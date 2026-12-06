# Complete task input reference

All defaults are task defaults. Empty native inputs are omitted from the command line. Installer-prepared cache defaults are described in README; explicit native overrides remain available. Explicit false and zero are forwarded.

## GrypeInstaller@0

Install Grype and Syft from official releases, detecting OS/CPU and verifying SHA-256.

| Input | Type | Required | Task default | Description |
| --- | --- | --- | --- | --- |
| `grypeVersion` | `string` | Yes | `latest` | `latest` or a stable version such as `0.122.1` / `v0.122.1`. Each version is resolved and verified against official GitHub releases. |
| `syftVersion` | `string` | Yes | `latest` | `latest` or a stable version such as `1.57.2` / `v1.57.2`. Grype uses the Syft library internally; the installer also makes the Syft CLI available. |

| `prepareDatabase` | `boolean` | No | `true` | Prepare and update the vulnerability database in the agent tools directory using native Grype commands. Set false for binary-only installation. |

## GrypeScan@0

Run the native Grype CLI using camelCase properties, scans and subcommands.

| Input | Type | Required | Task default | Description |
| --- | --- | --- | --- | --- |
| `command` | `string` | No | `''` | Empty for a scan; e.g. db search, db status, config, explain. Also accepts a JSON array. |
| `target` | `string` | No | `''` | Native positional argument, e.g. dir:., registry:alpine:latest, sbom:report.json. |
| `arguments` | `multiLine` | No | `''` | Positional arguments before target, one per line or JSON array. |
| `workingDirectory` | `string` | No | `$(System.DefaultWorkingDirectory)` | Existing working directory; supports relative files and targets. |
| `addCpesIfNone` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `all` | `string` | No | `''` | config locations: true/false; empty preserves native default. |
| `byCve` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `config` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `distro` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array when supported by the subcommand. |
| `exclude` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `failOn` | `string` | No | `''` | Native value; empty omits the flag. |
| `file` | `string` | No | `''` | Native value; empty omits the flag. |
| `from` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `help` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `ignoreStates` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `name` | `string` | No | `''` | Native value; empty omits the flag. |
| `onlyFixed` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `onlyNotfixed` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `output` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. E.g. table or json=report.json. |
| `platform` | `string` | No | `''` | Native value; empty omits the flag. |
| `profile` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `quiet` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `scope` | `string` | No | `''` | Native value; empty omits the flag. |
| `showSuppressed` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `sortBy` | `string` | No | `''` | Native value; empty omits the flag. |
| `template` | `string` | No | `''` | Native value; empty omits the flag. |
| `verbose` | `string` | No | `''` | Native value; empty omits the flag. Nonnegative integer count. |
| `version` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `vex` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `load` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `packages` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `vulns` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `broadCpeMatching` | `string` | No | `''` | Empty preserves native default; explicit true/false. |
| `ecosystem` | `string` | No | `''` | Native value; empty omits the flag. |
| `fixedState` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `limit` | `string` | No | `''` | Native value; empty omits the flag. |
| `modifiedAfter` | `string` | No | `''` | Native value; empty omits the flag. |
| `pkg` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `provider` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `publishedAfter` | `string` | No | `''` | Native value; empty omits the flag. |
| `vuln` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `id` | `multiLine` | No | `''` | Native value; multiple values on separate lines or as a JSON array. |
| `generateSbom` | `boolean` | No | `false` | When true, generate Syft JSON and scan it with Grype. Useful for a traceable SBOM. Leave false to scan an existing SBOM. |
| `sbomFile` | `string` | No | `''` | Used with generateSbom=true. Empty: temporary file removed after scan; supplied path: preserved. |
| `options` | `multiLine` | No | `''` | JSON object with camelCase properties for future flags. Do not duplicate configured properties. |
