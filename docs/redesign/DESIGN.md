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
