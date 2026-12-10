# Voyage scene (Phase 4): contract

The designed scene is `src/voyage/scene.source.html` (a copy of the approved `live2.html` sample). The app shows
**that same code** inside a sandboxed WebView, so what the user sees is exactly what was approved. Nothing is
redrawn or re-animated in React Native.

## Why a WebView

Re-writing about 900 lines of SVG drawing and per-frame animation as react-native-svg components would drift from
the approved look and run slowly on low-end phones. `react-native-webview` is the Expo-recommended WebView. The scene
loads from a string (`source={{ html }}`), has no network access (a CSP of `default-src 'none'`), cannot navigate,
and can read nothing from the phone. Everything the user's money data does is outside it: React Native sends it a
small config object and nothing comes back except taps.

## Files and owners

| File | Owner | What |
|---|---|---|
| `src/voyage/scene.source.html` | Agent SCENE | the approved scene, minus the sample chrome, plus the API below |
| `scripts/buildVoyageScene.mjs` | Agent SCENE | turns the source into `src/voyage/sceneHtml.js` (a string module) |
| `src/voyage/sceneHtml.js` | generated | never edited by hand |
| `src/voyage/sceneConfig.js` | Agent APP | pure: VoyageState to scene config; accessible summary text |
| `src/components/voyage/VoyageScene.js` | Agent APP | the WebView wrapper |
| `src/components/voyage/VoyagePlayground.js` | Agent APP | developer-only screen to try every state |
| `scripts/voyageCompare.mjs` | Agent CHECK | pixel comparison of two scene URLs |
| `__tests__/voyageScene.test.js` | Agent APP | tests for the pure parts and the HTML safety rules |

## The API inside the scene (`window.Voyage`)

```
Voyage.set(config)    // apply or replace; weather changes blend over about 1.5 s, tier/leaks/chest change at once
Voyage.pause(on)      // true stops the animation loop and keeps the last frame; false resumes
Voyage.cheer()        // the same as tapping the boat
```

`config`:

| key | type | meaning |
|---|---|---|
| `tier` | integer 0 to 10 | the boat (0 log raft ... 10 cruise liner) |
| `leaks` | array of up to 3 | `{ stage: 0..5, size: 0..1, pressure: 0..1 }`, biggest first |
| `coins` | number 0 to 1 | how full the treasure chest is |
| `weather` | `'calm' \| 'breezy' \| 'choppy' \| 'storm' \| 'whirl'` | the sea |
| `night` | boolean | night look for calm, breezy and choppy; storm and whirl keep their own look |
| `reduceMotion` | boolean | draw one still frame and stop the loop |

- `leaks[i].size`: 0.5 is the sample's size; the hole radius is `sampleRadius * (0.75 + 0.5 * size)`. Smaller below 0.5.
- `leaks[i].pressure`: how hard the jet sprays; omitted means the sample's own value for that leak (1, 0.78, 0.6).
- `leaks[i].stage`: boards nailed on, 0 to 4; 5 is sealed and painted (a closed loan).
- `breezy` is the midpoint of the `calm` and `choppy` presets (numbers averaged, colours mixed 50/50). It is the only
  new look; the other four are exactly as designed.
- Messages out, through `window.ReactNativeWebView.postMessage(JSON.stringify(m))`: `{ "type": "ready" }` once the
  first frame is drawn, `{ "type": "cheer" }` when the boat is tapped. Nothing else is ever sent.

## Test parameters (kept exactly as in the sample)

The page also reads `?tier=&leaks=&paid=&gold=&state=&freeze=` from its URL, with the sample's meaning
(`leaks` is a count, `paid` 0..1 sets the stage like the sample, `gold` 0..1, `state` one of calm, choppy, storm,
whirl, night, `freeze` seconds to simulate before drawing one still frame). With the same parameters the scene must
draw **pixel for pixel** the same frame as `live2.html`. This is how Phase 4 is proved.

## The only differences allowed from the sample

1. The sample's chrome is removed: the hint line, the phone frame, status bar, date and pill, the bottom sheet, the
   control panel, the sliders and buttons, the `@font-face` blocks.
2. The `<svg>` fills the whole page (`100vw` by `100vh`, `viewBox="0 0 372 826"`, `preserveAspectRatio="xMidYMid slice"`).
3. A strict CSP meta tag, no external references of any kind, no `eval`, no `fetch`, no `XMLHttpRequest`, no timers
   other than `requestAnimationFrame`.
4. The `window.Voyage` API, the two messages, and `breezy`.
5. Page-visibility handling: the loop stops when `document.hidden`.

**Everything else is forbidden to change**: the drawing, the colours, the animation maths, the order in which random
numbers are drawn, the particle behaviour, the timings. If a change looks needed, stop and report; do not make it.

## Ground rules for every agent

- Do not commit, push, install or uninstall anything. Edit only the files you own.
- No network calls of any kind, in code or in tests.
- Keep wording plain and non-shaming. No hard-coded currency or country in logic.
- Finish with a report of at most 200 words: what you changed, how you checked it, anything you are unsure of.
- If something in this contract is unclear, say so in the report instead of guessing.

## How "exactly the approved output" was proved

`node scripts/voyageCompare.mjs --cases=full --level=0` draws the approved sample (`live2.html`) and the app's scene page
with the same URL parameters in headless Chrome at 372 x 826, and compares every pixel. The sample's phone frame and
overlays are hidden and it is pinned to a whole-pixel position first (otherwise its half-pixel offset moves every thin
edge). The full set is 36 cases: all 11 boats, all 5 seas, the repair routine at 5 moments, 0 to 3 leaks, 5 chest
levels, 6 board stages.

Result: **35 of 36 cases are identical to the pixel at zero tolerance.** The one case that differs is the superyacht,
because its helipad letter is drawn as three small rectangles instead of a web-font "H" (the font is not available in
the app). Giving the original the same three rectangles makes that case identical too, so **36 of 36 match**. The
letter is the only visual difference from the approved sample.

Run it again after any edit to `scene.source.html`:
1. `node scripts/buildVoyageScene.mjs` (regenerates `src/voyage/sceneHtml.js`; a test fails if they drift),
2. `node scripts/voyageCompare.mjs --cases=full --level=0` (expect 1 failure only: tier 9, the letter).

## Known notes
- The scene stays hidden for a moment after it says "ready" so the default boat is never seen, then fades in.
- The same config is never sent twice (it would restart parts of the scene).
- `Voyage.cheer()` (used by the playground) does not send a message back; only a tap on the boat does.

---

# Phase 5 addendum: ceremonies, alerts and the rescue sheet

Binding for both agents, like the rest of this file.

## Scene: `Voyage.ceremony(name, opts)`

New API call. Three ceremonies, all built only from things already in the scene (same colours, same particles, same
Mistri poses, same boards, same chest): nothing new is drawn from outside the approved palette. **While no ceremony
runs, every frame must stay pixel-identical to before** (the full pixel check must still say 35 of 36 with only the
superyacht letter differing, or 36 of 36 against the letter-fixed copy).

| name | meaning | length | what happens |
|---|---|---|---|
| `sealed` | a loan was paid off | about 4.5 s | The config still has the leak `opts.leak` (index, default 0) at stage 4. Mistri works at it with the usual hammer pose; at about 1.5 s the final plank slides over the hole (the leak becomes stage 5, painted and sealed, with the existing gold outline pulse), gold sparkles burst from it, the water jet stops; from about 2 s Mistri cheers (existing cheer pose and confetti) and a coin pops from the chest. |
| `launch` | the boat moved up a tier | about 5 s | The new tier (`cfg.tier` already holds it) arrives: a soft gold-white glow, the new boat scales in from 60% to 100% with one small bounce, a ring of splash particles at the waterline, a short string of bunting (small triangles in the existing colours) along the top of the boat that fades out by 4 s, two or three of the existing firework bursts, Mistri cheers. |
| `dryDock` | the boat moved down a tier (framed gently, never as a loss) | about 7 s | The boat for the new tier is lifted about 18 px out of the water on a small wooden cradle (two trestles and a plank, the existing wood colours) while Mistri paints the hull with the brush prop (reuse the polish pose but with the brush), the sea is calm, a soft shimmer passes over the hull; then the boat settles back into the water. No dark colours, no rain, no sinking, nothing red. |

- `opts` may be missing; unknown names are ignored (and a `done` message is still sent so the app never waits forever).
- Only one ceremony runs at a time; a second call while one runs waits for it (a simple queue).
- With `reduceMotion` on (or `prefers-reduced-motion`), ceremonies are skipped: the `done` message is sent at once and
  the final state is shown.
- When it finishes the scene sends `{ "type": "done", "name": "<name>" }`. This is the only new message.
- URL test parameters (so ceremonies can be checked on a still frame): `?ceremony=<name>&cat=<seconds>` (and
  `&leak=<i>`): with `freeze` unused, the scene starts the ceremony at time 0 and simulates `cat` seconds in 1/60 s
  steps, then draws one frame. Other parameters keep their meaning.
- Visual brief: warm and celebratory, the same flat, friendly look as the rest of the scene; nothing stays on screen
  after the ceremony ends.

## App: events to ceremonies, alerts, rescue

- `src/voyage/ceremony.js` (pure): `ceremonyPlan(events, state)` turns `state.events` into an ordered list of
  `{ name: 'sealed' | 'launch' | 'dryDock', leak?, banner: { title, body }, haptic: 'celebrate' | 'soft' }`: loan
  closed first, then the boat change; at most 3 loan ceremonies and one boat ceremony per call; a month rollover adds
  a banner only (no scene ceremony). Wording: loan closed "Loan paid off" / "{lender} is paid off. Mistri sealed the
  leak for good." (no lender: "A loan is paid off. Mistri sealed the leak for good."); tier up "New boat: {name}" /
  "Your net worth has grown. Meet your {name}."; tier down "Time for a refit" / "Your boat is in dry dock for a refit,
  and now it is a {name}. It can sail up again." (never "lost", "dropped", "fell"); rollover "A fresh start" / "Spending
  starts again from zero." plus, when `state.salvage`, "Last period ran past the plan. You have a few days to dust off.
  Nothing is lost." `salvageText(state)` returns that salvage sentence or null.
- Haptics: add `celebrate()` (a success notification) and `soft()` (a light tap) to `src/services/Haptics.js`, both
  respecting the haptics setting and never throwing.
- Storm warning notification: pure `stormWarningDue({ state, settings, periodKey })` in `src/voyage/alerts.js` returns
  `{ due, key, title, body }`. Due only when: the set-up is done (`settings.voyageSetupDone`), budget alerts are on
  (`settings.alertsBudget !== false`), the real sea (`state.rawSea`) is `storm_warning`, and this period has not been
  notified (`settings.voyageStormNotified !== key`, key = the period key). Text: "Storm warning" / "90% of this
  month's budget is used." (gentle mode: "Heads up" / "90% of this period's budget is used."). `src/services/VoyageAlerts.js`
  `checkVoyageStorm()` loads the state, asks that function, sends it with `notifyAlert(title, body)` from
  NotificationService, then saves `voyageStormNotified`. Call it from `afterChange` and `afterLiveCapture` in
  `src/services/PostChange.js` right after `checkBudgets()`, wrapped like the others so it can never break them, and
  doing nothing at all until the set-up is done. Add `voyageStormNotified: null` to the settings defaults (not backed up).
- Rescue: pure `rescueOptions(pot)` in `src/voyage/rescue.js` (pot = the `safeToSpend` result) returns `null` when the
  pot is not available, otherwise `[{ id, title, detail, newBudget }]` for: `raise` ("Raise this month's budget",
  +10% of the basis, rounded to a friendly number with `scaled()`), `cover` ("Cover the days left": raise by the
  shortfall plus a small daily allowance for the days left, the allowance being a quarter of an average planned day and
  never less than `scaled(100)`), and `keep` ("Keep going as it is", no change). Each `detail` says plainly what
  happens ("Add X for the days left"; "X a day becomes Y a day"; "The next period starts fresh"). Basis: the overall
  budget if there is one, else the salary basis (`pot.inputs.basisAmount`); `newBudget` is the overall budget the app
  would save. `src/data/voyage.js` gets `applyRescue(option)` that saves the overall budget with `saveBudget` and
  calls `afterChange`; `keep` saves nothing but remembers the period (`voyageRescueSeen`) so it is not offered again
  that period. `shouldOfferRescue(state, settings)` (pure) is true when the real sea is `whirlpool` and the period has
  not been dismissed. `src/components/voyage/RescueSheet.js` is a `Sheet` with the three options as pressable rows;
  title "This period's budget is used up", line "Nothing is lost. Pick how to carry on, and change it any time."
  It never blocks the screen and has a close button.
- Scene wrapper: `VoyageScene` exposes `ceremony(name, opts)` through its ref, accepts the new `done` message (any
  object with `type: 'done'` and a string `name` is allowed; everything else is still ignored) and an `onDone(name)` prop.
- The playground (debug builds) gets buttons to trigger each ceremony and to open the rescue sheet with sample data;
  it shows the ceremony banner as a card above the scene.
