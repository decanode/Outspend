# Notification access (Android)

Added in 1.6.0. Reads payment notifications from a short list of apps, so small UPI and card payments that banks no longer send a text for are still recorded. Android only. iPhone is untouched.

## What was built, and how it differs from the original brief

The brief assumed Capacitor + Supabase. Outspend is Expo / React Native with WatermelonDB, and its core rule is that **everything stays on the phone**. So:

| Brief | What was done |
|---|---|
| Capacitor plugin | A React Native native module (`NotificationModule.kt`) in the existing `SmsPackage` |
| Allowlist overridable from Supabase | Defaults in code; the app can save a different list on the phone (`setAllowlist`). **Never fetched from a server** |
| Parser rules updated from the server | Rules are a bundled JSON file (`src/regions/india/notificationRules.json`); updating them needs an app release |
| Sync to Supabase | None. The saved payment is a normal local row |
| "Keep a list of sources on the record" | No schema change. The kept payment has `source`; a copy merged into it stays as a hidden row (`dup_state = MERGED`, `dup_of`) with its own source |
| TypeScript parser | Plain JS, like the rest of the app (pure, in `src/services/`) |

## Files

- Listed apps: Google Pay, PhonePe, Paytm, BHIM, five bank apps, and CRED, Airtel Thanks, Amazon (Amazon Pay), MobiKwik, Freecharge. The last five send offers and orders too, so the phone keeps their notifications only when the words read like a payment (an amount plus a payment word). **WhatsApp is deliberately not listed**: it is a chat app, so reading it is out of proportion for Play review and would catch friends' messages that merely mention money. Add it only if you accept that.
- Native: `NotificationCaptureService.kt` (the listener), `NotificationQueue.kt` (durable file queue), `NotificationAllowlist.kt`, `NotificationHeadlessTaskService.kt`, `NotificationModule.kt`; manifest service entry.
- JS: `src/native/NotificationCapture.js`, `src/services/NotificationParser.js`, `NotificationIngest.js`, `NotificationAccess.js`, `NotificationHeadlessTask.js`, `src/components/notifications/*`, `src/screens/NotificationDebug.js`.
- Reused, not duplicated: `RegexEngine.analyzeSms` (reads the amount, direction, payee, reference), `IngestPlanner.planIngest`, `DuplicateGuard`, `TransactionManager.ingestMessages`. There is one pipeline: a notification becomes a message with `notification: true` and goes through the same planner as an SMS.

## How it works

1. The listener gets every notification the system posts. The **first check is the package name**: an app not on the list is dropped before anything is read.
2. Ongoing and group-summary notifications are skipped. Title, text, big text, post time and package are appended to a private file queue (`filesDir/notification-capture/queue.jsonl`).
3. The service starts the JS task `NotificationCapturedTask` (works with the app closed). If Android refuses the background start, the queue simply waits: JS also drains it on launch and on resume.
4. JS drains the queue into batches, parses each line, drops non-payments (requests, reminders, offers, failed or pending payments, codes) and saves the rest through the normal ingest path. A batch file is deleted only after it is saved, so a failure loses nothing. Saving is idempotent (stable `external_id`).
5. Listener health: on resume the app asks Android to rebind the listener (`requestRebind`), and Today and Settings show a prompt if access is off.

No foreground service and no polling. No network code in any of these files.

## Duplicates (`DuplicateGuard`)

- Same reference number: one payment (as for SMS).
- A notification and a bank text, same amount and direction, within 3 minutes, payee not contradicting: one payment (`CROSS_SOURCE`). The first one stays; the second is hidden and fills in what only it knew (account digits, payee).
- Once such a pair exists, a third copy is **not** merged with it: it is counted and flagged.
- Two notifications (or two texts) with the same amount and payee are never merged without a reference: they may be two purchases. The second is counted and flagged for review.
- The very same notification delivered twice has the same id and is saved once.
- A hand-entered payment for the same amount within 2 hours is upgraded to `VERIFIED_NOTIFICATION`, as it is for SMS.

## Privacy

- Parsed on the phone. Nothing is uploaded.
- Raw notification text is never logged (the native code logs fixed messages only). It is kept in the private queue until saved, then on the payment row (as the SMS body is) and in the Skipped list if it mentions money but could not be read.
- The raw "debug log" exists only in a debuggable build (`FLAG_DEBUGGABLE`); a release build returns an empty list. It is shown only on the developer screen (Settings > Capture > Notification samples, debug builds only).
- "Delete all data" empties the queue and the debug log.

## Play Store declaration notes

**Permission:** `BIND_NOTIFICATION_LISTENER_SERVICE` (the user switches it on in system settings; it is not a runtime permission).

**What we access:** Notifications posted by a fixed list of payment apps (Google Pay, PhonePe, Paytm, BHIM and some bank apps). Notifications from every other app are ignored immediately and never read.

**Why:** Banks no longer send SMS for small payments. The app's core purpose, recording the user's spending automatically, needs these notifications. There is no alternative way to see those payments.

**Where it goes:** Processed on the device. Not shared, sold, or sent off the device.

**In-app disclosure (shown before the settings page opens):**

> Catch small payments that no longer get a text.
> Some banks have stopped sending a text for small payments. Your payment apps still show a notification for each one. Outspend can read those, so the payment is still recorded.
> **What it reads.** Only the payment notifications of these apps: (the list). A notification from any other app is ignored the moment it arrives. It is never read or kept.
> **Where it goes.** Everything is worked out on this phone. Nothing is sent anywhere. Outspend keeps the payment (amount, who, when) and the notification text on this phone only, the same as it does for a bank text. Notifications that are not payments, such as offers, reminders, requests and codes, are dropped.
> **Your choice.** You can turn this off at any time in your phone's notification access settings, or from Settings in Outspend. Without it, Outspend still works with bank texts and with payments you add yourself.

Also update the Data safety form: notification content (financial info) is collected, processed on device only, not shared; and the privacy policy page on the website should mention it.

## Open items (need you)

1. **Bank app package names** are best guesses, marked `verify` in `NotificationAllowlist.kt` and the rules JSON: HDFC `com.snapwork.hdfc`, ICICI `com.csam.icici.bank.imobile`, SBI `com.sbi.lotusintouch` / `com.sbi.SBIFreedomPlus`, Axis `com.axis.mobile`, Kotak `com.msf.kbank.mobile`. Check each with `adb shell pm list packages | grep <name>`.
2. **Real notification samples.** `__tests__/fixtures/notifications/placeholder-formats.json` is INVENTED wording. Collect real samples with the developer screen and add them as new files in that folder (same shape; the test reads every `.json` there). Per-app rules go in `notificationRules.json` (`packages.<name>.ignore` / `merchant`).
3. Whether to show the Play Console the wording above as-is, and to update the Data safety answers and the website privacy page.
4. Whether to add more apps (CRED, Amazon Pay, MobiKwik, other banks).

## Manual test checklist (real device)

1. Install the build. Open Outspend. Today shows "Catch small payments"; tap **See how** and read the disclosure.
2. Tap **Continue to settings**, switch Outspend on. Return to the app: the Today card is gone and Settings > Capture > Payment notifications says On.
3. Make a small UPI payment (about 10) in a listed app. The notification appears; Outspend records it (check Activity; source reads "Auto: notification").
4. **Kill the app** (swipe it away) and make another small payment. Open Outspend: it is there.
5. If the bank also texts (a larger payment), confirm there is **one** payment, not two.
6. Make two identical small payments a minute apart: both appear, the second flagged as a possible double.
7. Switch the access off in system settings, return to the app: the Today prompt reads "Payment notifications are off". "Later" hides it for a week.
8. Pay with a failed or pending UPI payment and check nothing is added.
9. Debug build only: Settings > Capture > Notification samples shows the raw notifications and what the parser makes of each.
