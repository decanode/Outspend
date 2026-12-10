# Logic log (append only)

Existing behaviour is described in `README.md` and `AGENTS.md`. Record every new or fixed logic here:

`## <ID> <title> (<date>, <task>)` then: New or Fix; behaviour before; behaviour now; edge cases; files; tests.

## F1 Voice stays on the phone (2026-11-26, T2)
Fix. Before: recognition started without requiring on-device mode, so audio could go to a server.
Now: canRecogniseOnDevice(lang) needs Android API 33+, supportsOnDeviceRecognition() and lang in installedLocales (case and _/- ignored); error or no answer in 5 s means false. Only then is the mic permission asked and start() called with requiresOnDeviceRecognition: true. Otherwise onError('on-device-unavailable'); native language-not-supported and service-not-allowed map to the same code. Dashboard explains and offers "Type instead".
Edge cases: stop() or destroy() during the check cancels the start. No model download is ever triggered. iOS always refused.
Files: src/services/VoiceService.js, src/screens/Dashboard.js (onError only). Tests: __tests__/VoiceService.test.js.

## F2 Backup with receipt photos, atomic restore (2026-11-26, T2)
Fix. Before: only database rows (with receipt paths) were saved; restore reset the database, then inserted in batches of 400.

File format version 2 (.outspend, binary, integers big-endian):
- 10 bytes magic "OUTSPEND2\n"; u32 header length (max 1024); header as ASCII JSON {app:"Outspend", v:2, kdf:"pbkdf2-sha256", iter (max 2,000,000), salt (base64, 16 bytes), fileId (base64, 16 bytes), count (1..5001)}.
- count records, each u32 length + AES-256-GCM ciphertext with 16-byte tag. Records 0..count-2: raw bytes of one photo each (empty if it could not be read; max 15 MB). Last record: UTF-8 JSON (max 64 MB) = {format:"outspend-backup", version:1, createdAt, tables, settings, photos:[{ref,size}] in record order, skipped:[ref], missing:[ref]}; ref is the stored receipt_path.
- Key: PBKDF2-SHA256(passphrase, salt, iter), new salt per backup. Nonce: 8 zero bytes + u32 record index. AAD: UTF-8 JSON array [app, v, kdf, iter, salt, fileId, index, count]. Nothing may follow the last record.

Backup: photos are read only from the app receipts folder, one at a time. Missing or over 15 MB (or beyond 5000) is counted, not fatal. A failed write removes the file.
Restore order: check all lengths against limits and file size; decrypt and validate the data record; decrypt every photo into receipts_restore/ (staging); write journal.json (old referenced names + new names); move photos to receipts/ as receipt_restored_<random>_<n>.<allowed ext> (names from the file are never used); replace rows; delete journalled photos that no row uses and remove staging. The same cleanup runs after failure and at app start (index.js). If rows cannot be read, nothing is deleted.
receipt_path: restored photo -> new path; otherwise a same-named file already in receipts/ is kept; otherwise null and counted (skipped = too large, else missing).
Atomicity: database.write() only queues writers, it does not roll back. The SQLite adapter runs one batch() in one transaction (native/shared/Database-batch.cpp, WMDatabaseDriver.java), so restore never resets the database: one batch updates, creates and removes rows. Cached models changed while preparing are put back on failure. LokiJS (tests only) is not transactional, so the test forces adapter.batch to fail; real SQLite rollback is not device-verified.
Also: duplicate or empty row ids are rejected; only the known backup settings keys are applied; version 1 files still restore. Exported backups are deleted before the next backup and at app start (not right after sharing: the receiving app may still be reading); the picker copy is deleted after a successful restore and at app start. New tables must be added to TABLES in Backup.js.
Speed: Node v25.2.1 on the dev PC, one 3 MB buffer: PBKDF2 (100,000 iterations, once per backup) 702 ms, AES-GCM encrypt 67 ms, decrypt 70 ms, toBase64 25 ms, fromBase64 13 ms. Phone speed (Hermes, no JIT) is NOT measured and will be much slower.
Files: src/services/BackupArchive.js (new), Backup.js, BackupCrypto.js, BackupService.js, index.js, screens/Settings.js and Onboarding.js (messages). Tests: __tests__/BackupArchive.test.js.

### T1 (2026-11-26)
- `resolveScheme(preference, systemScheme)` (theme/tokens.js): Light/Dark win; System follows the phone, defaulting to light. Saved as `themePreference` in Settings; re-read after startup, onboarding changes and `bumpPrefs`.
- theme/contrast.js (WCAG ratio, blend) and kit/potGeometry.js (level clamp, liquid path, value font size) are pure; tests in `__tests__/theme.test.js`.

## N1-N5 Daily logic (2026-11-26, T4)
New. Before: only Budgets.dailyAllowance (budget minus spend over days left). Now: pure services below. They return numbers, timestamps and codes, never money text. All spending goes through Analytics.spendEntries (transfers and foreign currency excluded; split shares and refunds honoured). Day counts use local calendar dates (DayMath.js), so DST cannot shift them. Not device-verified (including Hermes date behaviour).

### N1 Safe to spend (SafeToSpend.js, BillMatch.js)
- Period: resolveMonthPeriod (pay cycle, else calendar month). daysLeft includes today, minimum 1.
- Basis: overall budget (category ALL, above 0); else salary actually received from the CONFIRMED source inside the period. A detected but unconfirmed salary is not used. Category budgets are never summed into a cap. No basis: safeToday null with reason `only_category_budgets`, `salary_not_seen` (source confirmed, nothing in this period) or `no_budget_or_salary`.
- goals = sum of Budgets.goalProgress().requiredPerMonth (finished and overdue goals add 0). Taken off once per period; adding money to a goal creates no payment.
- left = basis - spent - reservedBills - paidByTransfer - goals
- safeToday = max(left, 0) / daysLeft, rounded DOWN to the currency's decimals. shortfall = -left when negative.
- As in DESIGN N1, today's spending is inside `spent`, so a spend today lowers today's number by amount / daysLeft, not by the whole amount.

Bills (active tracked subscriptions only):
- One payment settles at most one due date and the reverse. Best fit first: same name, then closest amount, then closest date.
- A payment is a home-currency DEBIT dated from 10 days before to 5 days after the due date (yearly: 20 and 15).
- Same normalised name: payment / bill amount must be 0.6 to 1.6. One name containing the other (4+ characters): amount within 5%.
- Paid as spending: not reserved, it is already in `spent`. Paid as a transfer: not in spending, so taken off once (paidByTransfer). Paid in an earlier period: neither.
- Unpaid, due from today to period end: reserved (`upcoming`). Unpaid and due 1 to 3 days ago: reserved (`overdue`) if it is the stored next_billing_date, or an earlier payment shows the bill is captured (the daily job moves the stored date on even when nothing was paid). Older unpaid ones are dropped.
- Subscriptions named like a credit card bill are never reserved (card purchases already count); listed in ignoredBills.
- Other due dates are worked out from next_billing_date with the day clamped to the month length.

Limits:
- A bill paid under an unrelated name, outside the date window or outside the amount range is not matched, so it can be taken off twice until its due date (plus grace) passes.
- A bill paid in foreign currency stays reserved until the grace ends.
- A goal whose saving is also recorded as a spend, or also tracked as a transfer-paid bill, counts twice.
- Late salary: resolveMonthPeriod ends the cycle tomorrow, so daysLeft is 1, bills due later are not reserved, and flags.salaryLate is true.
- Capture starting mid-period: earlier spending is unknown, so left can be too high. flags.partialPeriod is true; nothing is pro-rated.
- Salary basis includes every credit from that sender in the period.

### N2 Pot (SafeToSpend.potState)
Meaning: fill = share of this period's FLEXIBLE money still unspent. spendable = basis - goals - all this period's bills (reserved + paid). fill = left / spendable, kept in 0..1 (1 if refunds push left above spendable). The number in the pot is left / daysLeft; the line below is `left`. Paying a reserved bill at its expected amount changes none of left, spendable, fill.
- timeShare = daysLeft / totalDays.
- mood: `over` if left < 0; `careful` if left = 0 or fill + 0.10 < timeShare; else `on_track`. So left <= 0 means fill 0, number 0 and never on_track.
- overBecause: `commitments` when spendable <= 0 (bills and goals alone use up the basis: do not call it overspending), else `spending`.
- Untracked bills (for example rent) count as everyday spending and can show `careful` early in a period.

### N3 No-spend days (NoSpend.js)
A day with no spendEntries amount above 0. A same-day refund does not cancel a spend. Counted from the first day with any non-deleted transaction; today is never counted (todayClear reports it). currentStreak = finished no-spend days in a row up to yesterday, 0 once something is spent today. Limits: days when capture was off look like no-spend days; foreign-currency spending is not seen; a back-dated manual entry moves the start earlier.

### N4 Leaks (Leaks.js)
- Small buys: Insights.analyzePeriod patterns.small (below scaled(200)), shown from 5 payments.
- Repeats: 4+ payments at one known merchant with total at least scaled(500), top 3.
- Price rise: earlier charges equal within 2% (3 of them, or 2 if tracked); all gaps including the new one 26-35 days, or all 350-380, with nothing else from that merchant between; new price at least 5% and scaled(10) higher, at most double. Full amount (not your share), home currency only. Reported only in the period of the first new charge.
- Headline order: price rise, small buys, repeat.

### N5 Story (Story.js)
Cards in order: total; category (the second one, with after: 'Housing', when Housing is top); merchant (not Housing or unknown); no_spend, or best_day (lightest finished day, 3+ days) when there are none; savings (only if income > spent and the period is fully captured; while inProgress it means "so far"). No spending: no cards. comparePeriod uses the same number of days of the earlier period while the current one runs, and gives no comparison if capture began after the earlier period started or nothing was spent then.

Files: src/services/DayMath.js, BillMatch.js, SafeToSpend.js, NoSpend.js, Leaks.js, Story.js. Tests: __tests__/SafeToSpend.test.js, DailyInsights.test.js (run in Europe/London through __tests__/londonTimezone.js).

### API for screens (T5, T6)
Pass plain objects (toPlain). `txs` = ALL non-deleted transactions, not one period (salary, bill, refund and price history are needed). Recompute when data changes and when the date changes.
- `safeToSpend({ txs, budgets, goals, subscriptions, salarySource: settings.salarySource, now })` returns `{ available, reason, safeToday, left, spendable, shortfall, daysLeft, totalDays, lastDay, period: {mode,start,end,open}, spent, spentToday, pot: {fill,timeShare,mood,overBecause}, inputs: {basis: 'budget'|'salary', basisAmount, budgetId, spent, reservedBills, paidBills, paidByTransfer, goals, goalItems}, bills: [{subscriptionId,name,amount,due,status,paidTxId,paidAmount,counted}], ignoredBills, flags: {trackingSince,partialPeriod,salaryLate} }`. With available false, safeToday, left, spendable, shortfall, pot and inputs are null.
- Pot: height = pot.fill, number = safeToday, line = left until lastDay, wording from pot.mood and overBecause. Do not derive these again and never round safeToday up. Not available: show `spent` and the budget invite (reason picks the text). Show a note for partialPeriod and salaryLate.
- `previewSpend(result, amount)` returns `{ safeToday, left, shortfall, pot }` or null. For quick add: only a new Spent entry dated today in home currency; pass your share.
- `noSpendStats(txs, { start?, end?, now })` returns `{ trackingSince, from, countedDays, noSpendDays, days, bestStreak, currentStreak, todayClear }`.
- `findLeaks(txs, period, { subscriptions, now })` returns `{ smallBuys, repeats, priceRises, headline }`; headline.type is price_rise, small_buys or repeat_merchant. headline null: hide the card.
- `comparePeriod(txs, period, now)` returns `{ total, inProgress, previousTotal, delta, deltaPct, comparison, reason, previousPeriod }` (Insights total and change).
- `buildStory(txs, period, { now })` returns `{ period, inProgress, partialPeriod, cards }`. Hide the story button when cards is empty. Get the period from resolveMonthPeriod / shiftPeriod.

## N6 Cash pocket (2026-11-26, T3)
New. Before: ATM withdrawals counted as spending, and logging the cash purchase counted it again.
Now: one row per withdrawal. It leaves account_id/card_id and arrives in to_account_id (a CASH account), with transfer='AUTO', so spend calculations already skip it. accountBalance adds it to the cash account only while the row is a transfer: delete, restore and the "not a transfer" toggle move both sides together.
- Detection (CashPocket.isCashWithdrawal): a DEBIT with clear cash wording (ATM + withdrawn/WDL, "cash withdrawal", cash ... withdrawn, debited/txn at or from ATM). Fee or charge wording stays spending. "ATM" alone is not enough. In doubt it is ordinary spending. English words shared by all regions.
- New captures: merchant "Cash withdrawal" unless a user rule matched; no "who was this to" prompt. A credit-card cash advance also fills the pocket (and stays in card dues).
- Pocket: Settings.cashPocketId, else the oldest CASH account. If none, "Cash" (balance 0) is created in the same batch. Its baseline is just before the withdrawal only for LIVE or shared messages; for inbox imports it is now, so old cash does not reappear. If deleted, the next withdrawal uses another cash account or makes a new one.
- Foreign withdrawal: transfer, no pocket. Reversal (refund with ATM/cash wording): transfer; it takes money out of the pocket only when linked to a cash-move withdrawal. If the matching withdrawal is an old row still counted as spending, it is a normal refund. A non-ATM refund never links to a withdrawal.
- A fee in a separate message is spending. A fee included in the single withdrawal amount is not split out.
- A withdrawal cannot be split (setSplits returns false). For a split cash payment the full amount leaves the pocket and only your share is spending.
- An SMS never merges into a manual cash payment; a withdrawal SMS merges only into a hand-entered withdrawal.
- Counting cash sets a new baseline; optionally the shortfall is saved as one "Cash spending" payment (default off).
- netWorth: a cash account counts at least 0. A withdrawal with no matched source, while a bank account without a matching last4 could be the source, is subtracted (unmatchedCash) so it is not counted twice; assignWithdrawalSource fixes it.
- Old rows never change by themselves: list, apply (cash_rule='HISTORY'), undo. Rows with splits are blocked. Cash moves are ignored by subscription suggestions.
Files: services/CashPocket.js, data/cash.js, Analytics.js, IngestPlanner.js, TransactionManager.js, SubscriptionDetector.js, data/transfers.js, data/splits.js. Tests: moneyRules.test.js, moneyData.test.js.

## N7 Double-message guard (2026-11-26, T3)
New. Before: only the same external_id, or a manual/voice entry, was merged.
Compared only when amount, type and currency are equal, within 2 h:
- SAME (second row saved hidden: is_deleted, dup_state MERGED, dup_of): a shared bank reference (9+ digits after UPI/Ref/RRN/UTR/Txn id; mandate, loan, customer, folio, policy, consumer, subscriber, account references ignored) with non-clashing last4; or identical text and sender within 2 min, one copy read LIVE and one from the INBOX (their clocks differ, so external_id differs). One copy pairs only once.
- SUSPECT (both counted, newer flagged): within 10 min, compatible merchant (unknown, or one name contains the other; or both have the same last4 from different senders within 3 min), last4 not clashing. Not flagged if one sender gives two different references. A shared reference with clashing last4 is only SUSPECT.
- Otherwise two payments. Identical purchases are never hidden without a shared reference or the live/inbox proof.
- A hidden second message fills only a blank payee, account/card or last4 on the kept row.
- Decisions stick: both rows keep their external_id, so re-imports skip them. KEPT rows are never asked again.
- Merge is refused while the row to hide has splits; refunds pointing at it move to the kept row.
- Rows saved before this version have no sender or capture path: an inbox re-read of them can only be SUSPECT.
- Also fixed: a manual/voice entry upgraded by SMS now gets the matched account/card if it had none.
Files: services/DuplicateGuard.js, data/duplicates.js, IngestPlanner.js, TransactionManager.js, SmsIngest.js. ingestMessages adds duplicates and suspected; created, createdTx and needsReview exclude hidden rows.

## N8 Balance self-check (2026-11-26, T3)
New. Nothing extra is stored: the balance is read from raw_text when asked, so old history works too.
- RegexEngine.extractStatedBalance: needs bal/balance with a currency, or "available" for a bare number; home currency only; ignores limit, outstanding, minimum, credit/card, reward and loan balances; nothing for negative or Dr figures or two different figures. Amount parsing is unchanged. Balance-only messages (no payment) are not saved, so not used.
- Only for a non-cash account with a last4 no other account or card has. Rows: same last4, no card, SMS; hidden duplicates count, user-deleted and shared (pasted) messages do not.
- The newest message time wins, whatever the import order. Compared with the app balance at that time. If the user set the balance later: "older", no gap.
- Accept (user action only): baseline = stated figure at message time, later payments apply on top; undo restores the old baseline.
Files: services/BalanceCheck.js, data/balances.js, RegexEngine.js.

## N9 Card dues (2026-11-26, T3)
Fix. Before: net worth subtracted only the current cycle's card spend.
Now: outstanding = opening_due (at opening_due_at) + card debits - credits (payments) - refunds, across all cycles; foreign and deleted rows excluded. With a stated due it can be negative (paid ahead). Without one: estimated=true, from captured history, floored at 0 after each payment (payments for older bills do not eat later spending). The estimate can be too high if payments were never reported against the card: screens should ask for the due.
- Bill-payment notices on the card ("paid towards your ... credit card") are payments, not spend; new ones are also flagged transfer; cardSpend (cycle) skips them. Old rows' flags are not rewritten.
- A notice and an issuer CREDIT of the same amount within 3 days count once, dated at the first.
Files: services/CardDues.js, TransferDetector.js, Analytics.js, data/accounts.js, data/balances.js.

## T3 Schema v5 and backup (2026-11-26, T3)
Additive only. transactions: to_account_id, cash_rule, dup_state, dup_of, sms_sender, captured_via. credit_cards: opening_due, opening_due_at. No new tables, so Backup TABLES and "Delete all data" already cover them; setting cashPocketId added to SETTINGS_KEYS. Old backups restore with the new fields empty. Tests: migrations.test.js, migrationData.test.js (filled v4 upgrade in LokiJS, not real SQLite), moneyData.test.js.

## T3 API for screens (for T5-T8)
Call afterChange() after any write below that changes transactions.
data/cash.js:
- observeBalanceMovements() -> rows for balances. Use it instead of account_id/card_id-only queries (Dashboard, Accounts), else withdrawals from an unknown bank are missed.
- getCashPocket() -> account|null; setCashPocket(accountId); getCashSummary() -> {account, balance, negative}|null
- adjustCashPocket(actual, {countGapAsSpend}) -> {accountId, previous, gap, spendTxId}; undoCashAdjustment(result)
- recordCashPayment({amount, merchant, category, timestamp, notes, tags}) -> tx
- recordCashWithdrawal({amount, fromAccountId, cardId, timestamp}) -> tx; assignWithdrawalSource(txId, accountId)
- listAtmHistoryCandidates() -> [{tx, blocked: null|'split', addsToPocket}]; applyAtmHistory(ids) -> count; listAppliedAtmHistory() -> rows; undoAtmHistory(ids?) -> count
data/duplicates.js:
- observeSuspectedDuplicates() -> rows; listSuspectedDuplicates() and listOldDuplicateCandidates() -> [{duplicate, original, strong, duplicateHasUserData}]
- listMergedDuplicates() -> [{duplicate, original|null}]
- mergeDuplicate(hideId, keepId) -> {ok, reason?: 'missing'|'has_splits'}; keepBothPayments(duplicateId, originalId?) (pass originalId for old-history pairs); unmergeDuplicate(duplicateId); reopenDuplicate(duplicateId)
data/balances.js:
- listBalanceChecks() -> [{accountId, status: 'match'|'gap'|'older'|'ambiguous'|'none', stated, at, txId, appBalance, gap}] (gap = bank - app); getBalanceCheck(accountId)
- acceptStatedBalance(accountId) -> undo data|null; undoAcceptedBalance(data)
- getNetWorth() -> {total, assets, dues, balances:[{id,type,balance}], cardDues, unmatchedCash, unmatchedIds}; pure: netWorth({accounts, cards, txs}) in services/CardDues.js
- getCardDue(cardId) -> {outstanding, openingDue, openingAt, spend, payments, credits, estimated}; pure: cardDue(card, txs)
data/accounts.js: createCard({..., opening_due}); setCardDue(card, amount); clearCardDue(card, previous) (previous = {opening_due, opening_due_at}, omit to return to estimate); recordCardPayment(card, amount, timestamp)
data/transfers.js: setTransferFlag(tx, bool) is the per-row override for a cash withdrawal.
- T4 addition to N1 bills: an ATM cash withdrawal (to_account_id set, from T3) never settles a bill.

## N1/N2 corrected rules (2026-11-26, T4, lead decision)
Fix. These replace the earlier N1/N2 lines about safeToday, today's spending, the late salary, careful mood and previewSpend.

Today:
- spentToday = today's net everyday spending: spendEntries for today minus bill payments paid as spending today, never below 0 or above the period's spend. spentTodayTotal = all of today's spending (for the "Today's spends" total); billsPaidToday = the bill part.
- todayAllowance = max(left + spentToday, 0) / daysLeft, rounded down (money at the start of today, after goals and unpaid bills).
- safeToday = max(0, todayAllowance - spentToday). overToday = max(0, spentToday - todayAllowance). Tomorrow recalculates from what is left. Example: allowance 640, spend 250, safe 390.
- Bill paid today at the reserved amount: allowance, safe number, left and pot do not change (also when paid as a transfer). A different amount spreads only the difference over the days left. A matched bill payment that was not reserved (for example next period's bill paid early) is also spread, not charged to today.
- Refund today: it cancels today's spending first (net). Anything beyond that is not handed to today alone; it raises left and spreads over the days.

Late salary:
- salaryLate: open pay cycle and days since the salary >= the usual cycle length (this includes the expected day while no salary has arrived).
- The cycle is then treated as ending at least 7 days from today, rolling forward each day: daysLeft = 7, lastDay = today + 6, period.end moved to match. Unpaid bills due inside that horizon are reserved. flags.lateHorizonDays = 7 (null when not late). Only safeToSpend does this; resolveMonthPeriod is unchanged.
- The day before the expected salary is not late (daysLeft 1).

Pot: fill is still the period's flexible money left. mood: `over` if left < 0; `careful` if left = 0, or fill + 0.10 < timeShare, or safeToday = 0; else `on_track`. So a number of 0 is never on_track. pot.carefulBecause: `empty` (nothing left for the period), `pace`, or `today` (only today's amount is used up: the pot can still show money for later days, and the wording must say so).

API changes (T5, T6):
- safeToSpend also returns todayAllowance, overToday (both null without a basis), spentToday (new meaning above), spentTodayTotal, billsPaidToday, todayNet (internal, used by the preview), flags.lateHorizonDays; bills rows have paidAt; pot has carefulBecause. potState now also needs safeToday.
- previewSpend(result, amount) is the "preview after this amount" call. It returns { todayAllowance, spentToday, overToday, safeToday, left, shortfall, pot } or null.
- When flags.salaryLate: say the salary is late and that the number is spread over lateHorizonDays.

## T5 Today and Sort logic (2026-11-26)
- services/TodayText.js (pure): wording from the safeToSpend result only (potLine by mood, carefulBecause and overBecause; budgetInvite by reason; flagNotes; workingRows), paydayLine (10 days or less), todaySpends (spendEntries for today plus foreign debits/refunds).
- services/SortQueue.js (pure): buildSortQueue = SUSPECT rows whose partner is still live, then needs_review rows, newest first. likelyCategories = message keyword, then categories of recent (180 days) payments of the same type, weighted by payment mode and similar amount, then defaults.
- data/naming.js: nameUnknownTransactionWithUndo returns {updated, undo}; undoNaming restores merchant, category, needs_review and merchant_rule_id of every changed row and deletes only the new rule, in one batch. Rows captured with that rule after the naming go back to "Unknown Vendor", needs_review (their parsed name was never stored; raw_text is kept). nameUnknownTransaction (notification reply) behaves as before.
- data/duplicates.js: mergeDuplicateWithUndo / undoMerge restore is_deleted, dup_state, dup_of and linked_transaction_id of every row the merge touched. "Keep both" is undone with reopenDuplicate.
- Tests: __tests__/todaySort.test.js.

## T7 Money view logic (2026-11-26)
services/MoneyView.js (tests: MoneyView.test.js). Fixes: owedByPerson, detectSalary, averageSurplus and detectSubscriptions were given mixed currencies by the old screens. Now owedView groups open splits by the payment's currency (home total only in the header; Settle still settles all of a person's splits and the confirmation lists each amount); the other three receive home-currency rows only. Balances use observeBalanceMovements() and netWorth(). Balance checks, pocket choice, suggestions and ATM history are not observed: re-read on data change, tab focus and after Money actions.

## T6 Activity view logic (2026-11-26)
services/ActivityView.js (pure; tests __tests__/ActivityView.test.js): filter chips, category chart slots, row wording (cash move: "Cash to pocket, not spending"), comparison, leak and story wording. A story card without wording is skipped.
- Fix: a day's total now covers the whole day even when the 150-row page cuts that day in two (before: only the rows shown). Same rules otherwise: debit share minus refunds, no transfers or foreign money.
## T9 fixes (2026-11-26)
- I-L-1: both backup formats accept only a whole iteration count from 1 to 2,000,000, checked before any key work (BackupCrypto.js; test in BackupArchive.test.js).
- I-L-2: services/DataWipe.js (pure; DataWipe.test.js), run through BackupService.deleteAppFiles after wipeAllData. Removes documents/receipts, documents/receipts_restore, cache/DocumentPicker, cache/Print, and in the cache root only Outspend_backup_*.outspend, Outspend_Export.csv/json, VisionCamera_*. Refuses empty, root or ".." folders; tries every target and returns what failed. Files already shared or saved elsewhere are not touched.

## T8 Quick add logic (2026-11-26)
services/EntryInput.js (pure) and data/entries.js saveNewEntry (routes to recordCashWithdrawal, recordCashPayment or createTransaction). Tests: __tests__/EntryInput.test.js.
- Keypad text uses the region's decimal mark, no grouping; decimals follow the currency (0 = no decimal key).
- Preview: safeToSpend + previewSpend, only for a new home-currency Spent entry dated today (not withdrawal); hidden when unavailable.
- Fix: stored amounts were put in fields with String(n), so in decimal-comma regions 12.5 saved as 125 on edit and split. Now amountToInput. An untouched amount is saved exactly as stored.
- Fix: editing a refund turned it into an expense; editing a card payment or refund dropped card_id.
- Fix: future dates are refused by calendar day (before: up to 24 h ahead). A changed date never gives a time later than now; an unchanged date keeps the exact timestamp.
- Fix: changing a category from the detail sheet (single or rule) now calls afterChange().
- Voice inside quick add only fills the form (also the spoken note); saved with source VOICE and raw_text after Save.

## T12 money and privacy fixes (2026-11-26)
Tests: __tests__/moneyPrivacyFixes.test.js. Rules and limits: DECISIONS.md T12.
- Transfer detection tightened (TransferDetector.looksLikeTransfer; new ingests only, no stored row rewritten).
- Clearly returned money from a failed payment is a REFUND (RegexEngine.saysMoneyCameBack); cash reversals follow the existing CashPocket path. Applies to messages read from now on; a later history re-import can add old ones.
- Monthly/yearly roll keeps the intended day (SubscriptionDetector.addCycle, intendedDay; BillMatch uses it). Detection reads the day from an earlier month-end charge.
- detectSalary and detectSubscriptions drop other currencies themselves. averageSurplus already did (via aggregateSpend/incomeTotal). owedByPerson gets splits, which carry no currency; its only caller (MoneyView.owedView) groups by currency, so it is unchanged.
- Skipped message added by hand keeps its currency (EntryInput.skippedInitial/skippedFields).
- Amount prefill in AccountForms/PlanForms uses fieldAmount. No shipped region has a decimal comma today, so the old bug was latent.
- T10: Haptics.buzz() reads the `haptics` setting and never throws. Delete all data calls NotificationService.cancelAllReminders() (all scheduled notifications) right after the database wipe, after both confirmations; a failure is logged and the wipe continues.

## T14: India merchant matcher (N13), API for T15
`matchMerchant({ payee, vpa, text, region, type })` in `src/services/MerchantMatcher.js` (pure). Data: `src/regions/india/merchants.js`.
- Inputs: all optional strings; `region` is the id and must be 'IN' (pass `getRegion().id`); pass the transaction `type`: anything other than DEBIT (or none) returns null. `text` is the raw message.
- Returns null, or `{ kind, group, sub, displayName, confidence: 'sure'|'suggest', reason }`. `kind` is an N11 id; `group` and `sub` are N12 ids and are null unless kind is SPEND (LOAN too has no group).
- `reason`: 'brand' (payee name), 'brand-with-clue' (lender plus EMI wording), 'upi-id', 'brand-in-text' (always suggest), 'wording' (SIP, EMI, loan, card bill, ATM).
- Caller's job: apply the user's rule or choice first (it always wins); apply only 'sure' automatically, show 'suggest' for confirmation, ask on null; never rewrite existing history. `displayName` can be generic ('Lender', 'Insurance', 'SIP'), so do not rename the payee with it.
- Order: payee brand, then UPI id, then wording in the payee. The message body is read for a purpose only when there is no payee (empty, 'Unknown Vendor', a bank or gateway name), so an unknown name, which may be a person, gives null. A UPI id there decides alone. With a known payee the body only supplies a lender's EMI clue.
- Text is cut at advice or advert footers, and the user's own bank account or card name (including co-branded cards) is removed.
- Whole words only, longest alias wins, equal-length disagreement gives null. `exact` entries (common words, names) need only business filler around them. Titles such as Mr or Smt give null. NACH/ACH/ECS alone gives null.
- Tests: `__tests__/MerchantMatcher.test.js`.

## T13 Money kinds and categories (2026-11-26)
Tests: __tests__/moneyKinds.test.js. Schema v6 (additive): transactions.kind, kind_source, category_sub; merchant_rules.kind, category_sub; table categories. No stored row is rewritten by the upgrade.
- services/MoneyKind.effectiveKind(row, linkedPayment) is the only decision. Order: stored kind if it fits the row (PASS and unfit values ignored); else transfer AUTO/USER -> CASH (with to_account_id) or TRANSFER; CREDIT -> INCOME; REFUND -> REFUND (INVEST when the linked payment is INVEST); DEBIT -> SPEND. For old rows this equals the v5 rules. isTransfer() = TRANSFER or CASH.
- Fits: DEBIT SPEND/LOAN/INVEST/TRANSFER/CASH; CREDIT INCOME/REFUND/INVEST/TRANSFER; REFUND REFUND/INCOME/INVEST/TRANSFER. A debit with card-bill-payment text can never be LOAN.
- Totals: spending = SPEND + LOAN - REFUND (spendEntries, entries carry kind and loan). loanTotal is inside spending, never added. incomeTotal = INCOME, not on a card. investedTotal = INVEST debits (your share) minus refunds linked to them, never below 0; other money back is neither subtracted nor income.
- Salary detection and salary source need INCOME. Safe to spend, salary basis: invested money in the period is taken off left and spendable (inputs.invested), except a payment already counted as a bill. Budget basis: not taken off. An INVEST debit can settle a bill (paid_transfer).
- The pocket receives a row only while it is CASH with to_account_id. Transfer pairing and old-ATM suggestions skip rows with a stored kind.
- User choice: kind_source USER, or the transfer switch (USER/NOT; it clears a stored kind). Payee rules (RULE) never override either, never a cash move or withdrawal, and never make a card bill payment spending. Re-import creates and changes nothing for a seen message. A bank message merged into a hand entry keeps its category and kind (before: the guessed category replaced it). Merging doubles carries the hidden row's chosen kind.
- A rule's kind reaches earlier payments only with applyKindToPast. Removing or deleting a rule leaves stamped kinds.
- Categories: the stored value of a built-in is its name (the eight old strings unchanged), so budgets, filters, rules and old backups match exactly. Food sub-type is category_sub, counted only while the category is food. A custom category's value is its first name; rename changes the label only. Delete moves payments (deleted ones too) and rules to the chosen category in one write and removes that category's budget. "Other" cannot be hidden. Backup includes the table; restoring an older backup leaves it empty; Delete all data erases it.
- Group bill PDF now leaves out transfers, cash moves and investments. CSV gained a last column Kind; JSON gained kind and categorySub.

## T13 API for screens
- Ids: constants/categories CATEGORY_ID, FOOD_SUB; services/MoneyKind KIND (PASS reserved, never offer it). MerchantMatcher's group/sub: store categoryValue(group) and category_sub = sub.
- Kinds: effectiveKind(tx, linked) or data/kinds kindOf(tx); kindsFor(tx) = choices to offer; RULE_KINDS. data/kinds setKind(tx, kind|null); setPayeeUsual(tx, {kind, category, sub, merchant, remember, applyToPast}) (undefined = leave unchanged). data/transactions previewRule(rule) -> {matching, kindChanges}; show it before applyToPast. data/rules createRule/updateRule(.., {applyToPast, applyKindToPast}). Call afterChange() after any of these.
- Totals: Analytics investedTotal, investedEntries, loanTotal; safeToSpend().inputs.invested.
- Categories: show categoryLabel(value), never the raw value. pickerCategories() (visible), allCategories() (filters), categoryInfo(value) {value,id,label,icon,light,dark,hidden,isCustom}, FOOD_SUBS, subOf, categoryNameError, CUSTOM_ICONS, CUSTOM_COLORS; chart color: ActivityView.categoryChartColor(value, colors.chart). Pickers: 4 from SortQueue.likelyCategories plus More.
- data/categories: observeCategories, addCategory, renameCategory, setCategoryHidden, categoryUsage, deleteCategory(value, moveTo). They refresh the in-memory list themselves (loaded at start in App.js).
- Still to do in T16: the old CATEGORIES export (14 built-ins) shows no custom categories or renamed labels.

## T15A Merchant list in the app, and old-payment review (2026-11-26)
Tests: __tests__/merchantHook.test.js. No schema change.
- services/MerchantSuggest.suggestionFor is the only path from the matcher to a row. New captures: user's rule (it wins entirely, even with no category) -> list, 'sure' only -> keyword category as before. The payee is never renamed and needs_review is never changed by the list. A stored kind from the list has kind_source 'LIST' (a later rule with applyKindToPast may replace it).
- No suggestion when: not a DEBIT, deleted, cash move or withdrawal, kind_source USER, transfer AUTO or USER, a matching or stamped payee rule, matcher says CASH, or card-bill-payment text with any kind other than TRANSFER. transfer NOT: no kind change (category may still be offered).
- Kind: offered only when the row has no stored kind, it differs from what the row counts as, and ruleKindFor allows it. SPEND is never written on an ordinary debit, so transfer pairing still sees it.
- Category: only while the result counts as SPEND and the category is "open": empty, or source SMS with updated_at == created_at (never written since capture). So a category on an edited, hand-entered or merged row is never replaced. A stored value in the same group is kept (only a missing food sub-type is added). Hidden categories are not offered.
- A bank message merged into a hand entry takes the list's 'sure' result only if the entry had no category and no kind.
- Matcher: a payee, or whole UPI id name, that is only jio, oyo or gaana (digits aside) is 'suggest' unless the message has a clue word (AMBIGUOUS_ALONE in regions/india/merchants.js), a matching merchant UPI id backs the payee, or the payee has another word ("Jio India").
- Review undo: journal in database.localStorage key 'review_undo' (the database's own key-value table: survives restart, erased by a database reset, not in backups), newest 10 applies, holding ids, old and new values and times. Written before the batch; removed if the batch fails. Undo restores a row only while every column the review wrote still holds that value; updated_at returns to the old time only if the row was not written since. A journal whose batch never ran matches nothing.

## T15A API for screens
- services/MerchantSuggest.suggestionFor(row, { rules }) -> null | { current: {kind, category, sub}, proposed: {kind, category, sub}, confidence: 'sure'|'suggest', reason, displayName }. Pure, compute on demand with the rules from data/rules (without them a rule's payee could get a suggestion). current.kind is the effective kind. Show category with categoryLabel. Never use displayName as the payee name.
- To accept one suggestion on a row: data/review.applyReview([{ id: row.id, ...suggestion }]) (stores the kind as the user's choice, undoable), then afterChange().
- data/review: listReview() -> [{ id, row, current, proposed, confidence, reason, displayName }], newest first. Preselect nothing, 'suggest' above all. applyReview(chosenItems) -> { applied, skipped } (one batch; changed items are skipped). reviewUndoInfo() -> { appliedAt, count } | null. undoReview() -> { restored, skipped }. Call afterChange() after apply and undo. The list is not live: reload it.

## T15B Money passing through (N10) (2026-11-26)
Files: services/PassThrough.js (all rules, pure), data/pass.js, services/MoneyKind.js (helpers). Tests: __tests__/passThrough.test.js. Schema v7 (additive): transactions.pass_amount; tables pass_records, pass_legs. The upgrade rewrites no row; rows without pass_amount total as before.
- One path: pass_amount = the part of a payment held by legs. Analytics.shareOf = countedAmount = your part (my_share or amount) - pass_amount; incomeTotal and refunds subtract it too. A refund of a held purchase reduces totals only by the fraction that counted. Balances and card dues read `amount`, so they do not change.
- Rows the app makes: source PASS (netted interest `pass_net_<id>` only while closed, dated at the last leg; write-off `pass_off_<id>`, dated when written off; no account or card, so only totals move; interest paid is category fees, write-off Other) and PASS_HAND (balance movement of a hand leg that has an account; pass_amount = amount, so counts nowhere). Both carry a stored kind. They are not captures: ignored by salary, subscriptions, unusual spend, leaks patterns, bill matching, group bill and tracking start.
- Salary uses the unheld part (fully held = not salary). Subscription, unusual-spend, price-rise, repeat and small-buy patterns skip any payment with a held part. Bill matching sees only the unheld part. Transfer pairing skips held payments.
- syncPass() is the only writer of pass_amount and the made rows; idempotent. It runs inside every data/pass write and in afterChange/afterLiveCapture.
- Allocation: legs in creation order, never more than your part of a payment over all records (check and create share one database writer). A leg that no longer fits is wholly inactive with a problem (missing, deleted, foreign, direction, cash_move, too_big) and the payment counts again. A deleted linked payment keeps its stored value, so restore is exact. A hidden duplicate resolves to the kept payment (not rewritten; unmerge returns it).
- Foreign currency is rejected. A cash withdrawal row is rejected (link the cash payment, or hand-enter with the cash account). Split: only your share can be linked; setSplits refuses a share below the held part.
- State: personOwes = lent - returned - writtenOff; youOwe = borrowed - repaid. Closed = at least one active leg, both exactly zero, not reopened. Too much principal returned/repaid keeps it open (`over`): move the excess to extra. net = extra on money in - extra on money out.
- Write off: all that is owed now, once (undo to redo). If money later comes back as principal the effective write-off shrinks. Undo removes its row.
- Money you have: netWorth takes off held = max(0, youOwe - personOwes) per record. Card lender (in_card_dues not false): the part covered by that card's outstanding dues is not taken off again; each rupee of dues covers once. Paying that card bill without linking it as REPAID leaves the held amount taken off, so suggestions include it.
- Hand match: same direction, same total, within 3 days, nothing of the payment linked. Until the user answers, both count. Replace links the payment and destroys the PASS_HAND row; "not the same" is remembered.
- Reminders: 9:00 on each date, ids pass_return_<id> / pass_repay_<id>; refreshPassReminders cancels all pass_ ones and reschedules unsettled future ones (afterChange, refreshReminders, after restore). Delete all data already cancels everything and resets the database.
- Backup includes both tables and pass_amount; older backups restore with none. CSV gained a last column "Passing through"; JSON passingThrough.

## T15B API for screens
- After every write below that returns ok, call afterChange(). Writes return { ok, id? } or { ok:false, reason }.
- Read: data/pass fetchPass() -> {records, legs, txs, summaries}; fetchPassSummaries(); observePassRecords/observePassLegs. Summary: borrowed, lent, returned, repaid, extraReceived, extraPaid, net, netCounted, writtenOff, personOwes, youOwe, held, closed, balanced, over{returned,repaid}, askReturned ("Has the money come back?"), returnSettled, repaySettled, legs[{active, problem, txId, at}], problems.
- Records: createRecord({title, person, lender, lender_card_id, in_card_dues, return_date, repay_date}), updateRecord, deleteRecord, reopenRecord, closeRecord, writeOff(id), undoWriteOff(id). For a card lender, ask "Is this already in the card's dues?" (No -> in_card_dues false).
- Legs: addLeg(recordId, {role, transactionId, principal, extra}) or hand {role, principal, extra, timestamp, accountId}; updateLeg(legId, {principal, extra}); removeLeg(legId). linkableAmount(txId, role) for "Not my money"; PassThrough.suggestedSplit(summary, role, available) prefills; listLegSuggestions(recordId, role) (never auto-link). listHandMatches() -> [{legId, recordId, t}], then replaceHandLeg or rejectHandMatch.
- MUST (Money screen): moneySummary({..., passing: summaries}) and show heldForLender; without `passing` the hero total ignores held money. data/balances getNetWorth already passes it. Section figures: PassThrough.passTotals(summaries). Today line: PassThrough.dueSoon(summaries).
- Activity labels: pass_amount > 0 (rowSubtitle already words it). Rows with MoneyKind.isPassRow(t) must not offer edit, delete, kind, split or rename; open the record instead (sync restores amount, name, date, kind and deletion of PASS rows).

## T16 Money kind, category and review screens (2026-11-26)
Tests: __tests__/kindScreens.test.js. No schema change.
- I-L-3: rows with isPassRow are skipped by rowsForRule (so rule preview and apply), suggestionFor (so review), ruleKindFor, setKind, setPayeeUsual, previewPayeeUsual, naming, setTransferFlag, assignWithdrawalSource, duplicate lists, merge and keep/reopen/unmerge, and cash history. A payment with pass_amount is not offered or given CASH (MoneyKind.choosableKinds), is not a cash-history candidate or reversal, and cannot be merged into a cash move (reason 'passing').
- View logic is in services/KindView.js. Review effect = counted home-currency amount of items leaving spending, plus invested and loan sums; refunds of a payment turned into an investment are not included (the text says "about").
- "Remember" from payment detail also puts the payment's category on the rule (a rule wins over the shop list even without a category).
- Sort: a list suggestion and a chosen kind only fill the card; saving applies them. undoNaming also restores kind fields.
- Quick add offers all kinds except CASH (it has its own withdrawal mode); data/entries.saveNewEntry saves the payee rule when asked.

## T17 Passing-through screens and reminders (2026-11-26)
Files: services/PassView.js (pure view rules, tests __tests__/passView.test.js), components/pass/. No data or schema change.
- Role preset: money out = LENT (REPAID when something was passed on and is still owed to the lender); money in = BORROWED (RETURNED when the person owes, or borrowing and passing on both exist). New record: LENT or BORROWED.
- Amounts are prefilled by suggestedSplit; with nothing outstanding for a return or repayment, all goes to the main amount (not interest). A payment entry can never exceed what is available.
- Nothing is saved until the amounts are confirmed; if the first payment of a new record cannot be added, the new record is removed.
- Notification permission is asked only after saving a new or changed date. Reminders follow through afterChange().
- Editing or deleting a payment with pass_amount asks first (detail); the delete snackbar also says the record stops counting it (Activity swipe). PASS rows stay blocked (T16) and now offer "Open record".
- Today reloads summaries and shows PassThrough.dueSoon lines only.

## T18 Income categories (N15) (2026-11-26)
Tests: __tests__/incomeCategories.test.js. Schema v8 (additive): transactions.gain_amount (optional number). The upgrade rewrites no row; backup carries it (all columns), older backups restore it empty, Delete all data resets it with the database.
- Values: every income category value starts with `income:` (built-ins `income:salary|business|profit|freelance|interest|rent_received|other_income`; the user's own `income:<name>`), so it never collides with a spending value, a custom "Salary" included. No flag column. Names are unique per side. "Gifts and other income" and "Other" cannot be hidden. Delete moves rows only to the same side.
- Fit: MoneyKind.categoryAllowed(row, value): income values only when effectiveKind is INCOME, spending values never on INCOME. Enforced in categorize (rules and keyword guesses), applyRuleToExisting (after the kind), naming, setPayeeUsual, buildEntry. Stored old values are never rewritten: an unchanged edit keeps them; changing kind leaves the stored value and views ignore a wrong-side one (spendEntries never returns an income category).
- Income: Analytics.incomeEntries is the one path (INCOME rows + investment profit). Totals of old data are unchanged; rows without an income value group as UNCATEGORIZED ("No income category"). Lists, detail, category filter and CSV still show the stored old value.
- Investment money back: gain_amount counts only while kind is stored INVEST and type is not DEBIT (statedGain); gainOf is additionally capped at amount - pass_amount. It is income (Profit); on a REFUND linked to an investment only amount - gain comes off invested. Spending and balances unchanged. data/kinds.setInvestReturn checks and writes in one writer; setKind to another kind clears it; merging duplicates carries it with the kind (undoable). N10 may link at most amount - gain (PassThrough.linkable); hand matches skip rows with a profit.
- Exports: CSV new last column "Profit part", JSON profitPart, PDF report "Income by category".
- Salary: startsCycle = isSalaryCredit and not (an income category other than Salary). Never by amount. isSalaryCredit (money from the sender, used by safe-to-spend) is unchanged. detectSalary skips other income categories. Limit: a bonus with no category from the salary sender, 15+ days after salary, still starts a cycle until it is given another income category. A custom income category used for salary does not start cycles. A payee rule giving the salary sender a non-Salary income category stops those rows starting cycles.

## T18 API for screens
- constants/categories: INCOME_CATEGORIES, INCOME_ID, SALARY_CATEGORY, PROFIT_CATEGORY, NO_INCOME_CATEGORY, isIncomeValue, isCatchAll; pickerCategories(income=false), allCategories(income=false); categoryInfo(v).isIncome. data/categories.addCategory({name, income}).
- MoneyKind: takesIncomeCategory(row), categoryAllowed(row, value), canHaveGain(tx), gainOf, statedGain, gainProblem.
- Chooser: components/CategoryPicker with `tx` follows what it counts as; pass `income` for drafts or a not-yet-saved kind; clear a draft category when categoryAllowed turns false. Kind chooser: KindSheet, unchanged. quickCategories(row, ...) follows the row's type and kind.
- After saving a category call components/askSalary(tx, value, bumpPrefs).
- Profit: show a row when effectiveKind is INVEST and canHaveGain(tx); open components/ProfitSheet({tx, onClose}) (saves and calls afterChange). KindView.gainText, gainErrorText.
- Analytics: incomeEntries, incomeTotal, incomeByCategory; analyzePeriod().incomeCategories.

## T19 One payment screen (2026-11-26)
- services/PaymentScreen.js (pure): editPatch(tx, field, draftChanges, {now, decimal, decimals}) reuses EntryInput.buildEntry and returns only that editor's changed columns (amount|name|date|source|note); sets needs_review false. Only the date editor rejects a future date. amountAgainstSplit keeps others' parts and moves my_share (I-T8-3). rowsFor decides Category/Split rows.
- data/paymentEdits.js: savePaymentPatch writes in one writer, refusing reason 'parts' | 'split' | 'pass_row'. trackEdit(tx, write, afterChange) returns {result, undo}; it notes changed columns of the payment and its cash reversals, split rows, and transfer pairs newly marked AUTO. undo is null when an account was created. undoEdit restores (split rows keep their ids; pass_amount is left to syncPass) only if all is still as the edit left it, else reason 'changed'. Call afterChange() after it.
- data/kinds.setPayeeUsual: applyKindToPast only when a kind is passed.
- components/Keypad.js is shared by Quick add and the amount editor. SplitSheet and ProfitSheet now take commit(message, write).

## T20: EMIs and subscriptions (N16)
- Why recurring payments were missed: one month not captured (gaps 30 and 61); other payments to the same payee moved the median (two loans from one lender, one-off buys); a changing reference number split one payee; any tracked item hid every other item from that payee. SIPs, transfers and card bills were also wrongly offered.
- Eligible (`canRecur`): home-currency debit counted as SPEND or LOAN, no passing-through part, no cash move, not a card bill. Investment wording or a merchant-list INVEST/TRANSFER/CASH match excludes it unless a kind is stored.
- Repeats: median +/-5% as before; gaps of one or two months with at least one single also count as monthly. Payments outside that cluster form a series only with 3+ charges of exactly one amount, every gap one or two months with at least one single.
- References: runs of 6+ digits are dropped from payee names (not UPI ids), in detection and in bill matching.
- EMI after one payment: `emiWording` (payee or message; offers and people excluded), within 70 days. NACH/ACH or a LOAN kind without wording is not enough. Group EMI = wording or LOAN kind.
- Already tracked: same source payment, or same name. A second item at another amount is offered only if the tracked amount has its own payments outside that series. A close hand-typed name at the same amount (5%) also counts.
- `trackRecurring` creates nothing when an item already stands for it (same source payment, or name + cycle + amount within 5%), so no double reserve or reminder. Renaming a found item keeps its payee.
- Dismissals: old keys still apply; a payee with two series also gets `payee:cycle:amount` keys. "Offer again" removes them.
- Groups: setting `planGroups` (user choice), else EMI/loan in the name or the source payment, else subscription. In backups; cleared by Delete all data. No schema change.
- Every month: active items only, yearly / 12, card-bill-named items excluded. Today card: new items, or a bill not yet paid due in 0 to 3 days.
- Still not detected: payments with no payee name (even with EMI wording; name it first); yearly bills with under a year of history (a 90-day import); one non-EMI payment; two charges only two months apart; amounts that vary over 5% around the median; a second bill among other payments with fewer than 3 exact charges; payee text that changes in other ways (short references, month names); quarterly or weekly cycles; items silent for 70 days (yearly 400).

## I-O-4 Bottom panels stay above the keyboard (2026-11-27, lead)
Fix. Before: the shared Sheet avoided the keyboard only on iOS. Now: KeyboardAvoidingView 'padding' on both platforms, and the panel can shrink and scroll in the space left. Files: src/components/ui.js. Not device-verified.
I-O-4 follow-up (2026-11-27): audited every file with a Field or TextInput. Forms use the shared Sheet (fixed above); Quick add (TransactionForm) and Sort now also use 'padding' on Android instead of 'height'. The Activity search box is at the top of the screen and needs no change. Not device-verified.

## I1-I3 iPhone capture on the redesign (2026-11-27)
- Merge of origin/main: our screens kept, Dashboard.js stays deleted. Its iPhone Paste card moved to Today; Paste is also in Settings > Capture and on the last iPhone onboarding step. App.js already calls useCaptureLink and usePendingCaptures.
- Queue (PendingCaptures.js), fix. Before (main): the new queue was moved over a kept processing file (unsaved messages lost); a null result (not set up) still deleted the file; two drains could run at once. After: each queue is renamed to its own batch, a batch is deleted only when every message was saved, nothing rewrites a file, drains and clearing run one at a time, nothing moves before setup, a batch that grew while being read is read again. Region and categories are applied first (background launch).
- Queued repeats, fix. Before: the id of a shared text depends only on the text, so the same wording from the queue within about 30 days was dropped silently. After (IngestPlanner, queued: true): with a bank reference the text id stays (one payment); without one the id includes the arrival time (a retry still matches). DuplicateGuard flags a repeat within 10 minutes. A queued text already pasted within 2 hours is counted and flagged SUSPECT. Pasting or sharing a text already in adds nothing.
- Pasted/shared: a possible double now says so after Add; a failed save shows an alert. handleSharedText also checks card limits, as live SMS does.
- Delete all data clears every capture file (app group and Documents) before and after the wipe. A backup first adds what is queued.
- iPhone UI: microphone hidden (VOICE_SUPPORTED); an unset optional date shows its own button (the iOS compact picker always shows a date); privacy and lock texts have iPhone wording.
- Tests: __tests__/iosCapture.test.js.

## I-O-6 iPhone capture status (2026-11-28, lead)
New. The last 5 queued messages are noted (outcome and a preview with long numbers hidden; nothing kept from one-time codes) in the captureLog setting: not backed up, cleared by Delete all data with the other settings. The Swift action now says "Message received. Open Outspend to check it." only when the write succeeded. Files: services/CaptureStatus.js, PendingCaptures.js, Settings screen, OutspendCaptureIntent.swift. Swift not compiled; not device-verified.

## iPhone setup guide video (2026-11-28, lead)
New. assets/guide/ios-setup.mp4 (about 2.7 MB, offline). components/GuideVideo.ios.js shows play and four jump points (0, 9, 82, 106 s); GuideVideo.js is empty for Android. Onboarding step 2 shows it inline (the pop-up help did not appear in the owner's recording; cause not confirmed). Settings/Today help shows the video, Get the shortcut, and optional written steps matching the video. Not built or tested on an iPhone.

## T23 safety and bug fixes (2026-11-28)
- Fixed (I-L-4). Capture links read only `text`; `auto`/`silent` are ignored and the add-without-asking path is gone (`parseCaptureUrl`, `captureFlow.offerToAdd`). Text that cannot be read but names an amount is still only logged for review. The App Intent queue is unchanged.
- Fixed. A link that arrived while the app was locked was lost on resume (the listener was removed), or could ask before the lock was decided. `useCaptureLink` now always listens; `CaptureLinkInbox` keeps up to 5 different texts in memory and shows them only when ready, set up, unlocked and not `away` (App.js: from background until the resume lock check ends). They are lost if the process is killed before unlock; nothing is written to disk. The lock rules are unchanged.
- Fixed (I-T12-2). "Thank you for (your) payment" is a transfer only if a sentence says the money went to your card ("towards/to/for/into your ... card"; or "on/against your ... credit card / card ending or number" with no "at" in the message), without purchase words. Gift, debit, prepaid and similar cards do not count. The other card-bill rules are unchanged. Only new rows are judged; stored rows are not changed. A bare issuer "thank you" naming no card now counts as spending.
- Fixed (I-T6-2). Today's row sends `{ charts: true }` to the `Analytics` route; `insightsLinkParams` forwards it to Ledger and `chartsLinkToken` opens All charts in Insights once. Closing them or changing view wins.
- New (I-T7-1). `settlePerson` returns `{ settledAt, before }`; `undoSettle` reopens only those rows that still carry that settle time (not ones settled otherwise or since cleared) and restores their earlier `settled_at`. Money shows an Undo bar after Settle.

## T21: N18 pot coin animation (2026-11-28)
- Level: unchanged. `pot.fill` = left / spendable, 0..1. spendable = basis - goals - bills (paid and still due) - invested, so it is what could be spent at the start of the period. "X% of your pot left" (`TodayText.potShare`) rounds down; "Less than 1%" above zero.
- `services/PotMotion.planPot({ txs, result, seen, salarySource, now })` returns `{ snapshot, from, to, phases }`; `to` is always the live fill. Snapshot (`settings.potSeen`, not backed up, cleared by delete all) = `{ v, at, periodStart, fill, recent: ids saved in the last 60 s }`.
- New row: `created_at >= seen.at - 60 s`, id not in `recent`, not deleted, not `PASS_HAND`. It plays only if dated in the current period, no more than 3 days before the last look and no more than a day ahead. 10 or more new rows older than that = history import: no coins at all.
- Amounts come from `Analytics.spendEntries` / `incomeEntries` (your share, passing part removed, foreign money, transfers, cash withdrawals, investments and card credits left out; netted `PASS` rows and investment profit count). Money in = income plus refunds; money out = spending including loan payments.
- Level rises only for refunds, or a confirmed salary when the basis is salary. A new period without a new salary starts full; with a salary it fills from what was left. Edits, deletions and old back-dated rows move the level without coins. No pot (no budget or salary) clears the snapshot.
- Coins: 3 to 12 by the square root of amount / spendable; 3 for money in that does not raise the pot; 18 for salary.
- `components/usePotMotion`: decides only while Today is focused, not covered by its own sheets and the app is in front, after 600 ms without changes. The snapshot is saved before playing, so nothing replays. Leaving, covering, backgrounding or tapping ends on the true level and clears timers. Reduce motion: no coins, label or vibration; the level is the live one. One `buzz()` per run (follows the vibration setting). The amount and spoken label are never animated.
- Coins and label (`kit/PotCoins`) use React Native Animated with the native driver (transform, opacity). The liquid level is redrawn in SVG from JS, as before.

## T22 Loans and subscription states (N19, N20) (2026-11-28)
Tests: __tests__/loans.test.js (includes the v8 -> v9 upgrade: totals and balance unchanged). Schema v9, additive: tables loans, loan_payments; subscriptions.cancelled_at, trial_end, checked_at. Backup carries both tables (older backups restore with none); Delete all data resets them.
- Loan received = KIND.LOAN_IN (stored in transactions.kind), decided only by effectiveKind: not income, spending or invested; never salary; balances move. Only CREDIT with no card_id and no to_account_id (else it falls back to the old rules). Not offered on app-made rows or rows with pass_amount; N10 linkProblem returns 'loan_received'. Not a payee-rule kind. No category or split row. CSV Kind column shows LOAN_IN.
- services/Loans.js: a loan record changes no total and no transaction. Linkable: live home-currency DEBIT counting as SPEND or LOAN, nothing passing through, not a card bill. One payment, one loan; never also an N10 leg (checked in data/loans.linkLoanPayment and data/pass addLeg/replaceHandLeg). A link that stops qualifying is shown "Not counted" and counts nothing.
- Still owed: only from the typed statement figure and date. Principal stated on payments dated after that day comes off. A blank principal is never guessed: state 'estimated' (unless interest + fee equal the whole payment). A payment on the statement day is not subtracted and makes it 'estimated' unless its principal is 0. No figure: "not known" (never derived from amount borrowed or EMI). The statement figure is not aged: its date is always shown.
- Loans total leaves out closed loans and loans on an existing tracked card with in_card_dues not false. It is not subtracted from money on hand. Debts the user enters both as an N10 record and as a loan are not detected.
- Cancelled (data/subscriptions.cancelPlan/resumePlan): is_active false plus cancelled_at, so reminders, set-asides and monthly/yearly cost stop; the row stays, so detection does not suggest it again. PlanState.chargedAgain: matching payment on a later day, not better explained by an active item; shown first in Every month. A different price repeating twice can still be found as a new item (as before).
- "Still using it?" (PlanState.stillUsing): active SUB items only, matched charges spanning 180+ days and still charging; per item every 180 days at most; after any answer nothing for 30 days.
- Reminders (PlanState.planReminders, NotificationService.refreshPlanReminders; ids trial-, loan-): trial 3 days before its end; loan 3 days before the next due day, one ahead, none past expected end or while its tracked EMI is active. Refreshed on app start, restore and Money edits.
- Not done: Today shows nothing for loans. PotMotion uses incomeEntries, so a loan received shows no coins (N18 says money that came in; lead to decide).

## N19: coin heap (2026-11-29)
- `potGeometry.PILE` is a fixed, seeded list of coin places. A level of 0-1 shows the coins whose rank (height, the sides slightly later) is within the level's threshold. Level 0 shows none, level 1 shows all. A coin shown at one level is shown at every higher level.
- The number of coins is decoration. It stands for no number of rupees or other money.
- Only coins near the top hop, and only while the drawn level is moving. Each coin is memoised, so buried coins are not drawn again from JavaScript.
- Twinkles use the native driver and stop when Today is covered or out of view, while coins play, or with reduce motion on.

## Card bill payment seen from the card (2026-11-30)
- `isCardCreditText`: a payment credited to a credit card, by wording. Refund, reversal, cashback, reward, salary, dispute and chargeback wordings are excluded.
- It marks new rows as transfers. `effectiveKind` also applies it to saved credits that have no transfer flag and no chosen kind, so old rows stop counting as income. A user's choice ('NOT' or a kind) still wins.
- A new bill receipt with no payee rule is named "Card bill payment" and is not put in the naming queue, so no "Who was this from?" notification.
- Shown without "+" and without the income colour; "Card bill paid" and "Card paid" replace "Received" and "Received in".
- Green is used only for money earned or given back. The Activity "Income" filter lists only what counts as income (no transfers, loans received or card credits; investment profit is included).

## N21: account matching (2026-11-30, services/AccountMatcher.js)
- Evidence: the endings the message names (3 to 6 digits, with their wording: account, debit card, credit card, card) and the bank named by the sender id or the text. Payment addresses (name@bank) are ignored. Longer bank names are read first.
- With an ending: it must match an account (account number or debit card) or card of the right kind. If several match, the named bank must single one out. A sender that names another listed bank rules a candidate out.
- Only the first account named is considered (a later one is usually the other side). A debit card also accepts the account named after it. For a bank debit paying a card bill, the bank account wins.
- A message naming an ending that is not set up stays unlinked, even if the bank has one account.
- With no ending: linked only when exactly one account or card of the named bank fits the wording.
- `transactions.link_source`: AUTO (the app; may change when accounts change) or USER (hand-picked; never changed). Links made before this version have no mark and are kept while their account exists.
- Cash accounts and entries without a bank message are never matched.

## Card receipt notices, replaces the earlier wording list (2026-12-01)
- `isCardReceiptNotice`: the text has a payment word, and one sentence (not a "pay your bill" footer) says it arrived (credited, received, posted, applied, thank you for payment) with the card as destination. "On/against your card" counts only when no shop ("at ...") is named. Refund, reversal, cashback, reward, salary, dispute, order, purchase, debit card, money debited and credits into an account are excluded.
- A parsed money-out row that is such a notice is read as money in. Saved money-out rows of this kind count as a payment on the card, not as spending.
- Any credit on a saved card, with no transfer flag and no chosen kind, counts as a transfer: never income. The user's chosen kind still wins.

## N22: payment notifications (Android, 1.6.0)

See `docs/notification-access.md`. A payment notification from a listed app is turned into a message (`notification: true`, sender = package) and goes through the same `planIngest` as an SMS; source `NOTIFICATION`. `DuplicateGuard.compareMessages` merges a notification with a bank text for the same amount within 3 minutes (`CROSS_SOURCE`, only when the payee does not contradict, and only once per pair); two notifications never merge without a shared reference. No server, no remote rules: the allowlist and rules are on the phone.

## N23: Voyage data (Phase 1)

Voyage shows the user's money as a boat at sea: the boat is net worth, a hole is a loan, the sea is this period's spending, the chest is the budget left. It is built on what the app already knows; only what it cannot know is new.

- **Reused, not duplicated:** loans (`loans`), the overall budget (`budgets`), the salary (Settings `salarySource`), bank balances and card dues (`netWorth` in `CardDues.js`).
- **New table `assets`** (schema v11): `type`, `label`, `value`, `updated_at`, `created_at`. Types: fixed/recurring deposit, mutual funds, shares, gold, provident fund or pension, home or land, vehicle, other. **Savings balances and cash count as assets too, but they are not rows of this table**: their value is the account balance in Banks and cards (cash pocket included), shown as the first rows of "What you own". Storing them again would count the same money twice.
- **Two optional loan columns:** `interest_rate` (yearly percent) and `started_at` (first EMI date). Old loans have them empty; nothing is guessed.
- **Settings (not DB):** `voyageGentle` (default on), `voyagePreviousTier`, `voyageIncome` (typed take-home, used when no salary has been seen), `voyageSetupDone`. They travel in a backup; the file cannot set anything else.
- **Backup/restore** includes `assets`; an older backup without it still restores. "Delete all data" empties it.
- **Validation** (`services/Assets.js`): a known type, a name of 1 to 40 letters, a finite value from 0 to 1e12. Refused before anything is written.
- **Onboarding (Android)** gained one step between SMS and history: the payment-notification disclosure with "Continue to settings" or "Not now". The alert permission is asked there too, so skipping SMS does not skip it.

### N23 Voyage state (Phase 2): `deriveVoyageState` in `services/Voyage.js`

Pure. The caller passes `now`, the loans (each with `owed` now), `accountsNet` (netWorth().total), `assetsTotal`, and for the sea `budget` and `spent`. In Phase 6 these come from `safeToSpend()` (budget = `spendable`, spent = `spendable - left`), so the sea and the pot agree. "Month" is the pay period, so `dayOfPeriod` and `daysInPeriod` replace the calendar month.

- **Net worth** = accounts net + manual assets - loans still owed. A loan paid through a card (`card_id`, not `in_card_dues: false`) is already inside that card's dues, so it is not taken off again, but its hole is still drawn.
- **Tier**: highest tier whose threshold is reached (thresholds 25K, 1L, 5L, 10L, 25L, 50L, 75L, 1Cr, 5Cr, 10Cr, through `scaled()`). Up at once; down only when net worth is below 90% of the held tier's threshold, then to the tier net worth earns. Negative is tier 0. The first call (no earlier tier) announces nothing.
- **Owed**: the lender's statement figure wins. Otherwise EMI * (1 - (1 + i)^-n) / i, with i = rate / 12 / 100 and n = months left (rounded up); with rate 0 or unknown, EMI * n. Flagged "estimated". No EMI or end date: unknown, counted as 0 and flagged.
- **Hole**: one per open loan (not closed, end date not passed). radius = clamp(3 + 34 * sqrt(EMI / income), 3, 20); income unknown with an EMI counts as the whole income. jetPressure = clamp(rate / 20, 0.15, 1), 0.5 when the rate is unknown. patchProgress = 1 - owed / borrowed when both are known, else the share of the tenure passed, else 0 ("not known"). Boards = floor(progress * 5) up to 4; a closed loan is sealed (5). Biggest leak first; three shown, the rest counted.
- **emiRatio** = EMIs / income; `leaksInCalm` when it reaches 1.
- **Sea**: used = spent / budget, pace = used / (day / days). 100% used or more: whirlpool; 90% or more: storm warning; else calm under pace 0.85, breezy under 1.05, else choppy. No budget: calm and `noBudget`. Gentle mode caps the visual at choppy and never sets `sinking`; `rawSea` keeps the real one.
- **Chest** = share of the budget left, 0 to 1.
- **Events**: tierUp, tierDown, loanClosed (an open loan in the saved summary that is no longer open), monthRollover (period key changed).
- **Salvage**: when the period changes and the previous one ended in a whirlpool, three days from the new period's start. The caller saves `summary` after each call and passes it back as `previous`; it carries `salvageUntil` so the three days survive restarts.

### N23 Voyage set-up (Phase 3): `VoyageSetup.js`, `data/voyage.js`, `components/voyage/`

Reached from Settings > Money > "Voyage set-up" (Today will offer it in Phase 6). Five steps, each skippable, nothing saved until Next:

1. **Household budget**: seven lines (rent, groceries, utilities, school or childcare, transport, medical, other), each mapped to an existing category. The total becomes the app's one overall budget, and each line a budget for its category. Saving again changes amounts, never adds copies. An existing overall budget is shown first and kept if the step is skipped.
2. **Take-home pay**: a typed amount, pre-filled with the salary the app has seen (one tap to use it). Stored as `voyageIncome`. Used by the voyage as: typed first, else the salary seen, else 0 (then the biggest leak is drawn, never a crash).
3. **Loans**: add by type (home, vehicle, personal, education, gold, other; **credit cards are not a loan type**, their dues come from Banks and cards). Only the type and the EMI are required. Rate, last EMI date, "still owed" and the original amount are optional; nothing is guessed. The form shows "about X, estimated" live.
4. **What you own**: savings and cash are the first rows, read from the account balances (tap to open Banks and cards); then the manual assets (add, change, remove).
5. **Your boat**: the tier, how many loans leak, net worth (private, marked "estimated" when any owed figure is), the next boat, and the gentle-mode switch. "Start the voyage" saves the voyage summary and marks the set-up done. The animated scene replaces the placeholder icon in Phase 4.

### N23 Voyage scene (Phase 4): `src/voyage/`, `components/voyage/VoyageScene.js`

The approved animated scene is shown **as is** in a sandboxed WebView (no network, no navigation, CSP `default-src 'none'`); React Native sends it a small config and only gets `ready` and `cheer` back. Full contract and the pixel proof: `docs/redesign/VOYAGE_SCENE.md`.

- **Config from the state** (`voyage/sceneConfig.js`, pure): tier as is; weather from the sea (calm, breezy, choppy, storm warning is `storm`, whirlpool is `whirl`); night from the phone's clock (19:00 to 04:59); up to three leaks `{ stage, size = (radius - 3) / 17, pressure = 0.4 + 0.6 * jetPressure }`; chest = coins; reduce-motion passes through (one still frame).
- **Screen readers** get one plain sentence (`sceneSummary`): the boat, the sea, how many loans are being patched, how full the chest is. Never amounts.
- **Pausing**: the scene stops when the app is not active, when the parent says `paused`, and when the page is hidden. If the WebView fails, a calm boat icon is shown instead; nothing crashes.
- **Developer playground** (debug builds only): Settings > Capture > "Voyage playground (developer)".
- **Reveal step** of the set-up now shows the real scene.

### N23 Voyage ceremonies, alerts and rescue (Phase 5)

- **Ceremonies** (`voyage/ceremony.js`, pure; scene side `Voyage.ceremony`): `ceremonyPlan(events, state, previous)` turns the state's events into an ordered list: loans paid off first (at most 3; each seals the hole it was, found from the saved summary's `loanIds`, a loan that was not one of the three drawn holes gets the banner only), then one boat change, then a banner for a new period. Loan paid off: Mistri nails the last plank, the hole is sealed and painted with a gold outline, confetti and a coin. New boat: the boat scales in with bunting, splash and fireworks. Smaller boat: **dry dock**, framed as a refit (the boat sits on a cradle while Mistri repaints it), never as a loss. Wording avoids lost, dropped, fell, failed. Haptics: success pattern for celebrations, a light tap for gentle moments (both respect the haptics setting).
- **Storm warning notification** (`voyage/alerts.js`, `services/VoyageAlerts.js`): once per period, when the real sea (before gentle mode) reaches 90% of the flexible money, only after the set-up is done and only if budget alerts are on. Text "Storm warning / 90% of this month's budget is used." (gentle mode: "Heads up / 90% of this period's budget is used."). Checked after every change (`afterChange`, `afterLiveCapture`), cheap exits first. Reaching 100% in one step with no warning before it sends no notification: the rescue sheet is the response.
- **Rescue** (`voyage/rescue.js`, `components/voyage/RescueSheet.js`): offered when the real sea is a whirlpool and the period was not dismissed. Three choices, amounts through `scaled()` and `formatMoney`: **Raise** (a tenth of the plan, never less than what is missing, rounded to a friendly step), **Cover the days left** (what is missing plus a small daily allowance, a quarter of an average planned day, never below `scaled(100)`), **Keep going** (nothing changes; hides the sheet for this period). Each shows what can be spent per day before and after. Raise and cover save the overall budget (a salary-based plan becomes a budget of the salary plus the raise) and do not hide the sheet, so if the new budget runs out too it is offered again. Never a dead end.
- **New period**: spending restarts from zero by itself; if the last period ended in a whirlpool the banner adds "You have a few days to dust off. Nothing is lost."

### N23 Voyage on Today (Phase 6): `screens/Today.js`, `components/voyage/VoyageSheet.js`, `useVoyageStage.js`

Today is now the voyage. The animated scene fills the screen with the date, the boat's name ("Superyacht · tier 9 of 10") and any message floating over it; everything else is in a sheet that pulls up from the bottom.

- **Sheet down (the peek):** the number ("safe to spend today", or "spent this month" with a "Set a budget" button when there is no budget or salary), the days left, the same line as before, "How this is worked out", then the chips (loans and how much is patched, payments to sort). A storm-warning card ("Heads up" in gentle mode) and, in a whirlpool, a "Choose how to carry on" card (opens the rescue sheet) appear here too.
- **Sheet up:** everything Today always had, unchanged: the voyage and bank set-up prompts, payment-notification prompt, payments to sort, iPhone paste, salary question, payday, recurring and due items, today's spends, reports; plus "Loans Mistri is patching" (each loan with how much is paid and its EMI).
- **`useVoyageStage`:** loads the voyage when the data changes, plays ceremonies for what changed (loan paid off, new boat, smaller boat, new period) one at a time with banners and haptics, then saves the voyage so nothing replays. Ceremonies only run after the set-up. The scene stops while a sheet or page covers it, on another tab, and when the app is in the background.
- The coin pot (`Pot`, `PotCoins`, `usePotMotion`) is no longer shown on Today; the files stay but are unused.
- Today's "Set up your voyage" prompt has "Later"; Settings > Money keeps the set-up.

### Money tab, streamlined (`screens/Money.js`)
- **Top:** one number, net worth = savings and cash (bank and wallet balances, cash, less card dues) + things you own - loans owed. It comes from the same figures as the voyage on Today (`loadVoyageState`), so the two always agree.
- **Two pages** (a segmented control): **Net worth** = Savings and cash, Things you own, Credit cards, Loans. **Plans** = Every month (EMIs and subscriptions), Budgets, Savings goals, Coming up, Owed to you, Money passing through.
- **Add** shows only what fits the open page. Net worth: savings or bank account, cash, something I own, a loan, a credit card, ATM withdrawal, banks and cards from messages. Plans: budget, savings goal, subscription.
- **Adjusting net worth:** tap an account to type its balance; tap a thing you own to change what it is worth (`AssetSheet`, the same sheet as the voyage set-up); tap a loan to update it.
- Nothing was removed: every section and form is still there, only regrouped.

### SIP, RD and pension top-ups on "Things you own" (schema v12)
- An asset can carry `monthly_amount`, `day_of_month`, optional `rate` and `value_as_of` (all optional, additive migration v11 -> v12).
- **Value now** = the value the user typed + one monthly amount for each due date after `value_as_of` (a short month uses its last day). With a yearly rate (deposits, provident fund) each month first grows the balance by rate/12. A SIP's market gain is not known, so only contributions count; the row is marked estimated. `Assets.currentValue()` is the one place this is worked out, and `totalAssets()` uses it, so the Money page, Today's boat and the set-up all agree.
- **Editing the value** restarts the count: saving stores the typed figure with `value_as_of = now`. The form opens with the grown value filled in and says how much of it was added since the last time, so typing the statement figure corrects any drift.
- **SIP/RD debits are not spending:** the payee matcher already files them as Investment (KindView), so they never reduce the safe-to-spend figure. The asset side is not linked to those payments: dates, not messages, drive the growth.
