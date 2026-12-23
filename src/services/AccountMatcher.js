// N21: which of the user's accounts or cards a bank message belongs to. Pure: plain objects in and
// out. It only answers when there is one clear candidate; otherwise the payment stays unlinked and
// the user can choose. It never guesses between two.

import { banksFor } from '../regions/banks'
import { getRegion } from '../regions'
import { isCardPaymentText } from './TransferDetector'

/** An account or card ending: at least this many digits must agree. */
export const MIN_DIGITS = 3
export const MAX_SUGGESTIONS = 8

// Words that identify no particular bank.
const GENERIC = new Set(['bank', 'banks', 'card', 'cards', 'credit', 'debit', 'savings', 'saving', 'current', 'account', 'acc', 'wallet', 'cash', 'salary', 'my', 'the', 'cc'])

const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim()
const compact = (s) => clean(s).replace(/ /g, '')
const usable = (word) => compact(word).length >= 3 && !GENERIC.has(clean(word))
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** "HDFC, Salary one" -> ['HDFC', 'Salary one'] */
export const splitList = (text) => String(text || '').split(',').map(s => s.trim()).filter(Boolean)

/** Every ending typed for an account or card, e.g. several debit cards: "1111, 2222". */
export const digitList = (text) => splitList(text).map(s => s.replace(/\D/g, '')).filter(s => s.length >= MIN_DIGITS)

const knownBanks = () => banksFor(getRegion().id)

const termsOfBank = (bank) => [bank.name, bank.short, ...bank.aliases].filter(usable)

/** The listed bank that a name, short name or alias refers to, or null. */
export const findBank = (text) => {
  const wanted = ` ${clean(text)} `
  const hits = []
  for (const bank of knownBanks()) {
    for (const term of termsOfBank(bank)) if (wanted.includes(` ${clean(term)} `)) hits.push({ bank, size: compact(term).length })
  }
  return hits.sort((a, b) => b.size - a.size)[0]?.bank || null
}

/** The words that identify this account's bank: what was typed, plus what is listed for that bank. */
export const bankTerms = (entity) => {
  const typed = [entity.bank, ...splitList(entity.aliases)]
  // Older accounts have only a name ("Kotak cc"); a listed bank inside it still counts.
  const listed = findBank([entity.bank, entity.aliases, entity.name].filter(Boolean).join(' '))
  return [...new Set([...typed, ...(listed ? termsOfBank(listed) : [])].filter(t => t && usable(t)))]
}

/**
 * Which of `terms` appear in a sender id or a message. Longer terms are looked for first and blanked,
 * so "Bank of India" is not found inside "State Bank of India".
 */
const found = (terms, text, isSender) => {
  const hits = new Set()
  let rest = isSender ? compact(text) : ` ${clean(text)} `
  for (const term of [...terms].sort((a, b) => compact(b).length - compact(a).length)) {
    const needle = isSender ? compact(term) : ` ${clean(term)} `
    // In running text "<name>bank" is the same word, and the name alone must be a whole word.
    const pattern = isSender ? escapeRe(needle) : `(?<= )${escapeRe(clean(term))}(?=(?:bank|card)? )`
    const re = new RegExp(pattern, 'g')
    if (re.test(rest)) {
      hits.add(clean(term))
      rest = rest.replace(new RegExp(pattern, 'g'), '|')
    }
  }
  return hits
}

// "VM-HDFCBK-S": the middle part is the sender; the two-letter prefix and the type suffix are not.
const senderCode = (sender) => String(sender || '').replace(/^[A-Za-z]{2}-/, '').replace(/-[A-Za-z]$/, '')

// A payment address (name@bank) names the other side's bank, not yours.
const withoutAddresses = (text) => String(text || '').replace(/\S+@\S+/g, ' ')

const MENTION = /(?<![a-z])(credit\s*card|debit\s*card|card|a\/c|acct|account|acc|ac)(?![a-z])\.?\s*(?:(?:no|number|num)(?![a-z])\.?\s*)?(?:(?:ending|ends)(?:\s+(?:with|in))?\s*)?[:#-]?\s*(?:(?:no)(?![a-z])\.?\s*)?(?:[x*•.]+[\s-]*)?(\d{3,18})(?![\d,]|\.\d)/gi
const BARE_MASK = /(?<![a-z])(?:from|in|to)\s+(?:[x*•]{2,})(\d{3,6})(?!\d)/gi

const kindOfWord = (word) => {
  const w = word.toLowerCase().replace(/\s+/g, '')
  if (w === 'creditcard') return 'creditcard'
  if (w === 'debitcard') return 'debitcard'
  return w === 'card' ? 'card' : 'account'
}

/** Every account or card ending a message names, in order: [{ kind, digits }]. */
export const digitMentions = (text) => {
  const body = String(text || '')
  const hits = []
  for (const m of body.matchAll(MENTION)) hits.push({ at: m.index, kind: kindOfWord(m[1]), digits: m[2] })
  for (const m of body.matchAll(BARE_MASK)) hits.push({ at: m.index, kind: 'any', digits: m[1] })
  return hits
    .sort((a, b) => a.at - b.at)
    .map(({ kind, digits }) => ({ kind, digits: digits.length > 6 ? digits.slice(-4) : digits }))
}

const endsAlike = (a, b) => !!a && !!b && Math.min(a.length, b.length) >= MIN_DIGITS && (a.endsWith(b) || b.endsWith(a))

const CREDIT_CARD_WORDS = /credit\s*card/i
const BANK_ACCOUNT_WORDS = /\ba\/c\b|\bacct?\b|\baccount\b|\bdebit\s*card\b|\bupi\b|\bneft\b|\bimps\b|\brtgs\b|\bnet\s*banking\b/i

/** A bank debit that pays a card bill: the money left the bank account, whatever card it names. */
const isBillFromBank = (row) => row.type === 'DEBIT' && isCardPaymentText(row.raw_text)

/** Accounts (never cash) and cards as one list of candidates, with whether the message names their bank. */
const candidatesFor = (row, accounts, cards) => {
  const list = [
    ...accounts.filter(a => a.type !== 'CASH').map(a => ({ isCard: false, entity: a, terms: bankTerms(a) })),
    ...cards.map(c => ({ isCard: true, entity: c, terms: bankTerms(c) })),
  ]
  const allTerms = [...new Set([...list.flatMap(c => c.terms), ...knownBanks().flatMap(termsOfBank)])]
  const fromSender = found(allTerms, senderCode(row.sms_sender), true)
  const fromText = found(allTerms, withoutAddresses(row.raw_text), false)
  // The listed banks the sender id itself names. A shop's sender id names none.
  const senderBanks = new Set(knownBanks().filter(b => termsOfBank(b).some(t => fromSender.has(clean(t)))).map(b => b.name))
  return list.map(c => {
    const hit = c.terms.some(t => fromSender.has(clean(t)) || fromText.has(clean(t)))
    const listed = findBank([c.entity.bank, c.entity.aliases, c.entity.name].filter(Boolean).join(' '))
    // A message sent by another bank cannot belong to this one, even if the digits agree.
    const conflict = !hit && senderBanks.size > 0 && !!listed && !senderBanks.has(listed.name)
    return { ...c, hit, conflict }
  })
}

const fits = (candidate, { kind, digits }) => {
  const e = candidate.entity
  const own = digitList(e.last4)
  const debit = digitList(e.card_digits)
  const any = (list) => list.some(d => endsAlike(d, digits))
  if (candidate.isCard) return (kind === 'creditcard' || kind === 'card' || kind === 'any') && any(own)
  if (kind === 'creditcard') return false
  if (kind === 'card') return any(debit)
  if (kind === 'debitcard') return any(debit) || any(own)
  return any(own)
}

const only = (list) => (list.length === 1 ? list[0] : null)

const linkOf = (candidate, why) => ({
  account_id: candidate.isCard ? null : candidate.entity.id,
  card_id: candidate.isCard ? candidate.entity.id : null,
  why,
})

/** The mentions that may be your own account, best first. */
const ownMentions = (row, mentions) => {
  if (!mentions.length) return []
  const typed = CREDIT_CARD_WORDS.test(row.raw_text || '')
  const list = mentions.map(m => (m.kind === 'card' && typed ? { ...m, kind: 'creditcard' } : m))
  const account = list.find(m => m.kind === 'account')
  if (isBillFromBank(row) && account) return [account]
  // The first one named is yours; a later one is usually the other side. A debit card is the one
  // exception: the account it draws on, named after it, is yours too.
  return list[0].kind === 'debitcard' && account ? [list[0], account] : [list[0]]
}

/**
 * row: { raw_text, sms_sender, type }. Returns { account_id, card_id, why: 'digits' | 'bank' } or null.
 * 'digits': the ending matched. 'bank': the message names no ending, and exactly one account of
 * the named bank can be meant.
 */
export const matchAccount = (row, accounts = [], cards = []) => {
  if (!row || !row.raw_text || (!accounts.length && !cards.length)) return null
  const candidates = candidatesFor(row, accounts, cards).filter(c => !c.conflict)
  const mentions = ownMentions(row, digitMentions(row.raw_text))

  if (mentions.length) {
    for (const mention of mentions) {
      const matching = candidates.filter(c => fits(c, mention))
      const chosen = only(matching) || only(matching.filter(c => c.hit))
      if (chosen) return linkOf(chosen, 'digits')
      if (matching.length) return null // two could be meant
    }
    return null // it names an account that is not set up: the bank name alone must not claim it
  }

  let pool = candidates.filter(c => c.hit)
  if (isBillFromBank(row)) {
    pool = BANK_ACCOUNT_WORDS.test(row.raw_text) ? pool.filter(c => !c.isCard) : []
  } else if (CREDIT_CARD_WORDS.test(row.raw_text)) {
    pool = pool.filter(c => c.isCard)
  } else if (BANK_ACCOUNT_WORDS.test(row.raw_text)) {
    pool = pool.filter(c => !c.isCard)
  }
  const chosen = only(pool)
  return chosen ? linkOf(chosen, 'bank') : null
}

/** The listed bank a stored message comes from: the sender first, then the text. */
const bankOfMessage = (row) => {
  const banks = knownBanks()
  const terms = banks.flatMap(termsOfBank)
  for (const hits of [found(terms, senderCode(row.sms_sender), true), found(terms, withoutAddresses(row.raw_text), false)]) {
    const bank = banks.find(b => termsOfBank(b).some(t => hits.has(clean(t))))
    if (bank) return bank
  }
  return null
}

/**
 * Accounts and cards that appear in saved bank messages but are not set up yet, most used first:
 * [{ key, kind: 'account' | 'card', bank, short, aliases, digits, count }]
 */
export const suggestAccounts = (txs, accounts = [], cards = []) => {
  const groups = new Map()
  for (const t of txs) {
    if (t.is_deleted || !t.raw_text || t.account_id || t.card_id || isBillFromBank(t)) continue
    if (matchAccount(t, accounts, cards)) continue
    const mention = ownMentions(t, digitMentions(t.raw_text))[0]
    if (!mention) continue
    // A plain "card" or a debit card could be either, so only clear cases are offered.
    const kind = mention.kind === 'creditcard' ? 'card' : mention.kind === 'account' ? 'account' : null
    if (!kind) continue
    const digits = mention.digits.slice(-4)
    // Already set up, even if this one message could not be linked to it.
    const own = kind === 'card' ? cards : accounts
    const bank = bankOfMessage(t)
    if (own.some(e => digitList(e.last4).some(d => endsAlike(d, digits)) && (!bank || !findBank([e.bank, e.aliases, e.name].filter(Boolean).join(' ')) || findBank([e.bank, e.aliases, e.name].filter(Boolean).join(' ')).name === bank.name))) continue
    const key = `${kind}|${bank ? bank.name : ''}|${digits}`
    const group = groups.get(key) || { key, kind, bank: bank ? bank.name : '', short: bank ? bank.short : '', aliases: bank ? bank.short : '', digits, count: 0 }
    group.count += 1
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)).slice(0, MAX_SUGGESTIONS)
}

/**
 * What should change on saved payments after accounts are added or edited: [{ id, account_id, card_id,
 * link_source }]. Only rows with no account, or linked by the app earlier, are touched. A choice the
 * user made (link_source 'USER'), and older links made before that was recorded, stay.
 */
export const planRelink = (txs, accounts, cards) => {
  const exists = new Set([...accounts, ...cards].map(e => e.id))
  const changes = []
  for (const t of txs) {
    if (t.is_deleted || !t.raw_text || t.link_source === 'USER') continue
    const linked = t.account_id || t.card_id
    if (linked && t.link_source !== 'AUTO' && exists.has(linked)) continue
    const match = matchAccount(t, accounts, cards)
    // Money borrowed is never on a card (see MoneyKind.kindsFor).
    if (match && match.card_id && t.kind === 'LOAN_IN') continue
    const next = { account_id: match ? match.account_id : null, card_id: match ? match.card_id : null }
    if (next.account_id === (t.account_id || null) && next.card_id === (t.card_id || null)) continue
    changes.push({ id: t.id, ...next, link_source: match ? 'AUTO' : null })
  }
  return changes
}
