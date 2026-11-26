# Ground rules (every agent must follow)

Set by the owner on 2026-11-26. `AGENTS.md` still applies; this file adds to it.

## Roles
- **Lead** (main Claude session): owns `DESIGN.md`, `TASKS.md`, `PROGRESS.md` stage status, answers agent questions, reviews every task, reports to the owner after each stage.
- **Agent**: does one task from `TASKS.md`, edits only the files that task owns.

## Questions and blockers
1. If the design is unclear and the choice is small and reversible: choose, then log it in `DECISIONS.md`.
2. If you are stuck, or the choice changes behaviour, data, privacy or another task's files: stop and end your run with `QUESTION FOR LEAD:` plus the options and your recommendation. The lead replies and you continue.
3. **Critical (lead must ask the owner):** deleting or losing user data; non-additive database changes; weakening privacy or adding any network use; removing a feature or logic; money, price or paywall; signing, publishing, pushing, committing or sending anything outside this computer; changing Claude Code settings, hooks or permissions.
- Routine work needs no approval. A dependency that the task cannot be done without may be installed with `npx expo install <pkg> -- --legacy-peer-deps`; log it in `DECISIONS.md` with the reason. If a tool call is denied by a permission check, do not work around it: report it.

## Product rules
- Everything stays on the phone. No network calls, analytics or cloud services.
- Android first. Do not break iOS-safe guards, but do no iOS work.
- Simplify the screens, never the logic. Every existing feature stays reachable (see the parity table in `DESIGN.md`).
- Follow `AGENTS.md`: no hard-coded currency or country, spend via `Analytics.spendEntries`, pay-cycle-aware periods, screens write through `src/data/`, `watch()` for lists, `afterChange()` after transaction edits, pure logic in `src/services/` with tests.

## Documentation (required before you finish)
| File | Write when |
|---|---|
| `DECISIONS.md` | You made any choice not already in `DESIGN.md` |
| `LOGIC.md` | You added or fixed any logic |
| `DESIGN.md` change log | Your build differs from the design in any way |
| `ISSUES.md` | You find a bug or critical issue, even outside your task |
| `PROGRESS.md` | You finish or block a task |

Agents may run in parallel, so **only append** to these files, using one shell command per entry (`cat >> docs/redesign/FILE.md <<'EOF' ... EOF`). Never rewrite them. Append `DESIGN.md` entries under its change log, which is the last section.

## Token rules
- Read only what your task lists. Search first (Grep/Glob), then read line ranges. Do not re-read a file you just edited.
- Do not read: `node_modules`, `android/` build output, lock files, `NEW_IMP_PLAN.MD`, other tasks' screens.
- In `DESIGN.md`, read only the sections your task names. In `mockup.dc.html`, Grep for your screen's `sc-if value="{{ isX }}"` block and read that range only.
- Tests: `npm run test:quiet 2>&1 | tail -n 15`. While iterating, run only your test file. Lint only your files: `npx eslint <files>`.
- Never print whole files or long logs to the terminal.
- Do not spawn further agents.
- Final reply: 10 lines or fewer (done, files changed, test result, not verified, questions). Details belong in the docs.

## Done means
1. Your files lint clean and the full test run passes.
2. New logic has tests.
3. Docs updated as above.
4. You state honestly what was not verified (anything not run on a phone is "not device-verified").
5. No git commit, push or branch change. Branch: `redesign/pot-ui`.

## Expo APIs
Before using an Expo API you have not already seen in this repo, check the SDK 57 docs. Fetch only the one page needed. If you cannot fetch it, check the installed package's type files and say so.
