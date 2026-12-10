# Central design file: Outspend "money pot" redesign

Single source of truth. Visual reference: `mockup.dc.html` (sample data; where it and this file differ, this file wins). Deviations go in the change log (last section).

## 1. Core idea
An automatic money diary that stays on the phone. Bank SMS -> parsed on device -> user names only unknowns -> spending, budgets, bills. No servers, no data sharing. Android first. Goal: all the power, far less effort, and fun.

## 2. Principles
- One main thing per screen. Mostly flat lists with hairline separators; boxes only for things that need action or stand apart.
- The pot is the one signature element. Keep the rest quiet.
- Advanced options sit behind "More", never removed. Sections with no data are hidden.
- Plain words, sentence case. No all caps, no emoji as icons, no "A · B · C" strings in new screens.
- Touch targets >= 48dp. Every swipe also has a button. Every icon-only control has `accessibilityLabel`.
- Text contrast >= 4.5:1 in both themes. Never rely on color alone (use sign or label).
- Respect "reduce motion". Support large font sizes (no fixed-height text boxes).

## 3. Theme tokens (light / dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| bg | #F8F9FD | #121129 | screen |
| surface | #FFFFFF | #1B1A38 | nav bar, sheets |
| ink | #17163B | #F2F1FF | text |
| mute | #575578 | #B4B1D8 | secondary text |
| primary / onPrimary | #3D32C8 / #FFFFFF | #B0A8FF / #17163B | main actions |
| hero / onHero | #3D32C8 / #FFFFFF | #2E2784 / #FFFFFF | pot header |
| gold / onGold | #FFB52E / #17163B | #FFC252 / #17163B | attention, fun |
| soft | #ECEBFA | #26244A | chips, fields |
| good | #00695F | #5EE0CC | income, matched |
| alert | #B8155A | #FF8FBA | over budget, delete, due |
| line | #E3E2F1 | #2F2D57 | separators |
| chart[6] | #3D32C8 #C77700 #B8155A #00897B #1769AA #77748F | #B0A8FF #FFC252 #FF8FBA #5EE0CC #7FC4FF #8D8AB5 | categories (extend for 9) |

Theme setting: System (default) / Light / Dark. Screens get colors from a theme hook; no hard-coded hex in screens or components.

- Fonts (bundled in the app, never loaded from the network): Baloo 2 Bold for titles and big numbers, Figtree 500/700 for the rest.
- Type sizes: 12, 14, 16, 20, 28, 44, 56. Spacing: 4, 8, 12, 16, 20, 24, 32. Radius: 12, 16, 20, 28, 40 (hero bottom).
- Icons: `@expo/vector-icons` (Ionicons), outline style.

## 4. Navigation
Bottom bar: **Today, Activity, Money** + a large square-rounded **add** button at the right. Active tab: pill behind icon. Settings: icon button on Today. Sort, Story, Add, Settings and details are full-screen modals or sheets, closable with Android Back. Deep links from today's code (account -> filtered Activity, notifications, capture link) keep working.

## 5. Screens
**5.1 Today** (mockup `isToday`): hero with date, settings button and the pot showing "safe to spend today"; fill level = share of spendable money left; one status line. Without a budget or salary: show spent this period and an invite to set a budget. Below: gold "N payments waiting for a name" (hidden if none) -> Sort; salary confirmation prompt when relevant; payday line when <= 10 days; today's spends with total; tap -> detail.

**5.2 Swipe to sort** (`isSort`): deck of `needs_review` payments: amount, mode, time, original message snippet; 3 likely category buttons plus more; "Name it and remember" (existing naming + rule logic); Skip (keeps for later); Dismiss (existing "not needed"); Undo. Swipe right = name, left = skip.

**5.3 Activity: List** (`isActivity`): List/Insights switch; search; one filter button opening a sheet with Type, Period, Category, Account, Tag, Show; active filters shown as removable chips; day groups with totals; row swipe = category / delete (also available in detail). Transfers dimmed and labelled.

**5.4 Activity: Insights** (`isInsights`): Week / Month-or-Pay-cycle picker with back/forward; total and change; stacked bar + category list; leak card; story button; "All charts" opens the full existing analysis (cash flow, projection vs budget, movers, day by day, patterns, small buys, top 10, 6/12-month trend, PDF report).

**5.5 Monthly story** (`isStory`): about 5 full-screen cards from real data (total vs last, biggest category, top merchant, best day / no-spend days, savings). Tap to advance, close button. Cards without data are skipped.

**5.6 Money** (`isMoney`): hero total ("money you have right now" = accounts + cash pocket - card dues); account, cash pocket and card rows (tap -> detail with adjust, edit, view transactions, card limit use); balance check status per account; budgets with amount left; goals; coming up (bills and subscriptions, incl. suggestions to track); owed to you with settle. One "add" menu for account, card, budget, goal, subscription. Long sections show 3 rows then "See all".

**5.7 Quick add** (`isAdd`): Spent/Received; large amount with number pad; "still safe today" preview; 4 likely categories + more; "Add name, date, account or tags" expands the rest; mic button (voice result prefills this screen for confirmation); save. Also used for edit (with fields expanded).

**5.8 Payment detail** (not in mockup): amount, name, category; main actions Edit, Category, Split; "More": transfer toggle, receipt, delete, source and original message.

**5.9 Settings** (not in mockup): grouped list with sub-pages: Capture (sync, history start, SMS status, last audit, skipped messages, merchant rules), Money (pay cycle, country, currency, number format), Appearance (theme, motion/haptics), Alerts, Privacy and security (app lock, privacy proof), Backup and export (backup, restore, CSV, JSON, group bill PDF), Delete all data (kept separate, double confirm).

**5.10 Onboarding, lock, paywall:** same steps and logic, new theme. Onboarding leads with the privacy promise.

## 6. New logic
| ID | Logic | Rules |
|---|---|---|
| N1 | Safe to spend today | (period budget cap, else expected salary) - spent in period - upcoming bills in period - planned goal savings, divided by days left incl. today; never below 0; period via `resolveMonthPeriod`. State which inputs were used. No basis -> null. |
| N2 | Pot level and mood | share of spendable left vs share of days left: on track / careful / over. Wording never shames. |
| N3 | No-spend days and streak | days with zero spend (per `spendEntries`), counted only from first captured day |
| N4 | Leak finder | small purchases (existing scaled threshold), repeated merchants, subscription price rises |
| N5 | Story data | pure builder returning cards |
| N6 | Cash pocket | ATM withdrawal = transfer into a cash account (not spending); cash payments spend from it; adjustable; never double count. Existing history: apply only through a reviewable, reversible rule. |
| N7 | Double-message guard | two different messages for one payment (same amount, direction, close time, compatible account/merchant) are merged or flagged for review; never silently drop a likely-real repeat purchase |
| N8 | Balance self-check | keep the balance stated in bank SMS; compare with app balance; show match or gap; user chooses to adjust |
| N9 | Card dues | outstanding = opening due + all card spend - payments/credits, not just this cycle |
| F1 | Voice stays on device | require on-device recognition; if unavailable, explain and offer typing. No cloud fallback. |
| F2 | Backup includes receipt photos | encrypted inside the backup; old backups still restore |
| F3 | Internet permission | investigate removal from release manifest; needs device + billing test (owner decision) |

Later (not in this round): "Can I afford this?", privacy proof page content beyond a simple summary, widget quick add.

## 7. Feature parity (old -> new home)
| Old | New |
|---|---|
| Home balance, month spend, budget line, payday | Money hero; Today pot and lines |
| Needs-attention cards, notification reply | Sort; notification unchanged |
| Salary candidate / salary-missing flow | Today |
| Home 7-day chart | Insights |
| Voice + manual FABs | Quick add |
| Ledger search, 6 filters, swipe, undo, paging | Activity list |
| All Analytics cards + PDF | Insights and "All charts" |
| Plan: budgets, goals, bills, owed, payday | Money (payday also on Today) |
| Accounts: reconcile, cards, subscriptions, suggestions, view transactions | Money |
| Transaction detail: edit, category + rule, split, transfer, receipt, delete | Detail |
| Settings (all rows), merchant rules, skipped messages, how-to-capture, region picker | Settings sub-pages |
| App lock, encrypted backup/restore, widget, alerts, reminders, paywall, onboarding restore | unchanged logic, new theme |

## 8. Change log (append only: date, task ID, what differs, why)
- 2026-11-26, T2: F2 photos over 15 MB (and beyond 5000) are left out of a backup and reported. F1 voice is off below Android 13, on iOS, and without an installed on-device language model.
- 2026-11-26, T1: temporary until T5-T9: Analytics and Settings open from two icon buttons above Today; Money is a Plan/Accounts switch; unmigrated screens stay dark in Light mode. Chart palette has 9 colors. Why: foundation lands before the screen rewrites.
- 2026-11-26, T4 (lead decision): N1 today's number is today's allowance minus all everyday spending today (bill payments excluded), not (money left) / days. While the salary is late the horizon is at least 7 days from today. N2 mood is never on track when today's number is 0.
- 2026-11-26, T3: N6 does not split a fee included in one withdrawal amount; N8 uses only balances in messages that are also payments; N9 shows an estimate until a due is stated. Why: do not guess money.
- 2026-11-26, T5: 5.1 adds a "How this is worked out" link (N1 inputs), notes for late salary and partial history, a temporary "All charts and reports" row (until T6 moves Analytics into Activity) and the voice button (until T8). 5.2 adds a name field under the card, a "Not needed, dismiss" button, and double-payment cards (keep both / count once / skip; swipe right does nothing on them). Why: keep existing behaviour and the wave 2 additions.
- 2026-11-26, T7: Money tab built (screens/Money.js, components/money/); screens/Accounts.js and Plan.js deleted. Differences: accounts and cards are never collapsed (they make up the total); no card "due 5 December" date (not stored), cards show estimate/stated and limit words; every goal is a gold card with a ring; one "Add" button in the hero. Parity (old -> new):
  - Accounts: net worth -> hero (netWorth()); account balance + Adjust -> row -> account sheet; Edit/Delete account -> account sheet > Edit or delete; View transactions -> account/card sheet; add account/card/subscription -> Add menu.
  - Cards: spend vs limit, bar, 80/95% levels -> card sheet (warning words also on the row); edit/delete -> card sheet > Edit or delete.
  - Subscriptions: suggestions Track/Dismiss -> Coming up; edit, pause/resume, delete -> tap a bill, or Coming up > All subscriptions (includes paused and later than 30 days).
  - Plan: payday -> Coming up first row; overall cap, daily allowance, category budgets, tap to edit/delete -> Budgets; add budget/goal -> Add menu; goals (edit, add/take out money, pace text) -> Savings goals; bills with date, due this week, 30-day total -> Coming up; owed + Settle -> Owed to you.
  - Old per-section empty hints -> hidden sections, one empty state, Add menu subtitles.
  - T3: cash pocket count/adjust (optional shortfall as spending), choose pocket, record ATM withdrawal, balance match/gap + use bank figure, card due set/estimate/missed payment, card opening due on add, unknown-source withdrawals, old ATM review and undo.
- 2026-11-26, T6: "All charts" also has a Last 7 days card; the filter sheet also opens "Hidden repeat messages"; the story has no back step; the old Analytics route forwards to Insights. Why: parity, T6 additions, Today still links to it.
- 2026-11-26, T9: Settings main list also shows the plan status; Privacy is its own page under "Privacy and security" and states that the internet permission is still declared (no "privacy proof" claim); Appearance has the theme only, no motion/haptics toggle. Why: only true statements and existing settings.
- 2026-11-26, T8: Quick add (5.7) and detail (5.8) built in the owned components. The mic is tap to start and stop (not hold). NOT yet wired: App.js does not pass `voice`/`cashChoices` or use saveNewEntry, the mic is still on Today, and the LegacyTheme wrappers remain (edit blocked by a permission check; see PROGRESS).
- 2026-11-26, T10: Appearance now also has a Vibration switch (default on); no motion toggle, the phone's reduce motion setting is followed.

### Round 2 (added 2026-11-26, owner approved all lead recommendations)

#### N11 Money kinds (what a movement is, separate from its category)
| Kind id | Examples | Totals |
|---|---|---|
| SPEND | purchases, bills | spending |
| INCOME | salary, interest, rent received | income |
| INVEST | SIP, shares, PPF, NPS, gold bought | not spending; shown as "invested" (money put in only, no current value). Money coming back from an investment is not spending refund and not income by default; user can change it |
| TRANSFER | own accounts, card bill payment | neither |
| CASH | ATM withdrawal | neither (cash pocket) |
| LOAN | EMI, loan repayment | spending, shown separately. Never also count card purchases already in spending |
| PASS | passing through (N10) | only the net difference once settled |
| REFUND | money back for a purchase | reduces spending |
A user's choice always wins and survives re-imports. Existing history is never rewritten automatically.

#### N12 Categories
Spending groups (ids): food (sub: delivery, dining, groceries), home, bills, transport, shopping, health, fun, travel, family (family and education), fees (insurance, fees and tax), care (personal care), gifts (gifts and donations), pets, other.
- Old stored values (Housing, Food & Dining, Transport, Entertainment, Shopping, Bills & Utilities, Healthcare, Other) keep working and map to the new groups for display, budgets, rules, filters, backup. No bulk rewrite without the user's preview.
- User can add and rename categories, and hide ones not wanted. Deleting a used custom category asks where its payments go.
- Pickers show 4 likely choices plus "More". Charts need distinct labelled colors in both themes.
- A payee (including a person) can be given a usual kind and category by the user ("family support", "my own account"), with an option to remember.

#### N13 India merchant list (bundled, offline, India region only)
Decision order: 1 user's rule/choice; 2 known UPI id or biller; 3 known brand name incl. bank-message spellings; 4 clear payment code or wording (SIP, EMI; a code that only shows automatic payment, such as NACH or ACH alone, is not enough); 5 unknown: ask.
Confidence: "sure" applies automatically; "suggest" is shown for confirmation; otherwise unknown.
No typo or fuzzy matching. Short or common words match only as whole words with context. A person's name never decides a purpose. A payment gateway name alone never decides a category. Mixed brands (Amazon, Paytm and similar) need another clue, else only suggest or ask. Swiggy, Zomato and Zepto are food.
Source of names: the owner's own preset file (Indian entries only) plus Indian additions. Updates arrive with app updates only.

#### N10 Money passing through
Problem: money borrowed, passed to a person, returned and repaid shows as spending and income.
- Record: title, person (optional), lender (any kind, free text; optionally a tracked card), optional return and repay dates, open or closed.
- Legs: BORROWED (in), LENT (out), RETURNED (in), REPAID (out); any number; either side may be absent. A leg is an existing payment or a hand-entered one (returns may have no SMS). Each leg has principal and extra (interest/fee); their sum may be less than the payment, the rest counts normally. A payment is never used beyond its amount.
- Totals: linked amounts stay out of spending, income, budgets, safe to spend, leaks, story, salary, subscription and unusual-spend logic. Balances and card dues still move.
- Interest netted per record: nothing counts while open; on close, extra received minus extra paid is income (positive) or spending (negative), dated at the last leg. The record always shows both.
- Person owes = lent - returned principal. You owe = borrowed - repaid principal. Closes when both are zero; can reopen. Only the user can write off what the person still owes (counts as spending, reversible); debt to the lender stays.
- Held for lender = max(0, you owe - person owes): shown on Money and not counted in "money you have right now". If the lender is a tracked card whose dues already hold the debt, never subtract twice.
- If the user records a repayment with no return recorded, ask "Has the money come back?". A later SMS or entry matching a hand-entered leg asks whether it is the same, so it is never counted twice.
- Nothing links without confirmation; the app only suggests. Unlink or delete restores payments exactly.
- Optional local reminders for both dates, cancelled once that side is settled.
- UI: payment detail > More > "Not my money"; Money section "Money passing through"; linked rows labelled in Activity; Today line only when a date is due within 7 days.
- No email reading. No use of OTP messages.
- 2026-11-26, T13: schema v6 as in LOGIC.md "T13". Built-in category values are names (ids via categoryId/categoryValue). CSV adds a Kind column; group bill leaves out non-spending debits; safe to spend takes invested money off a salary basis (D-T13-2). App.js loads categories at start.
- 2026-11-26, T15B: N10 logic and data built on schema v7 (LOGIC.md "T15B"). Netted interest and write-offs show as app-made rows labelled "Passing through". Screens are T17.
- 2026-11-26, T16: screens for N11-N13 built (LOGIC.md "T16"). The category picker shows all choices at once where there is no payment to rank them by (merchant rules, quick-add "More", Sort "More"). No new Activity filter by money kind.
- 2026-11-26, T17: N10 screens built (LOGIC.md "T17"). A swipe delete in Activity of a linked payment does not ask first; it explains in the Undo message. A linked payment's detail has "Open record".

### Round 3 (added 2026-11-26, owner: "Build it in the best possible way")

#### N14 One payment screen (replaces overview + More + Edit; fixes I-O-2; supersedes 5.8)
- One scrolling screen. Top: back, delete. Large amount (tap to correct), then how it was paid.
- Tappable rows with current value: Name, What was this?, Category, Paid from / Received in, Date, Split, Note and tags, Receipt; "Bank message" collapsed with Show. No Edit button, no More, no full edit form for stored payments.
- Each row opens only its own small editor; confirming saves at once with Undo. Same validation and rules as the old edit form.
- Rows show only when they apply (no spending category for transfer or cash; split only where allowed).
- "What was this?" lists the kinds allowed for the payment, one line of explanation each. It includes "Transfer to myself" (replaces the transfer toggle), "Not my money" (opens N10 linking) and "Cash withdrawal" where allowed.
- After a category or kind change, offer "use for all from <payee>?"; nothing is remembered without a Yes.
- Linked payments show what is still owed and "Open record"; risky changes explain and ask first. App-made N10 entries stay locked with a link to their record.
- Large text and small phones scroll; 48dp targets; labels; both themes. Sort and Quick add use the same kind and category choosers; Quick add keeps its Save button.
- Visual reference: owner's mockup page "One payment screen" (icon rows: round icon, grey label, bold value right, chevron).

#### N15 Income categories
- Shown when the kind is Income: Salary; Business revenue (sales, turnover, client payments); Profit; Freelance and fees; Interest and dividends; Rent received; Gifts and other income. User can add, rename and hide income categories. Income categories never appear in spending pickers, budgets or spending charts, and the reverse.
- Insights show income by category.
- Choosing Salary may ask "Is this your regular salary?"; only a Yes sets or changes the salary source for pay cycles. A bonus must not start a new cycle; if the current sender-only matching cannot guarantee that, fix it safely or report it.
- Investment money coming back: the user can say how much is the original money (not income, kind Investment) and how much is gain (income, category Profit).
- No separate business view. Business revenue counts as income like any other.
- 2026-11-26, T18: schema v8 (gain_amount). N15 "a bonus must not start a new cycle" holds once the bonus has a non-Salary income category, not before. The profit part is entered from the payment's detail ("Profit in this money"), not inside Quick add. The T18 build also lists income by category in Insights only, not in All charts.
- 2026-11-26, T19: N14 built. Parity, old (overview, More, Edit) -> new payment screen:
  - Overview: title = merchant -> Name row. Signed amount -> large amount. Category and food sub-type -> Category row. Date and time -> Date row. Foreign currency note, transfer or cash note -> under the amount. Edit button -> gone (rows below). Category button and "apply to all" -> Category row, then bar "Yes, use for all" -> sheet; earlier payments only with its switch. Split / Edit split and "Your share" -> Split row (also names who still owes). Merchant suggestion "Use this" -> same card. What was this? (all kinds, reset to automatic, remember for payee, earlier payments) -> its row; remember is now asked after saving. Passing-through amount note -> under the amount and in the kind sheet. Open record -> record card, now with what is still owed. Profit in this money -> row. Item and tags -> Note and tags row. Close -> Back.
  - More: Mark as transfer -> kind "Transfer to myself"; Not a transfer: count it -> choose Spending, Income or another kind. Not my money -> in the What was this? sheet. View, attach, replace receipt -> Receipt row (no photo: opens the camera; photo: sheet with thumbnail, View, Replace). Delete -> bin at top (same linked warning and parent Undo). Type, Source, Payment mode, account or card digits -> two lines under the amount (digits also on the Paid from row). Original message -> "Bank message" (voice: "What you said"), collapsed.
  - Edit form: amount (keypad) and Spent/Received (refund kept while Received) -> tap the amount. Name -> Name. Category picks and food sub-type -> Category. Date with Today/Yesterday, no future -> Date. Account, cash pocket and card chips -> Paid from / Received in / Taken from. Tags and item -> Note and tags. Saving marked the payment reviewed -> each editor does. Salary question -> still asked. Linked warning -> before the amount editor and delete.
  - App-made passing-through entries: same locked view (amount, date, source, note, record links), full screen.
  Differences: Undo bar stays until closed; no Undo after saving a payee rule, linking Not my money, or the first cash withdrawal that creates the Cash pocket. Category row hidden for transfers and cash; Split hidden for them unless already split. A cash withdrawal cannot be switched to Received in the amount editor (change What was this? first). A split payment cannot become Received, nor smaller than others' parts, until the split is changed. Kind labels are now "Transfer to myself" and "Cash withdrawal" everywhere. Rows put the value beside the label and wrap it below with large text. Quick add keeps its keypad, chooser components and Save button.

### Round 4 (added 2026-11-27, owner request)

#### N16 Subscriptions and EMIs, found automatically and easy to see (I-O-3)
- Detection is kept and extended. Two groups, shown apart: **EMIs and loan payments**, and **Subscriptions and regular bills**.
- Repeat detection as today (two or more similar charges about a month or a year apart). In addition, one charge with clear EMI wording (or effective kind LOAN with clear wording) is offered as a possible EMI after the first payment. An automatic-debit code alone (NACH, ACH) is never enough, and investments (SIP and similar), transfers, card bill payments, cash and passing-through money are never offered as either.
- Nothing is tracked without a tap: Track, Not recurring (dismiss, reversible), or change which group it belongs to. The user can also mark any payment as an EMI or subscription from its payment screen.
- Money tab: a prominent "Every month" section directly under the total: monthly cost of EMIs and of subscriptions (yearly ones shown per month, labelled), what is next and when, count of newly found items, full list with edit, pause, delete and reminders.
- Today: a compact card when new items are found (with count) or when one is due within 3 days. Hidden otherwise.
- With nothing found yet, Money still shows the section, saying how detection works, with a button to add one by hand.
- No loan balances, interest tracking or "Loan received" in this round.
- Safe to spend and upcoming bills must count each payment once.
- 2026-11-27, T20 (N16): "Coming up" keeps payday and 30-day bills; tracked and found items moved to "Every month", and the separate all-subscriptions sheet is gone (the list is inline). "Reminders" is the existing automatic 3-day reminder, shown per item (pause turns it off). "Marked not recurring" lists only dismissals that would still be detected today. Unnamed payments are not offered or markable until named.

### Round 5: iPhone brought up to the Android design (2026-11-27, owner request)
#### N17
- iPhone uses the same screens, design, categories, money logic and data model as Android.
- Capture on iPhone: Paste bank message (clipboard), share link, and the background App Intent queue, all from GitHub main, wired into the new screens. Paste sits on Today (and in Settings > Capture and onboarding); no old Home screen. Every shared or pasted message still goes through the same rules (matcher, duplicate guard, cash, transfers, passing-through safety). Shared or pasted captures are confirmed first as main does; background captures behave as main does.
- Android-only things (SMS inbox, widget) are hidden on iPhone with nothing broken or pointing to them.
- Voice stays off on iPhone unless on-device processing can be guaranteed; hide the mic there instead of showing one that fails.
- Every full-screen page and sheet can be closed on iPhone without an Android Back button; keyboards never cover fields; safe areas respected.
- Android behaviour must not change.
- 2026-11-27, I1-I3 (N17): background captures differ from main in one way: without a bank reference, the same wording again is counted (flagged if within 10 minutes, or already pasted within 2 hours) instead of dropped. iPhone onboarding has a Paste button on its last step. The share-sheet steps are no longer in "Add bank messages" (as in main); the link still works. outspend://capture?auto=1 still adds without asking, as in main (open, ISSUES I-I-4).
2026-11-27 N17: iPhone entry flow is the "Add to Outspend" shortcut (config SHORTCUT_URL): onboarding and help lead with "Get the shortcut"; Paste stays as the other way. Screen-by-screen steps pending the owner's screenshots.

### Round 6 (added 2026-11-28, owner: "complete all the changes for both OS")

#### N18 Pot coin animation (preview approved direction: salary day = 100%)
- 100% = what can be spent when the period starts (after setting aside bills and goals). Fill = money left / that; never above 100%. Show "X% of your pot left". With a budget and no salary, full at the start of the period. No saved budget or salary: no pot, no animation.
- The amount sits on a dark label inside the pot so it reads at any level.
- On opening or returning to the app: animate only changes since the pot was last seen: one combined coins-in (first) and one combined coins-out, about 2 seconds each, a small label with the amount. Never replay. Nothing on the very first view.
- Coins in: money that came in. If it does not raise what can be spent, a few coins and the label only; level and safe amount unchanged. Salary arriving gets the biggest version and fills the pot.
- Coins out: spending including EMIs. No animation for ATM withdrawals (cash spends animate when recorded), own-account transfers, investments, passing-through legs or app-made rows; netted interest/fee that changes totals does animate.
- More coins for larger amounts, with a cap. Tap skips. Off with reduce motion. No sound; one light vibration that follows the vibration setting. No new animation library. Must stay smooth on a mid-range Android phone.

#### N19 Loans (own borrowing; money lent or passed on stays in N10)
- "What was this?" on money received offers "Loan received": not income, not spending; balances still move.
- Money > Loans: lender, amount borrowed, EMI amount and due day, expected end; optionally linked to a tracked EMI and to a tracked card. Payments are linked only when the user confirms (suggestions allowed); early repayments and closing.
- What is still owed: from the figure the user enters from the lender's statement (with its date), reduced only by principal that is known. Never treat a whole EMI as principal. If the split is unknown say "estimated" or "not known". Interest and fees shown when known.
- Spending totals do not change because of a loan record (EMIs already count). Loan balances are shown separately, not subtracted from "money you have right now". A debt already inside a tracked card's due is never counted twice.
- Optional due reminders. Backup, restore (old backups still restore), delete all. Additive schema only.

#### N20 Subscriptions
- One list of subscriptions with monthly and yearly cost; "Mark cancelled" keeps history (it does not cancel with the company, and says so) and stops reminders and set-asides; optional free-trial end date with a reminder; an occasional dismissable "Still using it?" check.

#### Fixes
- Capture links never add without confirmation (auto/silent ignored); a link arriving while the app is locked must not be lost. The background App Intent queue is unchanged.
- I-T12-2 shop "thank you for payment" must not hide a purchase; I-T6-2 Today's "All charts and reports" opens All charts; I-T7-1 undo for Settle; I-T2-2 the daily background job must not require a network.
- 2026-11-28, T21 (N18): built as designed, with these points. Coins also play for payments arriving while Today is in view. The number inside the pot does not count up or down (it is always the live one; only the level and coins move). Late messages play only up to 3 days old; a bulk history import is silent. The wave slides only while the level moves. The pot no longer fills from empty when first shown. Not device-verified.
- 2026-11-28, T22 (N19, N20): built on schema v9 (LOGIC.md "T22"). Loans sit in their own Money section, above money owed to you. A loan and "Loan received" are independent (receiving one does not create a record). Card bill payments cannot be linked to a loan. Free-trial date is offered for subscriptions, not EMIs. "Still using it?" shows only in Money > Every month. Cancelled items are collapsed there except ones that charged again. Nothing added to Today.
2026-11-29 N18/5.1: the pot is always shown on Today. With no budget or salary it is empty and shows the amount spent this period, with the invite below. No coin animation in that state.

### Round 7 (added 2026-11-29, owner: "it would look good without dark blue text background", "it would look better if it looks like coins")
- 2026-11-29, N19: the Today pot is a glass pot holding a heap of gold coins (replaces the liquid wave). The dark box behind the amount is gone: the amount stays inside the pot as white writing with a thin indigo edge (owner chose this over an amount below the pot). Levels, amounts and when coins play are unchanged (N18).
- Coins carry the home currency symbol when it is a single character. Coin colours are the same in light and dark (`coinColors` in `theme/tokens.js`).
- Money in: top coins hop while the heap grows, the pot gives a little, flying coins leave a faint trail, glints at the end. Money out: the pot rocks, the heap gets lower. At rest: up to three coins twinkle while Today is in view. Reduce motion turns all of it off.

### Round 8 (added 2026-11-30, owner request): the app works out which account a payment used
- N21: after setup, Today asks first to set up banks and cards (dismissable with "Later"). The "Banks and cards" page is also under Money, Add, "Banks and cards from messages".
- For a bank account: bank name, short names, account number endings, optional debit card endings, optional balance. For a credit card: bank name, short names, card ending, optional limit and amount owed.
- Endings and banks seen in saved messages are offered for one-tap prefill. Nothing is added until the user saves.
- Saved messages are linked when accounts are added or edited; new messages are linked as they arrive.
- Money shows, under each account and card, what was spent, the income and the number of payments in the current pay cycle or month, and how many payments have no account.
- A blank balance is "not set": the account is left out of "money you have" until a balance is typed. A card limit is optional.
- The bank list lives in `src/regions/banks.js` (India). Other countries type the bank name. Everything runs on the phone.
