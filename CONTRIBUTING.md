# Contribution guidelines

US English (en-US) is the language of this project. Write all project-authored documentation, identifiers, labels, help, examples, comments, logs, errors, reports, tests, workflow names, release notes and filenames in English.

Keep native CLI flags, public configuration names, output keys, task names, GUIDs, publisher and extension ID, and existing compatibility contracts stable. Do not translate native tool output, user-supplied data, legal notices, names, or intentional multilingual encoding fixtures. Never change external data to satisfy a language check.

Document every public configuration property, its type, default, accepted values where applicable, and behavior when omitted. Distinguish task defaults from native CLI defaults and configuration/environment overrides. Preserve explicit false and zero. Update the README and contract tests in the same change.

Run `python3 tools/check-english.py --self-test`, `python3 tools/check-english.py` and `python3 tools/check-documentation.py` before submitting a pull request. The language check detects common Portuguese markers and is a regression guard, not proof that all prose is English. Review text manually. Intentional multilingual fixtures must be narrowly scoped and justified in `tools/english-exceptions.json` by exact path and line. Do not retain non-English legacy filenames. CI must pass before merging. Keep GitHub releases and publication independent; do not publish without authorization.
