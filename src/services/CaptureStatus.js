// What happened to the last messages the iPhone automation handed over. Without this, a message the app
// cannot read disappears without a trace. Pure: no native or DB imports.
import { previewSharedText } from './SharedCapture'

export const MAX_ENTRIES = 5
const PREVIEW_LENGTH = 120

/** A short copy for the screen. Long numbers (accounts, references, phones) are hidden. */
export const safePreview = (text) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim().replace(/\d{5,}/g, '•••')
  return t.length > PREVIEW_LENGTH ? `${t.slice(0, PREVIEW_LENGTH)}…` : t
}

/**
 * result: what handleSharedText returned. A one-time code is never kept, not even in part.
 * @returns {{ at: number, outcome: 'ADDED'|'ALREADY'|'NOT_PAYMENT'|'ERROR', reason: string|null, preview: string }}
 */
export const captureEntry = (text, result, { at = Date.now(), error = false } = {}) => {
  const seen = previewSharedText(text, at)
  const reason = seen.ok ? null : seen.reason
  let outcome = 'ALREADY'
  if (error) outcome = 'ERROR'
  else if (result && (result.created || result.merged)) outcome = 'ADDED'
  else if (!seen.ok) outcome = 'NOT_PAYMENT'
  return { at, outcome, reason, preview: reason === 'otp' ? '' : safePreview(text) }
}

export const addEntry = (log, entry) => [entry, ...(log || [])].slice(0, MAX_ENTRIES)

const OUTCOMES = {
  ADDED: 'Added.',
  ALREADY: 'Already in Outspend (or you deleted it earlier).',
  NOT_PAYMENT: 'Not read as a payment.',
  ERROR: 'Could not be saved. It will be tried again.',
}

export const describeEntry = (entry) =>
  entry ? `${OUTCOMES[entry.outcome]}${entry.preview ? `\n\nReceived: "${entry.preview}"` : ''}` : ''

export const NOTHING_RECEIVED = 'No message from the automation has reached Outspend.'
