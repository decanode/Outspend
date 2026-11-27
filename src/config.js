// Release switches. Flip enforcePaywall to true for the production build once the
// Play Console subscription product exists.
export const FEATURES = {
  enforcePaywall: false,
}

// iPhone: link that installs the owner's "Add to Outspend" Shortcut. Its three steps (checked 2026-11-27):
// Base64-encode the text it is given, build outspend://capture?text=..., open that link. It sends nothing
// anywhere, and the app asks before adding. If the Shortcut is re-shared, check its steps again.
// Null hides the buttons that install it.
export const SHORTCUT_URL = 'https://www.icloud.com/shortcuts/63673d36cb554210a0df893722364372'
