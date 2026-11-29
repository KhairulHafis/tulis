# House style report

Prod: branch main, ref main, commit d339cac, as of 1 Jan 2026 (3 days ago).

Tulis learned 15 conventions from 12 docs.

A convention needs 80% of uses, seen in at least 5 docs.

## Terminology

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Sign in | No clear convention: log in 58%, login 41% | 58% | 7 of 12 | 7 | [guides/configure.md:16](guides/configure.md#L16), [guides/install.md:16](guides/install.md#L16), [guides/monitor.md:16](guides/monitor.md#L16), [guides/remove.md:16](guides/remove.md#L16), [guides/upgrade.md:16](guides/upgrade.md#L16), [guides/backup.md:16](guides/backup.md#L16), [reference/api.md:12](reference/api.md#L12), [reference/cli.md:12](reference/cli.md#L12), [reference/config.md:12](reference/config.md#L12), [reference/errors.md:12](reference/errors.md#L12) |

## Phrasing

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Purpose clause position | Too few docs | 100% | 3 of 3 | 3 |  |

## Headings

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Page title case | No clear convention: Sentence case 58%, Title case 41% | 58% | 7 of 12 | 7 | [guides/backup.md:1](guides/backup.md#L1), [guides/configure.md:1](guides/configure.md#L1), [guides/install.md:1](guides/install.md#L1), [guides/monitor.md:1](guides/monitor.md#L1), [guides/remove.md:1](guides/remove.md#L1), [reference/api.md:1](reference/api.md#L1), [reference/cli.md:1](reference/cli.md#L1), [reference/config.md:1](reference/config.md#L1), [reference/errors.md:1](reference/errors.md#L1), [reference/limits.md:1](reference/limits.md#L1) |
| Lower heading case | Sentence case | 100% | 7 of 7 | 7 | [guides/backup.md:3](guides/backup.md#L3), [guides/configure.md:3](guides/configure.md#L3), [guides/install.md:3](guides/install.md#L3), [guides/monitor.md:3](guides/monitor.md#L3), [guides/remove.md:3](guides/remove.md#L3) |
| Heading end punctuation | No punctuation | 100% | 31 of 31 | 12 | [guides/backup.md:1](guides/backup.md#L1), [guides/configure.md:1](guides/configure.md#L1), [guides/install.md:1](guides/install.md#L1), [guides/monitor.md:1](guides/monitor.md#L1), [guides/remove.md:1](guides/remove.md#L1) |

## Procedures

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Procedure introduction | Heading only | 100% | 7 of 7 | 7 | [guides/backup.md:7](guides/backup.md#L7), [guides/configure.md:7](guides/configure.md#L7), [guides/install.md:7](guides/install.md#L7), [guides/monitor.md:7](guides/monitor.md#L7), [guides/remove.md:7](guides/remove.md#L7) |
| Step numbering | Sequential (`1. 2. 3.`) | 100% | 7 of 7 | 7 | [guides/backup.md:9](guides/backup.md#L9), [guides/configure.md:9](guides/configure.md#L9), [guides/install.md:9](guides/install.md#L9), [guides/monitor.md:9](guides/monitor.md#L9), [guides/remove.md:9](guides/remove.md#L9) |
| Step end punctuation | Period | 100% | 14 of 14 | 7 | [guides/backup.md:9](guides/backup.md#L9), [guides/configure.md:9](guides/configure.md#L9), [guides/install.md:9](guides/install.md#L9), [guides/monitor.md:9](guides/monitor.md#L9), [guides/remove.md:9](guides/remove.md#L9) |
| Step opening | Imperative verb | 100% | 14 of 14 | 7 | [guides/backup.md:9](guides/backup.md#L9), [guides/configure.md:9](guides/configure.md#L9), [guides/install.md:9](guides/install.md#L9), [guides/monitor.md:9](guides/monitor.md#L9), [guides/remove.md:9](guides/remove.md#L9) |

## Notes and warnings

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Note label format | Title case with colon (`Note:`) | 100% | 7 of 7 | 7 | [guides/backup.md:5](guides/backup.md#L5), [guides/configure.md:5](guides/configure.md#L5), [guides/install.md:5](guides/install.md#L5), [guides/monitor.md:5](guides/monitor.md#L5), [guides/remove.md:5](guides/remove.md#L5) |
| Note syntax | Blockquote label (`> **Note:**`) | 100% | 7 of 7 | 7 | [guides/backup.md:5](guides/backup.md#L5), [guides/configure.md:5](guides/configure.md#L5), [guides/install.md:5](guides/install.md#L5), [guides/monitor.md:5](guides/monitor.md#L5), [guides/remove.md:5](guides/remove.md#L5) |

## Code blocks

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Code fence style | Backticks (```` ``` ````) | 100% | 12 of 12 | 12 | [guides/backup.md:12](guides/backup.md#L12), [guides/configure.md:12](guides/configure.md#L12), [guides/install.md:12](guides/install.md#L12), [guides/monitor.md:12](guides/monitor.md#L12), [guides/remove.md:12](guides/remove.md#L12) |
| Language name for shell | bash | 100% | 7 of 7 | 7 | [guides/backup.md:12](guides/backup.md#L12), [guides/configure.md:12](guides/configure.md#L12), [guides/install.md:12](guides/install.md#L12), [guides/monitor.md:12](guides/monitor.md#L12), [guides/remove.md:12](guides/remove.md#L12) |
| Language tag on code blocks | Present | 100% | 12 of 12 | 12 | [guides/backup.md:12](guides/backup.md#L12), [guides/configure.md:12](guides/configure.md#L12), [guides/install.md:12](guides/install.md#L12), [guides/monitor.md:12](guides/monitor.md#L12), [guides/remove.md:12](guides/remove.md#L12) |
| Shell prompt | No prompt | 100% | 7 of 7 | 7 | [guides/backup.md:12](guides/backup.md#L12), [guides/configure.md:12](guides/configure.md#L12), [guides/install.md:12](guides/install.md#L12), [guides/monitor.md:12](guides/monitor.md#L12), [guides/remove.md:12](guides/remove.md#L12) |

## UI labels

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| UI label format | Bold | 100% | 7 of 7 | 7 | [guides/backup.md:10](guides/backup.md#L10), [guides/configure.md:10](guides/configure.md#L10), [guides/install.md:10](guides/install.md#L10), [guides/monitor.md:10](guides/monitor.md#L10), [guides/remove.md:10](guides/remove.md#L10) |

## Page shape

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Heading level jumps | No skips | 100% | 12 of 12 | 12 | [guides/backup.md:3](guides/backup.md#L3), [guides/configure.md:3](guides/configure.md#L3), [guides/install.md:3](guides/install.md#L3), [guides/monitor.md:3](guides/monitor.md#L3), [guides/remove.md:3](guides/remove.md#L3) |
| Intro paragraph after the title | No | 100% | 12 of 12 | 12 | [guides/backup.md:3](guides/backup.md#L3), [guides/configure.md:3](guides/configure.md#L3), [guides/install.md:3](guides/install.md#L3), [guides/monitor.md:3](guides/monitor.md#L3), [guides/remove.md:3](guides/remove.md#L3) |

## Common sections

- Before you begin: 7 of 12 docs (58%)
- Steps: 7 of 12 docs (58%)
- Options: 5 of 12 docs (41%)

## Doc types

| Doc type | Docs | Assigned by | Counts used |
| --- | --- | --- | --- |
| guides | 6 | folder (6) | Own |
| reference | 5 | folder (5) | Own |
| tutorials | 1 | folder (1) | Whole repo (fewer than 5 docs) |

### guides

Conventions that differ from the whole repo:

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Page title case | Sentence case | 100% | 6 of 6 | 6 | [guides/backup.md:1](guides/backup.md#L1), [guides/configure.md:1](guides/configure.md#L1), [guides/install.md:1](guides/install.md#L1), [guides/monitor.md:1](guides/monitor.md#L1), [guides/remove.md:1](guides/remove.md#L1) |
| Sign in | log in | 83% | 5 of 6 | 5 | [guides/configure.md:16](guides/configure.md#L16), [guides/install.md:16](guides/install.md#L16), [guides/monitor.md:16](guides/monitor.md#L16), [guides/remove.md:16](guides/remove.md#L16), [guides/upgrade.md:16](guides/upgrade.md#L16) |

Common sections:

- Before you begin: 6 of 6 docs (100%)
- Steps: 6 of 6 docs (100%)

### reference

Conventions that differ from the whole repo:

| Convention | Result | Share | Uses | Docs | Evidence |
| --- | --- | --- | --- | --- | --- |
| Page title case | Title case | 100% | 5 of 5 | 5 | [reference/api.md:1](reference/api.md#L1), [reference/cli.md:1](reference/cli.md#L1), [reference/config.md:1](reference/config.md#L1), [reference/errors.md:1](reference/errors.md#L1), [reference/limits.md:1](reference/limits.md#L1) |

Common sections:

- Options: 5 of 5 docs (100%)
