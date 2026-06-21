---
name: git-commit-spec
description: Use when creating, reviewing, or suggesting git commit messages in this repository; enforces the zhiwho Conventional Commits style, scopes, body/footer guidance, and verification expectations.
---

# Git Commit Specification

Zhiwho uses a Conventional Commits style history. Commit messages should be concise, machine-readable, and useful to maintainers reviewing changes months later.

## Format

```text
<type>(<scope>): <subject>

<body>

<footer>
```

Only the first line is required. Use the body and footer when the change needs context, migration notes, or issue references.

## Subject Line

- Use lowercase `type`.
- Use an optional lowercase `scope` when it clarifies the affected area.
- Use imperative mood: `add`, `fix`, `update`, `remove`, `document`.
- Keep the subject under 72 characters when practical.
- Do not end the subject with a period.

Good:

```text
feat(tui): prepend refreshed feed items
fix(cache): preserve cached feed order
docs(readme): document local data files
ci: add node build workflow
```

Avoid:

```text
fixed stuff
Update README.
changes
WIP
```

## Types

Use one of these types:

| Type | Use For |
| --- | --- |
| `feat` | User-facing features or meaningful capability additions |
| `fix` | Bug fixes and behavior corrections |
| `perf` | Performance improvements without behavior changes |
| `refactor` | Code restructuring without user-facing behavior changes |
| `docs` | Documentation-only changes |
| `test` | Tests, fixtures, and test infrastructure |
| `build` | Build system, package metadata, lockfile, or dependency changes |
| `ci` | GitHub Actions and CI/CD configuration |
| `chore` | Maintenance that does not fit another type |
| `style` | Formatting-only changes with no semantic effect |
| `revert` | Reverts a previous commit |

## Scopes

Prefer a scope when a change is not repository-wide. Use established scopes where possible:

| Scope | Area |
| --- | --- |
| `tui` | Terminal feed, detail, profile, and keyboard UI |
| `cli` | Commander commands and command-line behavior |
| `browser` | Playwright browser wrapper and navigation |
| `auth` | Login, cookies, and authentication checks |
| `cache` | Local cache database and cache behavior |
| `config` | Local configuration loading and writing |
| `reader` | Question/article reading flows |
| `publish` | Article publishing and answering flows |
| `docs` | README and project documentation |
| `ci` | GitHub Actions workflows |
| `deps` | Dependency and lockfile updates |

If multiple areas change, choose the most user-visible or architecturally central scope. Omit the scope for truly repository-wide changes.

## Body

Use a body when the subject alone does not explain the change. The body should explain why the change was made and any important tradeoffs.

Wrap body lines near 72 characters when practical.

Example:

```text
fix(tui): expand collapsed follow feed groups

Zhihu renders collapsed follow-feed groups as role=button divs rather
than normal buttons. Include those nodes in the expansion pass so the
TUI can collect the items hidden behind "dynamic collapsed" rows.
```

## Footers

Use footers for issue references, breaking changes, and co-authorship.

Issue references:

```text
Fixes #42
Refs #51
```

Breaking changes:

```text
BREAKING CHANGE: cache records now use versioned keys and old cache
files must be deleted manually.
```

Co-authorship:

```text
Co-authored-by: Name <name@example.com>
```

## Breaking Changes

Mark breaking changes in one of two ways:

```text
feat(cli)!: rename feed command options
```

or:

```text
feat(cli): rename feed command options

BREAKING CHANGE: --headless-feed was removed. Use config set headless
instead.
```

Use breaking-change markers for changes that require users, scripts, or stored local data to be updated.

## Reverts

Use `revert` and include the original commit hash when possible:

```text
revert: revert feed refresh merging

This reverts commit abc1234.
```

## Commit Size

Keep commits focused:

- One behavior change per commit when practical.
- Separate unrelated documentation, CI, and code changes.
- Include generated lockfile changes with the dependency change that caused them.
- Do not include `dist/`, `node_modules/`, local cookies, or local cache files.

## Verification Notes

For non-trivial code changes, mention verification in the pull request or final handoff, not necessarily in the commit subject.

Expected checks before pushing:

```bash
npm test
npm run build
node dist/index.js --help
```

When changing the TUI, run it locally when possible:

```bash
npm run dev
```

## Examples For This Repository

Feature:

```text
feat(tui): add profile category navigation
```

Bug fix:

```text
fix(tui): keep refreshed feed items at the top
```

Documentation:

```text
docs(readme): add installation and privacy sections
```

CI:

```text
ci: add node matrix build workflow
```

Dependency update:

```text
build(deps): update playwright
```

Maintenance:

```text
chore: add commit message specification
```
