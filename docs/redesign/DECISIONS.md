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
| D9 | 2026-11-26 | Owner | "Go ahead" on: money kinds, new categories, India merchant list, money passing through (netted interest, hand-entered returns), EMIs count as spending shown separately, Food with sub-types, investments as money put in only, per-payee usual purpose, custom categories. No OTP payee suggestions | Owner testing and requests |
- T14: no UPI ids are bundled (none could be confirmed); a UPI id is read by brand name only (whole name, or first part plus business words), never on Google Pay "ok..." handles. Amazon, Flipkart and lenders are 'suggest' (a lender with EMI wording is 'sure'); Paytm, PhonePe, other gateways and Amazon Pay give null. Only debits are classified. A person is not detected as such: any unrecognised payee blocks reading the message body. Names that use only an `exact` brand plus filler (a person known just as "Ola" or "Jio") would still match.

- D-T13-1 (2026-11-26): built-in categories store their name, old eight unchanged, new six: Travel, Family & Education, Fees & Taxes, Personal Care, Gifts & Donations, Pets. Food sub-type in its own column. Why: exact matching keeps working with no rewrite and old screens show readable text.
- D-T13-2: on the salary basis, invested money is taken off safe to spend (as before it was marked); on a budget basis it is not. Why: never offer money that has left. LEAD: please confirm.
- D-T13-3: money back from an investment lowers "invested" only when it is a refund linked to that payment.
- D-T13-4: a payee's usual kind applies to new payments; earlier ones only on request. CASH cannot be a payee's usual kind. A bill payment text can never be LOAN, even by user choice.
- D-T13-5: deleting a custom category removes its budget instead of moving the limit. A bank message merged into a hand entry no longer replaces its category.
| D-L-5 | 2026-11-26 | Lead | Confirm D-T13-2: on a salary basis invested money reduces safe to spend; on a budget basis it does not, except a payment matched to a bill | Salary basis is cash available; a budget is about spending |

## T15A (2026-11-26)
- Bare "jio", "oyo", "gaana" are only suggestions. "Uber" alone stays sure (in India it is almost always the company); KFC too. Easy to add to AMBIGUOUS_ALONE.
- Who chose a stored category is not recorded, so only empty ones, or those on never-edited captured rows, can be proposed or replaced.
- List-applied kinds use kind_source 'LIST'; kinds accepted in the review use 'USER'.
- Review undo journal lives in WatermelonDB localStorage, not AsyncStorage: no schema change, and Delete all data erases it without touching DataWipe.
- 2026-11-26 D-T15B-1: held amounts are stored on the payment (transactions.pass_amount) and netted interest / write-off are app-made rows, so every existing total honours N10 without screens passing records in.
- 2026-11-26 D-T15B-2: foreign-currency payments and cash withdrawal rows cannot be linked. A leg that no longer fits its payment is released whole, not shrunk.
- 2026-11-26 D-T15B-3: a card lender's dues are assumed to hold the debt (in_card_dues null) up to the card's outstanding; the user can say no. Held money is taken off even for a hand-entered borrow with no account (may understate, never overstate).
- 2026-11-26 D-T15B-4: partly held payments are left out of recurring and unusual-spend patterns altogether; their rest still counts in all totals.
- 2026-11-26 D-T15B-5: write-off is dated when the user does it; one at a time per record.
- 2026-11-26 D-T16-1: the usual-payee switch in "What was this?" also saves the payment's category on the rule. Earlier payments change only with a second switch, off by default.
- 2026-11-26 D-T16-2: "Tidy old payments" and "Categories" are rows on the main Settings list. Review groups are by payee and proposed change; nothing is preselected.
- 2026-11-26 D-T16-3: a renamed category shows its new name on other tabs when they next redraw; the app tree is not remounted.

- 2026-11-26, T17: a return or repayment with nothing outstanding is prefilled as main amount, not interest, so a new record cannot close by itself with the whole payment counted as income. A card lender needs a yes/no answer on "already in card dues" (no default). DateField gained an optional placeholder (Android) so an unset date does not look like today.
| D10 | 2026-11-26 | Owner | "Build it in the best possible way": one payment screen and income categories | Owner testing |
| D-L-6 | 2026-11-26 | Lead | No separate business view this round (owner did not say business and personal money are mixed) | Much bigger feature; can be designed later |

## T18 (2026-11-26)
- Income values are prefixed `income:` instead of adding a column to categories.
- Schema v8 adds transactions.gain_amount: one bank credit must stay one row (balances, message ids), so the profit split needs its own column.
- Salary cycles: only an explicit non-Salary income category excludes a credit; no amount or date guessing. Safe-to-spend still counts all money from the salary sender.
- Old wrong-side categories on income rows are kept and shown in lists; only charts, pickers and rules separate the sides.
- Merchant rules without a usual kind get a Spending / Income switch.
| D-L-7 | 2026-11-26 | Lead | Pay cycle: option A. An uncategorised credit from the salary sender 15+ days after salary still starts a cycle until the user gives it another category | Existing behaviour; no guessing by amount or date; user can change it |
| D-T19-1 | 2026-11-26 | T19 | A new amount on a split payment keeps others' parts and changes your share; smaller than their parts, or turning it into money received, is refused with an explanation | Never leaves parts larger than the payment, and never drops a debt silently |
| D-T19-2 | 2026-11-26 | T19 | No Undo where it would be partial: payee rule saved, Not my money link, first cash withdrawal that creates the Cash pocket | No false Undo |
| D-T19-3 | 2026-11-26 | T19 | "Use for all" updates an existing rule for the payee (the old category switch always made a new one) and changes earlier payments only with a second switch | N14, no duplicate rules |
| D11 | 2026-11-27 | Owner | Make automatic subscription and EMI detection clearly visible; add it where missing | Owner testing. Full loan tracker not requested |
- T20: the EMI/subscription group is kept in the `planGroups` setting, not a new column (no schema change; backed up; old backups restore unchanged).
| D12 | 2026-11-27 | Owner | Bring iOS in line with the current Android build; Codemagic is connected and has a build running. The owner will change the GitHub repository later | Lead committed locally (2636a98), created redesign/ios and merged origin/main into it. No push without the owner's go-ahead; a push to main triggers TestFlight |
| D-I-1 | 2026-11-27 | I2 | Queued messages with no bank reference count per delivery; weak repeats are flagged, not hidden (same text twice within 10 min, or already pasted within 2 h) | N7: a real repeat purchase must not be dropped. A doubly-fired automation is counted until the user answers in Sort |
| D-I-2 | 2026-11-27 | I2 | Delete all data clears queued messages. Messages queued after that, before setup is finished again, are kept and added after setup | Never lose a message that arrived after the wipe |
| D-I-3 | 2026-11-27 | I3 | HowToCapture follows main (automation first, paste second; share-sheet steps removed) with honest wording: automation messages are saved without asking and appear when the app is next opened. Onboarding's last iPhone step has a Paste button that finishes setup first | N17; main's text said everything is confirmed, which is not true for the automation |
| D-I-4 | 2026-11-27 | I3 | Ran npm install --legacy-peer-deps for main's expo-clipboard and expo-file-system; package.json and lock unchanged | They were missing from node_modules |
| D13 | 2026-11-27 | Owner | Use the owner's "Add to Outspend" iCloud shortcut as the iPhone entry flow; screenshots of the remaining steps to follow. Background automatic adding reported as not working on iPhone | Lead inspected the shared shortcut: Base64-encode input, open outspend://capture?text=; no web or send actions; it does not use auto=1. Automation instructions removed from the help screen; the native action and queue code are kept |
| D14 | 2026-11-27 | Owner | Keep wording short; add simple shortcut and automation steps; push so Codemagic can build | Lead also applied the five earlier suggestions in short form. Push is to redesign/ios only. Automation steps are not verified on an iPhone |
| D15 | 2026-11-28 | Owner | Add the setup video to the iPhone entry flow with little text | Added expo-video (excluded from Android autolinking). The bundled copy blurs the owner's own shortcuts and installed apps (lead, before it ships to others). The recording selects Message, not Content; written steps follow the recording |
| D16 | 2026-11-28 | Owner | "Complete all the changes for both OS". Lead reads: pot animation with the recommendations, loans, subscription improvements, remove automatic capture links, listed known bugs. Not included: internet permission, paywall/store work, and unproposed later ideas (Can I afford this, detailed privacy page, widget quick add). No push or phone install until the owner is told | Pending items previously proposed |

T23 (2026-11-28): links waiting for unlock are kept in memory only (max 5, repeats once), so no bank text is newly stored on disk. "Thank you for your payment" needs the card named as where the money went. I-T2-2 left unpatched (options in ISSUES.md).
| D-L-8 | 2026-11-28 | Lead | I-T2-2: keep expo-background-task as it is (it requires a network on Android and iOS); no patching | Live SMS and launch/resume sync do not depend on the daily job; patching a prebuilt library is risky |

## T21: N18 pot animation (2026-11-28)
- React Native Animated (native driver) for coins, not Reanimated: the app's own code does not use Reanimated directly, and transforms and opacity already run on the UI thread. No new dependency.
- Payments that arrive while the pot is in view also play (captures often land a moment after the app opens).
- "Recent enough to play": dated up to 3 days before the last look, within the current period. 10 or more older new rows at once is treated as a history import and stays silent.
- A salary gets the biggest coins and "Salary arrived" even with a budget; the level then stays, since the budget is what can be spent.
- The wave moves only while the level moves (no idle animation, saves battery).

## T22 (2026-11-28)
Small reversible choices for loans and subscription states (details in LOGIC.md "T22"): "Loan received" is not offered for card credits, cash reversals or passing-through rows; card bill payments cannot be linked to a loan; blank principal is never guessed; "Still using it?" needs 180 days of charges and repeats at most every 180 days; no loan reminder while its tracked EMI reminds.
| D-L-9 | 2026-11-28 | Lead | "Loan received" does not trigger coins-in (it is borrowed money, treated like passing-through and transfers) | Avoid celebrating debt; matches current behaviour |

## Pot restyle (2026-11-29)
| ID | Date | By | Decision | Why |
|---|---|---|---|---|
| D-P-1 | 2026-11-29 | Owner | Amount stays inside the pot, without a box (option A) | The dark box looked wrong |
| D-P-2 | 2026-11-29 | Owner | A heap of coins instead of liquid | Looks like money in a pot |
| D-P-3 | 2026-11-29 | Lead | Drawn with react-native-svg and Animated only, no new library | Keeps the app small and offline |

## Account matching (2026-11-30)
| ID | Date | By | Decision | Why |
|---|---|---|---|---|
| D-A-1 | 2026-11-30 | Lead | Leave a payment unlinked when more than one account could be meant | A wrong account is worse than none |
| D-A-2 | 2026-11-30 | Lead | The balance is optional at setup; "not set" is left out of totals | A blank must not read as zero |
| D-A-3 | 2026-11-30 | Lead | A hand-picked account is never changed by the app | The user's choice wins |
| D-A-4 | 2026-11-30 | Lead | The setup request is a card on Today that can be put away, not a blocking screen | The app stays usable without accounts |

## Voyage (N23)

- **D-V-1** Net worth reuses `netWorth()` (accounts, card dues, money held for lenders) and adds only manual assets, minus loans still owed. No second bank-balance concept.
- **D-V-2** The household budget is the existing overall budget. The set-up wizard's category total is saved as the overall budget plus category budgets, so there is one budget.
- **D-V-3** Savings balances and cash DO count as assets. They are taken from the account balances in Banks and cards (the cash pocket included), never typed a second time, so nothing is counted twice. The "What you own" step lists them first as rows ("Savings and bank accounts", "Cash"); tapping one edits that account's balance, and "Add your savings amount" creates a savings account when there is none. An account with no balance set counts as nothing until one is typed. Only the manual assets (deposits, funds, shares, gold, provident fund, home or land, vehicle, other) live in the `assets` table.
- **D-V-4** Sea state will come from the same calculation as the pot (`safeToSpend`), so the two never disagree.
- **D-V-5** Everything stays on the phone. No sync, no remote rules, no share of amounts.
- **D-V-6** Gentle mode is on by default and caps the sea at choppy; no whirlpool, no sinking.
- **D-V-7** Tier numbering: Log raft 0, Coracle 1, Paddle boat 2, Sail dinghy 3, Motor boat 4, Fishing trawler 5, Dhow 6, Cabin cruiser 7, Yacht 8, Superyacht 9, Cruise liner 10.
- **D-V-8** The scene runs the approved web scene inside a sandboxed `react-native-webview` instead of being redrawn in react-native-svg. Reason: the output must be exactly what was approved, and per-frame SVG animation in React Native would be slower and would drift. Cost: one more native dependency (the Expo-recommended one). The scene has no network access and can only report two taps/ready events. Proved pixel-identical (36 of 36 cases, one letter aside).
- **D-V-9** `breezy` is the midpoint of calm and choppy; night follows the phone's clock for calm, breezy and choppy seas.
- **D-V-10** Rescue: the raise is never smaller than the shortfall; only "keep going" hides the sheet for the period. Amounts shown are what can be spent each day for the days left, not the planned day.
- **D-V-11** Dry dock is a ceremony of its own (a refit), so a lower boat is never framed as a loss.
- **D-V-12** Today fully replaces the pot hero with the scene; the pot components are kept in the code but unused. The sheet does not move the scene when it opens (a possible later refinement).
- **D-V-13** The share card is left out: it needs an image-capture library for a feature that is optional. Nothing about amounts would be shared in any case.
