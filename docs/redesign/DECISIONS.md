# Decisions (append only)

| ID | Date | By | Decision | Why |
|---|---|---|---|---|
| D1 | 2026-11-26 | Owner | Build the "money pot" mockups (new design page) | Reviewed and approved |
| D2 | 2026-11-26 | Lead | Three tabs plus add button; name stays Outspend | As in approved mockups |
| D3 | 2026-11-26 | Lead | No third-party token tools. Save tokens with: Sonnet/Haiku agents, small task packets, section-only reads, quiet tests, short replies | Search found claimed savings doubtful (secondhand report of a JetBrains benchmark on rtk); hooks also change Claude Code settings. Not essential |
| D4 | 2026-11-26 | Lead | Ground rules live in `docs/redesign/`, not in `.claude/`; design skills stay uninstalled | An earlier install into `.claude/` was denied by a permission check. Plain docs given to each agent work without it |
| D5 | 2026-11-26 | Lead | Work on local branch `redesign/pot-ui` (from `feat/implementation`); no commits or pushes without the owner asking | Safety |
| D6 | 2026-11-26 | Lead | Fonts are bundled in the app | Mockup loads web fonts; the app must stay offline |
| D-T2-1 | 2026-11-26 | T2 | Voice starts only on Android 13+ with an on-device recogniser and the model for the region speech language already installed; any doubt means refuse. No in-app model download. No fallback to another language | Below 13 the library uses the default recogniser (offline is only a hint). A download is network use and needs an owner decision |
| D-T2-2 | 2026-11-26 | T2, pending lead/owner | Voice is refused on iOS | Library enables on-device only if the chosen language supports it, else silently uses Apple servers; no per-language check exists. iOS is not in scope this round |

## F3 Internet permission (2026-11-26, T2) - pending owner

Findings (manifest not changed). Merge data comes from the existing release merger report in android/app/build/outputs/logs, dated 2026-10-23, so it may be stale.
- INTERNET is declared by: the app main manifest, expo-file-system, openiap-google (react-native-iap), transport-backend-cct (Google telemetry transport), play-services-cloud-messaging and firebase-installations (both via expo-notifications and its firebase-messaging dependency).
- ACCESS_NETWORK_STATE is declared by libraries (WorkManager, media3, firebase, datatransport). It cannot send data. Keep it: expo-background-task schedules with NetworkType.CONNECTED.
- App code: no fetch, XHR, WebSocket, http URL or file download/upload found in src, App.js, index.js. SHORTCUT_URL is null. No expo-updates in package.json.
- Billing: BillingService makes no HTTP calls of its own. Purchases go through the Play Store app, so they are expected to work without app INTERNET, but this is NOT verified; Billing 9 libraries declare it.
- Speech: on-device recognition runs in the system recogniser process; the app should not need INTERNET. Not verified.
- Notifications: the app uses local notifications; Firebase push parts are unused (inference from app code).
- Dev tooling: debug and debugOptimized builds need INTERNET for Metro. Their manifests currently rely on the main one.

Recommendation: remove it from release builds only, with a new android/app/src/release/AndroidManifest.xml containing a uses-permission INTERNET entry with tools:node="remove". This strips library declarations too, keeps Metro working in debug, and also stops the bundled Google telemetry transport from sending anything. If a prebuild is ever used, repeat it through a config plugin (app.json blockedPermissions would also hit debug).
Gate before shipping, on a signed release build from a Play test track: confirm the merged release manifest has no INTERNET; product list, purchase, restore and entitlement refresh (online and offline); notifications and reminders; background task; voice; backup share and file pick; no SecurityException in logcat. If billing fails, keep the permission and state it honestly in the privacy text.
| D-T2-3 | 2026-11-26 | Lead | Backup container version 2: separately encrypted records, 15 MB per-photo limit, skipped and missing photos counted | Memory stays about one photo; no new dependency. Older app builds report version 2 files as "not an Outspend backup" |
| D-T2-4 | 2026-11-26 | T2 | After a successful restore, delete only photos that old rows used and new rows do not. Unavailable photos with no local file get receipt_path null | Restore replaces everything; dead paths show broken images. Unrelated files are left alone |
| D-T2-5 | 2026-11-26 | T2 | Restore applies rows in one database.batch instead of reset plus inserts | Only a single batch is transactional in SQLite; survives an app kill, which an in-memory snapshot would not |

### T1 (2026-11-26, UI foundation)
- Transition: static `COLORS` now maps to the dark palette; every unmigrated screen is wrapped in `<LegacyTheme>` (dark base components), so old screens stay dark and readable in Light mode. Only the tab bar and splash follow the theme until screens migrate.
- Added dependencies `@expo-google-fonts/baloo-2` and `@expo-google-fonts/figtree` (via `npx expo install`): the only way to bundle the fonts; loaded locally with `expo-font`.
- Theme choice is applied natively with `Appearance.setColorScheme` so date picker, alerts and system bar icons match. No `expo-system-ui` (android/ is committed and already DayNight).
- `colors.chart` extended to 9 colors. All text pairs in the test pass 4.5:1 with the design values unchanged.
- Route name stays `Ledger` (label "Activity") so existing deep links work. Analytics and Settings are hidden tab routes (Android Back returns to Today).
- Removed the add buttons on Dashboard and Activity (same form and save as the new bar button). Mic button and voice "Type instead" form kept.
- Pot redraws its text in `onGold` where the liquid covers it, so a full pot stays readable.

Migrating a screen to the theme (T1 recipe):
1. Replace `COLORS`/`GLASS_STYLES` imports with `makeStyles`/`useTheme` from `theme/ThemeContext`.
2. `const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({...}))`; replace `screenStyles` with `useScreenStyles()`.
3. emerald=good (positive) or primary (actions), coral=alert, amber=gold (fill only, never text), textSecondary=mute.
4. No hex in screens; custom fonts come from `type`, without `fontWeight`.
5. In App.js drop that screen's `legacy()` wrapper; also wrap or migrate any still-legacy sheet it opens in `<LegacyTheme>`.
6. Adjust `AppStatusBar`: dark icons on light `bg`, light icons on hero. When nothing is legacy, delete `LegacyTheme`, `COLORS`, `screenStyles`.
| D-T4-1 | 2026-11-26 | T4 | N1 basis is the overall budget, else salary received in the period from the confirmed source only. No sum of category budgets, no unconfirmed salary guess | Neither is a cap the user agreed to |
| D-T4-2 | 2026-11-26 | T4 | Bills are matched by name, amount and date window (LOGIC.md); unpaid bills stay reserved 3 days after due; card-bill subscriptions are never reserved; transfer-paid bills are taken off once | Stops double subtraction without releasing money on a weak match |
| D-T4-3 | 2026-11-26 | T4 | Pot fill = left / (basis - goals - all period bills); careful when fill trails the days-left share by more than 0.10 | Paying a bill does not move the pot; number and level come from the same `left` |
| D-T4-4 | 2026-11-26 | T4 | Mid-period capture is flagged, not pro-rated. Savings card and period comparison are hidden when history is incomplete | Do not invent numbers |
| D-T4-5 | 2026-11-26 | T4 | Leak thresholds: 5 small buys; 4 visits and scaled(500) for repeats; a price rise needs equal earlier prices and a strict monthly or yearly rhythm | Avoid false alarms |
| D-L-1 | 2026-11-26 | Lead | N1: today's number drops by the full amount spent today; the daily allowance is set from money left at the start of the day | "Safe to spend today" must mean what it says; matches the quick-add mockup |
| D-L-2 | 2026-11-26 | Lead | N1: while salary is late, plan over at least the next 7 days and reserve bills due in that window | Avoids showing all remaining money as safe for one day |

| ID | Date | By | Decision | Why |
|---|---|---|---|---|
| D-T3-1 | 2026-11-26 | T3 | A "Cash" account is created on the first new ATM withdrawal if none exists; one created by an inbox import starts empty today | N6 needs a destination; old cash must not reappear as money |
| D-T3-2 | 2026-11-26 | T3 | A cash move is one row with to_account_id, not a pair of rows | Delete, restore, backup and re-import cannot leave half a transfer |
| D-T3-3 | 2026-11-26 | T3 | A second message is hidden only on a shared bank reference or a live/inbox copy of one text; anything else is flagged and stays counted | Hiding a real purchase is worse than asking |
| D-T3-4 | 2026-11-26 | T3, lead may change | A card with no stated due shows an estimate from captured history, marked estimated | Follows N9 without inventing an opening due |
| D-T3-5 | 2026-11-26 | T3 | Net worth counts cash as at least 0 and subtracts withdrawals that may come from a tracked but unmatched bank account | The same money must not count twice |
| D-T3-6 | 2026-11-26 | T3 | The bank balance is read from saved messages when needed, not stored | Works for old history; an older import cannot overwrite a newer figure |
| D7 | 2026-11-26 | Owner | When the build is complete: make a signed production APK and install it on the connected phone. The agents do not test it; the owner tests and reports issues | Owner request |
| D-L-3 | 2026-11-26 | Lead | "Build complete" = T5-T10 and T12. T11 (QA) is dropped; no testing on the phone. Automated code tests stay part of each task | Reading of D7; owner can ask for an earlier install |

### T5 (2026-11-26, Today + Sort)
- D-T5-1: `Dashboard.js` is replaced by `screens/Today.js` and `screens/Sort.js`. Sort is a React Native Modal opened from Today (Back closes it), not a route. Swipes use PanResponder and Animated (no new dependency).
- D-T5-2: Home balance is left to Money and the 7-day chart to Insights (parity table). "Recent activity" became "Today's spends" (today's spends and refunds; foreign payments listed but not totalled; income and transfers are in Activity).
- D-T5-3: A category tap in Sort only selects; saving still needs a name (existing rule). A name card swiped right without a name springs back with a hint. Duplicate cards ignore right swipes so nothing is hidden by a gesture; hiding a row with a note, tags or receipt asks first.
- D-T5-4: Sort's Undo history and skips last for one visit. "Rule saved" is an inline line instead of an alert, so it does not interrupt the deck.
- D-T5-5: "How this is worked out" sheet on Today shows the N1 inputs.

### T7 (2026-11-26, Money)
- Undo (8 s snackbar): balance adjust, cash count, use bank figure, choose pocket, ATM withdrawal record, source assignment, ATM history apply (also a permanent Undo list), card due set/estimate, card payment, goal money. Settle and deletes have confirmation only (data API has no undo).
- Budget and goal deletes now ask for confirmation (before: none).
- Manual cash payments are left to quick add (T8: use recordCashPayment); not duplicated on Money.
- Money-only view logic is in services/MoneyView.js. Other-currency payments are left out of payday, typical surplus and subscription suggestions; owed amounts are listed per currency.

| ID | Date | By | Decision | Why |
|---|---|---|---|---|
| D-T6-1 | 2026-11-26 | T6 | The hidden 'Analytics' route stays and only forwards to Activity with { view: 'insights', token } | Today's "All charts and reports" link still uses it |
| D-T6-2 | 2026-11-26 | T6 | Each category has a fixed slot in theme colors.chart (services/ActivityView.js); the stored category colors are unchanged | Nine distinct colors in both themes, always next to names |
| D-T6-3 | 2026-11-26 | T6 | Hidden repeat messages (MERGED) open from a row at the bottom of the filter sheet, shown only when some exist | Keeps the list quiet |
| D-T6-4 | 2026-11-26 | T6 | "All charts" has a "Last 7 days" card (the old Home chart), and the button shows even for an empty period | Parity; trend stays reachable |
| D-T6-5 | 2026-11-26 | T6 | Insights uses all saved payments (before: last 15 months); Back goes as far as the oldest payment | Leaks, story and comparisons need full history |
| D-T9-1 | 2026-11-26 | T9 | Settings sub-pages are state inside the Settings tab (no new routes). Android Back goes up one level; leaving the tab returns to the main list. Merchant rules, skipped messages and how-to-capture stay full-screen modals with the shared PageModal header | No navigation change needed; links to Settings keep working |
| D-T9-2 | 2026-11-26 | T9 | Appearance has the theme switch only. No motion or haptics toggle | No such setting exists; motion already follows the phone's reduce-motion setting |
| D-T9-3 | 2026-11-26 | T9 | "Delete all data" erases the database first, then files; a file failure shows a warning and the reset continues | Never lose photos while records survive; never stop half reset |
| D-T9-4 | 2026-11-26 | T9 | Status bar follows the theme by default; HeroHeader asks for light icons while its screen is focused | Hero is indigo in both themes; avoids editing Today (T8 running) |

### T8 (2026-11-26, Quick add and detail)
- TransactionForm is a full-screen modal. New props, both off by default: `cashChoices` (cash and cash withdrawal; only for callers that save with data/entries.saveNewEntry, so SkippedMessages cannot drop the cash flag) and `voice` (mic). onSave now gets (values, meta).
- With cashChoices the pocket account is not listed under accounts; "Paid in cash" / "Received in cash" stands for it. "Cash withdrawal" is a mode of the same screen.
- The keypad shows for a blank entry; with prefilled details the fields are open and tapping the amount shows the keypad. Quick categories ignore the typed amount so they do not move while typing.
- Detail stays a bottom sheet. Split is hidden for a cash withdrawal (setSplits already refuses it).
| D8 | 2026-11-26 | Owner | Finish the build, then build and install the APK without waiting for approval. Lead reads this as approving the four-file edits described just before | Owner message |

### T12 (2026-11-26, money and privacy fixes)
- I-T3-2: a bare "card payment" no longer marks a transfer (except "towards ... card payment"); purchase wording (spent, debit card, using/on a card, "card payment ... at") and bill-footer sentences are ignored. isCardPaymentText (card dues) is unchanged. In doubt the row stays visible as spending.
- I-T3-3: a "failed" message becomes a REFUND only with a completed return ("has been reversed/refunded", "reversed to your a/c"), no promise/condition/question about the return, and at most one distinct amount. "returned" is not accepted. It counts even if the original debit was never captured.
- I-T4-1: no schema change. A date shortened by a short month keeps the intended day in its seconds (59) and milliseconds (900 + day), honoured only on a month's last day. The subscription form keeps the stored value when the date is unchanged. Already drifted dates are not repaired.
- I-T8-1: form prefill uses EntryInput.fieldAmount (amountToInput with at least 2 decimals; keeps 0 and negatives).
- I-T9-1: after settings reset, Delete all data clears the skipped log and sets the widget back to "Open Outspend" with an empty second line.
| D-L-4 | 2026-11-26 | Lead | New release key in the owner's home folder under keys/outspend/ (RSA 4096) with signing.properties beside it; build.gradle reads them and falls back to the debug key only if they are absent | D7; keys must not be in the repo or OneDrive |
- T10: added expo-haptics ~57.0.3 (needed for haptics). Autolinks; VIBRATE was already in the app manifest, so no native edit. One light impact for every event, including goal reached (it is always an "add money" or goal save, so it gets one tap, not two). Setting `haptics`, default on. Motion uses React Native Animated only: pot fill and goal ring ease in; the Snackbar fades and rises; all off with reduce motion.
