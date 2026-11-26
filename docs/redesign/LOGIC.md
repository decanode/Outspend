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
