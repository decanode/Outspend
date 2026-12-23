# Bugs and critical issues (append only; to close one, append "I-n fixed by <task>")

Severity: Critical (privacy, data loss, wrong money) / Major / Minor.
New entries use `I-<task>-<n>` so parallel agents never collide.

| ID | Severity | Issue | Found by | Planned fix |
|---|---|---|---|---|
| I-1 | Critical | Voice input does not require on-device recognition, so audio may leave the phone (`VoiceService.js`) | Lead | T2 (F1) |
| I-2 | Critical | Backup stores receipt file paths but not the photos | Lead | T2 (F2) |
| I-3 | Critical | ATM withdrawals count as spending; logging the cash purchase counts it again | Lead | T3 (N6) |
| I-4 | Critical | Two different SMS for one payment can both be saved (only exact message and manual/voice matches are merged) | Lead | T3 (N7) |
| I-5 | Major | Bank balance in SMS is discarded; app balances can drift | Lead | T3 (N8) |
| I-6 | Major | Net worth subtracts only the current cycle's card spend | Lead | T3 (N9) |
| I-7 | Major | Main release manifest requests INTERNET; no web requests were found in app screens or logic | Lead | T2 report, owner decides |
| I-8 | Major | Local release build is signed with the debug key (`android/app/build.gradle`) | Lead | Before launch, owner |
| I-9 | Major | No `accessibilityLabel` found anywhere in `src/` | Lead | T10 |
| I-10 | Minor | Tests finish with a "worker failed to exit gracefully" warning | Lead | T11 |
| I-T2-1 | Minor | Voice is now unavailable below Android 13, on iOS, and until the on-device speech model for the region language is installed; there is no in-app way to install it | T2 | Lead/owner (D-T2-1, D-T2-2) |
| I-T2-2 | Minor | expo-background-task requires NetworkType.CONNECTED, so the background job does not run while the phone is offline, although the app needs no network | T2 | Lead |
| I-T2-3 | Major | restoreBackupObject resets the database before inserting rows; a failure during insert would leave data lost or partial (only row ids are validated first) | T2 | T2 (F2) |
| I-T2-4 | Minor | "Delete everything" (wipeAllData) clears the database but leaves receipt photo files on the phone | T2 | Lead |
| I-T2-5 | Minor | I-T2-3 and I-2 fixed by T2; backup speed with many photos on a phone is not measured and there is no progress indicator | T2 | Device test |
| I-L-1 | Minor | Old (v1) backup restore does not cap the iteration count read from the file, so a crafted file could hang the app | Lead review of T2 | T9 |
| I-L-2 | Major | "Delete all data" leaves receipt photos on the phone (same as I-T2-4) | T2 | Assigned to T9 |

- (T1, 2026-11-26, minor) Copy still names old tabs: "Accounts tab" (Dashboard, Plan), "Home tab" (MerchantRules, Settings), "Plan tab" (WidgetSync.js). Activity screen header still says "Ledger". Fix when those screens are rewritten (T5-T9; WidgetSync needs an owner).
- (T1, 2026-11-26, minor) There is no UI yet to change the theme: T9 should add a Settings row calling `useTheme().setPreference('system'|'light'|'dark')`.
- (T1, 2026-11-26, minor) Native splash follows the phone's theme, not the in-app choice, on a cold start until JS applies it.
| I-T4-1 | Minor | SubscriptionDetector.addCycle uses setMonth, so a bill on the 31st moves to early next month (31 Jan becomes 3 Mar) and drifts | T4 | Lead |
| I-T4-2 | Major | When the salary is late, resolveMonthPeriod ends the pay cycle tomorrow, so safe-to-spend today equals all the money left and later bills are not reserved; screens must show flags.salaryLate | T4 | Lead decides; T5 shows the note |
I-T4-2 fixed by T4 (7-day rolling horizon in safeToSpend; resolveMonthPeriod itself is unchanged, so other screens still see the cycle ending tomorrow).
I-T4-1 assessment (T4): affects only monthly bills dated 29-31 (and yearly 29 Feb). addCycle feeds rollForward (daily job, stored next date), detectSubscriptions and upcomingBills, so after one roll 31 Jan stays on 3 Mar: reminders and Coming up are late, February is skipped, and safe-to-spend may not reserve that February charge. Payment matching still works near the true date (10 days early window). T4 cannot repair an already drifted stored date. Suggested fix: clamp to month end and keep the original billing day; keeping it needs a data change. Not changed.
| I-T3-1 | Major | Current Dashboard and Accounts load only rows with account_id/card_id, so a cash pocket filled from an unknown bank shows too little until they use observeBalanceMovements(); Accounts net worth still uses cycle card spend until it uses netWorth() | T3 | T5, T7 |
| I-T3-2 | Major | TransferDetector's older pattern "card ... payment/bill/dues" also matches wording such as "Debit Card payment of ..." or a bill footer, hiding a real purchase from spend (not changed by T3) | T3 | Lead |
| I-T3-3 | Minor | A reversal message containing "failed" (failed ATM or UPI payment, money returned) is rejected by the parser, so the money is not credited back; it appears under skipped messages | T3 | Lead |
| I-T3-4 | Minor | Live and inbox timestamps differ for one SMS, which could save it twice (before T3); now hidden when within 2 minutes (flagged up to 10). A later inbox date (phone offline) can still save it twice; not device-verified | T3 | Device test |
I-3 fixed by T3
I-4 fixed by T3
I-5 fixed by T3 (logic; screen pending T7)
I-6 fixed by T3 (logic; Accounts screen pending T7)
| I-T5-1 | Minor | TransactionForm, TransactionDetail and the delete flow opened from Today stay in the legacy dark style (wrapped in LegacyTheme) until T8; status bar icon style inside the Sort modal needs a device check | T5 | T8 / device test |
| I-T7-1 | Minor | settlePerson has no undo in data/splits.js, so Settle offers confirmation only | T7 | Lead |
| I-T7-2 | Minor | owedByPerson, detectSalary, averageSurplus and detectSubscriptions do not filter other currencies themselves; any caller other than Money must filter | T7 | Lead |
I-T3-1 (Accounts part) fixed by T7; I-5 and I-6 screens done by T7 (not device-verified)
| I-T6-1 | Minor | The shared Sheet (ui.js) always slides, even with reduce motion on (the filter sheet uses it). TransactionDetail and CategoryPicker stay dark in Light mode (LegacyTheme) | T6 | T8, T10 |
| I-T6-2 | Minor | Today's "All charts and reports" row lands on Insights, one tap short of All charts. The Activity header "Ledger" copy note from T1 is fixed | T6 | Lead |
| I-T9-1 | Major | "Delete all data" does not clear the skipped-message log (AsyncStorage outspend:skipped:v1), which holds SMS text. SkippedLog.clearSkipped exists but is not called. Outside I-L-2 (files only); not changed. Home-screen widget contents after a wipe were not checked | T9 | Lead |
I-L-1 and I-L-2 (also I-T2-4) fixed by T9 (not device-verified); the Sheet half of I-T6-1 fixed by T9
| I-T8-1 | Major | AccountForms.js and PlanForms.js fill amount fields with String(number); where the decimal mark is a comma, saving 12.5 unchanged reads as 125. Use amountToInput (services/EntryInput.js) | T8 | Lead / T9 |
| I-T8-2 | Minor | SkippedMessages does not pass the entry's currency to the form or the save, so a foreign message added by hand counts as home currency | T8 | Lead / T9 |
| I-T8-3 | Minor | Editing a split payment's amount does not re-check its splits or my_share (older behaviour) | T8 | Lead |
| I-T12-1 | Major | "Delete all data" does not cancel already scheduled subscription reminders (NotificationService only cancels one at a time), so a reminder naming a deleted subscription may still appear. Seen by code search; not changed (outside T12) | T12 | Lead |
| I-T12-2 | Minor | TransferDetector "thank you for (your) payment" can also match a shop's receipt and hide that purchase. Not changed (not part of I-T3-2) | T12 | Lead |
I-8 fixed by R1 setup (release key outside the project; signature to be verified on the built APK)
I-T12-1 fixed by T10 (cancelAllReminders after the wipe; not device-verified)
I-9 resolved: T10 static scan of Pressable/Touchable/Switch/TextInput found only Story.js's card, deliberately accessible={false} beside a Next button. TalkBack not tested.
| I-O-1 | Major | Pass-through money (borrow from lender, give to a person, get it back, repay lender) can show as spending and income. No way to group and track it until closed | Owner testing | Under discussion; no code change yet |
| I-L-3 | Major | data/review.js, payee-rule apply/preview and kind or rename helpers have no isPassRow guard for app-made N10 rows | Lead review of T15 | T16, first item |
| I-L-3 resolved (T16) | Major | Guards added with tests (LOGIC.md "T16") | T16 | Fixed |
| I-O-2 | Major | Payment detail is confusing: three views (overview with Edit/Category, More with transfer and Not my money, Edit with only some fields) | Owner testing | One-screen redesign proposed; mockup first |

- (T18, open, lead/owner) An uncategorised bonus from the salary sender, 15+ days after salary, still starts a new pay cycle until the user gives it another income category.

T19 (2026-11-26): I-T8-3 fixed for amount edits on the payment screen. I-O-2 addressed by the one payment screen. Neither is device-verified.
| I-O-3 | Major | Subscription detection is buried at the bottom of Money (Coming up) and hidden when empty; EMIs have no separate detection | Owner testing | T20 (N16) |
| I-O-4 | Major | On Android the keyboard covers bottom panels with text fields (for example Name on the payment screen) | Owner testing | Fixed in the shared Sheet (ui.js): keyboard avoidance now also on Android. Not device-verified; ships in 1.3.0 |

I1-I3 (2026-11-27, iPhone merge). Nothing here is device-verified.
| I-I-1 | Critical | main's queue drain could lose captured messages (overwrite of a kept file, delete when not set up, parallel drains) | Code reading | Fixed, tested with a mocked file system |
| I-I-2 | Major | The same wording from the background queue within about 30 days was dropped silently | Code reading | Fixed (LOGIC.md), tested |
| I-I-3 | Major | Delete all data left queued bank messages, which would be added again | Code reading | Fixed |
| I-I-4 | Major, open | outspend://capture?auto=1 (from main) adds a transaction with no confirmation; any web page or app can open that link on iPhone. The Shortcuts action does not use it. The committed Android manifest has no outspend scheme | Code reading | Left as in main. Needs a lead/owner decision; recommend removing auto |
| I-I-5 | Major, open | Signing: app.json now has an App Group entitlement. group.com.decanode.outspend must exist and be enabled on the App ID, with a profile that includes it, or the Codemagic signing/IPA step is likely to fail | Reading app.json and codemagic.yaml | Check in the Apple developer portal. codemagic.yaml unchanged; npm ci dry run passes |
| I-I-6 | Minor, open | Swift action: shows "Bank transaction captured silently" even if the write failed or the text is not a payment; write errors are ignored; icon is a rupee sign. A write through a handle opened just before the app's rename could still be lost in a very small window (the app re-reads before deleting) | Reading the Swift file | Native part not redesigned |
| I-I-7 | Minor, open | iPhone backups (iCloud or computer) can include the app's data; nothing excludes it | Reading code | Privacy page says so on iPhone |
| I-I-8 | Info | Android: expo-clipboard is a new native module (adds a non-exported file provider, no permissions). expo-file-system was already a dependency of expo, now also direct; its manifest lists INTERNET (already declared) and storage up to Android 12L. android/ is unchanged; no Gradle build run, so the merged manifest was not checked | Package manifests | Check the merged manifest at the next Android build |
| I-I-9 | Minor, open | On iPhone, opening one sheet straight from another, and tapping outside a tall sheet with the keyboard up, need a device check | Not verifiable on Windows | Open |
| I-L-4 | Critical | iOS capture links with auto=1 (or silent=1) add a payment without confirmation, so another app or web page could forge one (comes from main; conflicts with N17 confirm-first) | Merge agent, lead checked code | Waiting for owner: remove (recommended) or keep. Decide before the iOS build is shared |
| I-O-5 | Major | iPhone: background automatic adding (App Intent automation) does not work | Owner | Cause not investigated. Help screen no longer recommends it |
I-L-4 note: the owner's shortcut does not use auto=1, so removing it would not affect that shortcut. Still waiting for the owner's decision
| I-O-6 | Major | iPhone: the Shortcuts action reported success but nothing appeared. It reported success even when the write failed, and a queued message that could not be read and had no amount was removed with no trace | Owner testing | Honest notification, plus Settings > Capture > Check automatic capture. Root cause on the owner's phone not yet known |
| I-O-7 | Major | iPhone: "Create automation" on the last setup screen did not show the instructions (seen in the owner's recording) | Lead, from recording | Setup no longer uses a pop-up. Cause not confirmed; the Settings help pop-up still needs an iPhone check |

T23 status (2026-11-28): I-L-4 fixed (auto/silent removed; links wait for unlock). I-T12-2, I-T6-2, I-T7-1 fixed. None is device-verified.
T23, I-T2-2 still open, not patched. expo-background-task 57.0.21 hardcodes the network requirement (Android BackgroundTaskScheduler.kt: NetworkType.CONNECTED on Android 8+; iOS BackgroundTaskScheduler.swift: requiresNetworkConnectivity = true) and BackgroundTaskOptions has only minimumInterval. Options: (a) keep as is, recommended: live SMS capture and the sync at launch/resume do not depend on it; only the daily catch-up and reminder refresh wait for a connection; (b) patch-package both native files: new dependency, must be redone on each upgrade, the package ships a local-maven-repo so an Android source patch may be ignored unless built from source (not verified), and needs builds on both OS; already queued work may keep the old rule until it runs once; (c) our own WorkManager worker and iOS BGTask: most native code to maintain; (d) ask Expo for an option upstream.
| T23-1 | Minor | Existing isCardPaymentText can read an advert such as "payment of Rs.900 to DEMO FUELS. Pay for your fuel with your credit card" as a card-bill payment, hiding the purchase. Not changed (used by six services) | T23 | Lead |
| T23-2 | Minor | An "Add this transaction?" dialog already open when the app goes to the background may stay above the lock screen on return (existed before; not tested on a device) | T23 | Lead |
| I-L-5 | Minor | The same borrowing recorded both as money passing through (N10) and as a loan (N19) is not detected, so it could show as owed twice | T22 / lead | Not fixed |
| I-O-8 | Major | iPhone: pot not visible. Most likely cause: it was drawn only with an overall budget or a salary in the period (a new install has neither) | Owner testing | Empty pot now shown in that state on both OS. Owner to confirm whether a budget existed; not device-verified |

## Seen on the Android 17 virtual phone while taking store screenshots (2026-11-29, release 1.5.1, 1080 x 1920)
- Cosmetic: the highlight behind the active tab in the bottom bar is drawn with square corners, although the style asks for rounded ones. Not checked on the physical phone.
- To check: on the Sort screen at 420 dpi, "Skip" and "Name it and remember" sat at the bottom edge, partly out of view. They were fully visible at 370 dpi. Whether the screen scrolls to them was not checked.

## Card bill payment shown as money received (reported by the owner, 2026-11-30)
- Seen: the card issuer's "payment is credited to your credit card" message was shown with a green "+", "Received" and "Received in". It was also listed under the Activity "Income" filter, and the app asked who it was from. It was already left out of income totals for that wording.
- Also found: two other wordings ("We have credited your <bank> Credit Card ... towards payment", "<amount> credited to your <bank> Credit Card ... towards payment") were counted as income.
- Cause: the wording check expected "received"; screens treated every non-debit as money in; the Type filter matched the raw message direction.
- Fixed in code 2026-11-30 (not yet in a released build).

## Money tab did not finish loading (found 2026-11-30 on the virtual phone; in releases since 1.3.0)
- Seen: the log showed "Money load failed: Cannot read property 'schema' of undefined" whenever at least one payment existed.
- Effect: on the Money tab, bank balance checks, subscription and EMI suggestions, passing-through records, loan details, old ATM review and the chosen cash pocket were not loaded.
- Cause: `Money.js` converted the result of `fetchLiveTransactions()` to plain objects a second time. Screen code has no tests.
- Fixed 2026-11-30 (version 1.5.2).

## Card bill payment still shown as income in 1.5.2 (reported by the owner, 2026-12-01)
- Probe with made-up wordings showed 1.5.2 still counted four card-company notices as income (also when linked to a saved card) and two as spending.
- Cause: the check listed a few phrases, and only a saved-card credit was left out of totals, not out of the screen wording.
- Fixed in 1.5.3: see LOGIC. The owner's exact message has not been seen; confirmation pending.

## Critical: 1.6.0 Play bundle crashed on start (fixed in 1.6.1)

- **What happened:** in the security cleanup `expo-linear-gradient` was removed because no file of ours imports it. `react-native-gifted-charts` requires it when the app starts ("Gradient package was not found"), so the 1.6.0 bundle (build 10, built after the removal) closed at once. The 1.6.0 APK installed earlier was built before the removal and was fine.
- **Found by:** running the new build on the emulator during Voyage Phase 3.
- **Fix:** the package is back; version 1.6.1 (build 11); the broken bundle is kept as `DO-NOT-UPLOAD-outspend-1.6.0-10-crashes-on-start.aab`. `__tests__/dependencies.test.js` guards the pair.
- **A second trap:** Gradle does not rebuild the JavaScript bundle when only `node_modules` changes, so restoring the package still produced a broken APK. After changing dependencies, delete `android/app/build/generated/assets/react` before building.
- **Rule going forward:** a package our code does not import may still be needed by another package. Check peer dependencies before removing one, and open the built app before calling it good.

### Backup and restore were slow (fixed for Android)
Cause: the backup key (PBKDF2, 100,000 rounds) and the AES-GCM encryption of the data and every receipt photo ran in JavaScript. The app's JS engine (Hermes) has no JIT, so that took many seconds and froze the screen. Fix: `BackupCryptoModule.kt` does the same two steps with Android's own crypto on a background thread; `services/BackupCrypto.js` uses it through `setCryptoBackend`. Same algorithms and file format, so old and new backups open on either path. Before first use the native result is checked against a known test vector and a round trip; if it differs, or fails, the JS code is used. iPhone still uses the JS path (a CryptoKit version would be the same idea). Test: `__tests__/BackupNativeCrypto.test.js`.

### Play Console: "DEX code optimization: Low" (obfuscation 1%, shrinking/optimization off) (fixed in 1.7.1)
Cause: release builds did not run R8 (`android.enableMinifyInReleaseBuilds` was unset, so false). Fix: `gradle.properties` turns on R8 minify and resource shrinking; `app/proguard-rules.pro` keeps the app's own native modules (`com.decanode.outspend.**`), WatermelonDB, react-native-iap/Nitro, react-native-fs, the WebView and Hermes, which are looked up by name. Result: the bundle is about 5 MB smaller and the Play bundle carries the deobfuscation map, so crash reports stay readable. Checked on an emulator with a release build: start-up, SMS permission, notification-listener registration, SMS history import, the WebView voyage scene, a database write, and an encrypted backup (native crypto). If a future library breaks under R8, add a keep rule for it rather than turning R8 off.

### One NEFT made three entries (fixed after 1.7.2)
A NEFT of 4988 from ICICI produced three entries: a debit named "December 21", a debit named "dispute", and an income of 4988 ("Unknown Vendor"). Causes: (1) the payee finder took the date after "on" ("on December 21, 2026") and the words after "To dispute, call ..." as payees; two copies of one payment with different junk payees looked like two payments to the double-message guard; (2) "NEFT ... credited to the beneficiary account" is the bank telling the SENDER the other side got the money, but it was read as income. The OTP text was already skipped. Fix: `RegexEngine` no longer accepts dates, times, payment modes or "dispute" as a payee, and skips "credited to the beneficiary/payee" texts as a `confirmation` (not shown in Skipped messages either). Test: `__tests__/neftConfirmations.test.js`. Entries already saved stay as they are; delete them by hand.

Follow-up, with the real texts (3640 NEFT): ICICI sent (1) "You have paid Rs 3640 using ICICI Bank InstaBIZ through NEFT ... Ref. No. 2658613640", (2) the bank's own alert "ICICI Bank Acc XX042 debited Rs. 3,640.00 ... InfoINF*NEFT*IN42. Avl Bal ... To dispute call ..." and (3) "credited to the beneficiary account". (1) and (2) are one payment but share no reference, and (2) names its account as "Acc XX042" (3 digits, word "Acc"), which the matcher did not read, so it also stayed unlinked. Fix: `DuplicateGuard` treats two debits on the same bank rail (NEFT, IMPS or RTGS), same amount, within 10 minutes, naming the same account ending (last 3 digits) and not carrying two different references as ONE payment (`reason: 'TRANSFER'`, the second is hidden and keeps what only it knew); `AccountMatcher` reads "Acc XX042"; `IngestPlanner` passes `payment_mode` to the guard. UPI and card payments are not affected. Tests: `__tests__/neftConfirmations.test.js`.
