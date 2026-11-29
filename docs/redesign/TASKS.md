# Task plan

Tasks in the same wave own different files and may run in parallel. Only the lead edits this file.
Model: `sonnet` by default; `haiku` for mechanical checks. The lead reviews each result before the next wave.

| Wave | ID | Task | Owns | Needs | DESIGN.md sections |
|---|---|---|---|---|---|
| 1 | T1 | UI foundation: theme tokens + light/dark/system hook, bundled fonts, base components (restyle `ui.js`, keep its exports working), 3 tabs + add button shell using existing screens, contrast unit test | `src/theme/`, `src/components/ui.js`, new `src/components/kit/`, `App.js`, `app.json`, android theme/colors resources, `package.json` | - | 2,3,4 |
| 1 | T2 | Trust fixes F1, F2; investigate F3 (report only) | `VoiceService.js`, `Backup.js`, `BackupService.js`, `BackupCrypto.js`, their tests | - | 6 (F rows) |
| 2 | T3 | Money correctness N6, N7, N8, N9 (additive migration only) | `src/db/`, `src/data/`, parser/ingest/analytics/transfer services, tests | T2 | 6 |
| 2 | T4 | Daily logic N1-N5 (pure services + tests) | new files in `src/services/` | - | 6 |
| 3 | T5 | Today + Sort | `Dashboard.js` or new Today/Sort screens | T1,T4 | 2,3,5.1,5.2,7 |
| 3 | T6 | Activity List + Insights + Story | `Ledger.js`, `Analytics.js` screen, `charts.js`, new Story | T1,T4 | 2,3,5.3-5.5,7 |
| 3 | T7 | Money | `Accounts.js`, `Plan.js`, new Money screen, `AccountForms.js`, `PlanForms.js` | T1,T3 | 2,3,5.6,7 |
| 4 | T8 | Quick add + payment detail | `TransactionForm.js`, `TransactionDetail.js`, `CategoryPicker.js`, `SplitSheet.js` | T5-T7 | 5.7,5.8 |
| 4 | T9 | Settings, onboarding, lock, paywall, remaining sheets and screens | the rest of `src/screens/`, `src/components/` | T5-T7 | 5.9,5.10 |
| 5 | T10 | Motion + haptics, accessibility pass | cross-cutting (runs alone) | T8,T9 | 2 |
| 5 | T11 | QA: parity table, hard-coded colors, tests, lint, Android build | read-only + `ISSUES.md` | T10 | 7 |

Shared-file rule: `App.js` and `package.json` belong to T1 in wave 1. Later tasks that need to register a screen edit only their own lines in `App.js`.

## Added after wave 2 review (lead)
- T5 (Sort): also show payments flagged `dup_state SUSPECT` and let the user keep both or mark as duplicate (see "T3 API for screens").
- T6 (Activity): a way to see and restore hidden duplicate messages (`dup_state MERGED`); cash moves labelled "not spending".
- T7 (Money): cash pocket (count, adjust, undo), balance check match/gap, `observeBalanceMovements()` and `netWorth()`, card dues marked as estimate when no due was stated, review of old ATM rows with undo (I-T3-1).
- T5 (Today): show `flags.salaryLate` with the planning window used.
- T12 (after wave 3, money fixes): I-T3-2, I-T3-3.

## Release (lead, after T5-T10 and T12; T11 dropped per D7)
- R1: build a release APK signed with a new release key (not the debug key, I-8), keys and passwords kept outside the repo and OneDrive; `enforcePaywall` stays false (no Play product yet); internet permission unchanged (owner decision pending); install with adb. Do not launch or test the app. Never uninstall an existing app without asking the owner.
- T8 also: I-T5-1 and the T8 half of I-T6-1 (theme sheets), cash payments via recordCashPayment, cash withdrawal entry.
- T9 also: I-L-1, I-L-2, theme switch, reduce motion in the shared Sheet.
- T12 also: I-T4-1, I-T7-2, I-T6-2.

## Round 2
| Wave | ID | Task | Owns | Needs |
|---|---|---|---|---|
| 6 | T13 | N11 + N12 logic and data (additive migration, compatibility with old categories, totals) | db, data, existing services, constants/categories.js | - |
| 6 | T14 | N13 India list + matcher as new pure files | new files under src/regions/india/ and src/services/MerchantMatcher.js, their tests | - |
| 7 | T15 | Hook matcher into capture, old-payment preview/apply/undo, N10 logic and data | ingest, data, services | T13, T14 |
| 8 | T16 | Screens for kinds, categories, custom categories, payee purpose, old-payment review | screens, components | T15 |
| 9 | T17 | N10 screens and reminders | screens, components | T16 |
| 10 | R2 | Release APK with the same key. Ask the owner before installing over the app that now holds real data | - | T17 |
- T15 split: T15A matcher hook + old-payment review (ingest, rules, new data/review.js; no schema change); T15B N10 logic and data (db, analytics, daily services, backup, wipe, reminders). They run in parallel.

## Round 3
| ID | Task | Needs |
|---|---|---|
| T18 | N15 income categories (logic, data, pickers, Insights) | - |
| T19 | N14 one payment screen | T18 |
| R3 | Release APK 1.2.0 with the same key; back up first, ask before installing | T19 |

## Round 4
| ID | Task | Needs |
|---|---|---|
| T20 | N16 subscriptions and EMIs: detection and screens | - |
| R4 | Release 1.3.0; back up first, ask before installing | T20 |

## Round 6
| ID | Task | Needs |
|---|---|---|
| T21 | N18 pot animation | - |
| T23 | Fixes | - (parallel with T21) |
| T22 | N19 loans and N20 subscriptions | T23 |
| R6 | Checks, both packages, Android release; ask before install and push | all |
