// T23: capture links always ask, links wait for unlock, shop "thank you" receipts stay spending,
// exact undo for Settle, and the All charts link. All data here is made up.

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'ios' } }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn() }))
jest.mock('../src/services/SmsIngest', () => ({ handleSharedText: jest.fn(async () => ({ created: 1, merged: 0, needsReview: [] })) }))

import { Alert } from 'react-native'
import { offerToAdd } from '../src/components/captureFlow'
import { handleSharedText } from '../src/services/SmsIngest'
import { parseCaptureUrl } from '../src/services/SharedCapture'
import { createLinkInbox, MAX_WAITING_LINKS } from '../src/services/CaptureLinkInbox'
import { looksLikeTransfer } from '../src/services/TransferDetector'
import { planIngest } from '../src/services/IngestPlanner'
import { insightsLinkParams, chartsLinkToken } from '../src/services/ActivityView'
import { createTransaction, wipeAllData } from '../src/data/transactions'
import { setSplits, settlePerson, settleSplit, undoSettle, clearSplits, fetchSplitsFor } from '../src/data/splits'

const BODY = 'Rs.250.00 debited from A/c XX1234 to SWIGGY on 12-10-26 UPI Ref 628374655'
const link = (text, extra = '') => `outspend://capture?${extra}text=${encodeURIComponent(text)}`

describe('capture links never add without confirmation', () => {
  beforeEach(() => jest.clearAllMocks())

  test.each(['auto=1&', 'silent=1&', 'silent=true&', 'auto=true&'])('%s is ignored: the user is asked', async (extra) => {
    const inbox = createLinkInbox(parseCaptureUrl, offerToAdd)
    inbox.setOpen(true)
    inbox.receive(link(BODY, extra))
    expect(Alert.alert).toHaveBeenCalledWith('Add this transaction?', expect.any(String), expect.any(Array))
    expect(handleSharedText).not.toHaveBeenCalled()
  })

  test('even a caller passing options cannot skip the question', async () => {
    await offerToAdd(BODY, { auto: true })
    expect(handleSharedText).not.toHaveBeenCalled()
  })

  test('nothing is saved on Cancel; Add saves once', async () => {
    await offerToAdd(BODY)
    const [cancel, add] = Alert.alert.mock.calls[0][2]
    expect(cancel.onPress).toBeUndefined()
    expect(handleSharedText).not.toHaveBeenCalled()
    await add.onPress()
    expect(handleSharedText).toHaveBeenCalledTimes(1)
  })
})

describe('links wait for the app to be unlocked', () => {
  const make = () => {
    const offer = jest.fn()
    return { offer, inbox: createLinkInbox(parseCaptureUrl, offer) }
  }

  test('held while closed (cold start or lock), shown once after unlock', () => {
    const { offer, inbox } = make()
    inbox.receive(link(BODY))
    expect(offer).not.toHaveBeenCalled()
    inbox.setOpen(true)
    inbox.setOpen(false)
    inbox.setOpen(true)
    expect(offer.mock.calls).toEqual([[BODY]])
  })

  test('closing again holds new links; the same waiting link is kept once', () => {
    const { offer, inbox } = make()
    inbox.setOpen(true)
    inbox.setOpen(false)
    inbox.receive(link(BODY))
    inbox.receive(link(BODY))
    expect(offer).not.toHaveBeenCalled()
    inbox.setOpen(true)
    expect(offer).toHaveBeenCalledTimes(1)
  })

  test('other links are dropped and the number waiting is limited', () => {
    const { offer, inbox } = make()
    inbox.receive('outspend://other?text=hello')
    for (let i = 0; i < MAX_WAITING_LINKS + 3; i++) inbox.receive(link(`message ${i}`))
    inbox.setOpen(true)
    expect(offer).toHaveBeenCalledTimes(MAX_WAITING_LINKS)
    expect(offer).toHaveBeenLastCalledWith(`message ${MAX_WAITING_LINKS + 2}`)
  })
})

describe('"thank you for your payment" (I-T12-2)', () => {
  test.each([
    'Thank you for payment of Rs.250 at SAMPLE CAFE',
    'Rs.499 debited from A/c XX1234 to DEMO MART. Thank you for your payment',
    'Thank you for your payment of Rs.599 using your HDFC Credit Card XX1234',
    'Thank you for your payment of Rs.599 on your Credit Card XX1234 at DEMO STORE',
    'Thank you for your payment by card to DEMO STORE',
    'Thank you for your payment of Rs 300 towards your gift card',
    'DEMO SHOP: thank you for your payment of $12.50',
    'Thank you for your payment of Rs.900 to DEMO FUELS. To pay bills add this to your card',
  ])('purchase stays spending: %s', (text) => expect(looksLikeTransfer(text)).toBe(false))

  test.each([
    'Thank you for your payment of Rs.5,000 towards your HDFC Credit Card XX1234',
    'Thank you for your payment of $200.00 to your Chase card ending 1234',
    'Thank you for your payment of Rs.5,000 on your SBI Credit Card',
    'Thank you for your payment of Rs.5,000 on your SBI Card XX8899',
    'Thank you for your payment. Rs.5,000 has been credited to your card XX99',
    'Payment of Rs 2000 received on your SBI Card. Thank you for your payment',
    'Thank you for your payment. Your credit card bill is settled',
  ])('card bill stays a transfer: %s', (text) => expect(looksLikeTransfer(text)).toBe(true))

  test('stored payments are never re-judged', () => {
    const t = Date.UTC(2026, 9, 1)
    const existing = [{ id: 'old', type: 'DEBIT', amount: 250, timestamp: t, source: 'SMS', merchant: 'Demo Cafe', transfer: 'AUTO', external_id: 'x' }]
    const plan = planIngest([{ sender: 'VM-HDFCBK', body: 'Rs.250 debited at DEMO CAFE. Thank you for your payment', timestamp: t + 5 * 86400000 }], { existing })
    expect(plan.creates[0].transfer).toBeNull()
    expect(plan.updates).toEqual([])
  })
})

describe('undo for Settle (I-T7-1)', () => {
  beforeEach(async () => { await wipeAllData() })
  const dinner = () => createTransaction({ amount: 900, merchant: 'Demo Dinner', type: 'DEBIT', timestamp: Date.now() })
  const state = async (tx) => (await fetchSplitsFor(tx.id))
    .map(s => [s.person, !!s.is_settled, s.settled_at || null]).sort()

  test('puts back exactly what was open, and nothing else', async () => {
    const a = await dinner()
    const b = await dinner()
    await setSplits(a, [{ person: 'Asha', amount: 200 }, { person: 'Ravi', amount: 200 }])
    await setSplits(b, [{ person: 'asha', amount: 100 }])
    const earlier = await createTransaction({ amount: 500, merchant: 'Demo Lunch', type: 'DEBIT', timestamp: Date.now() })
    await setSplits(earlier, [{ person: 'Asha', amount: 50 }])
    await settleSplit((await fetchSplitsFor(earlier.id))[0])
    const before = [await state(a), await state(b), await state(earlier)]
    const share = a.my_share

    const record = await settlePerson('Asha')
    expect(record.before).toHaveLength(2)
    expect(await undoSettle(record)).toBe(2)
    expect([await state(a), await state(b), await state(earlier)]).toEqual(before)
    expect(a.my_share).toBe(share)
    expect(await undoSettle(record)).toBe(0) // twice does nothing
  })

  test('a split cleared after settling is not brought back', async () => {
    const a = await dinner()
    await setSplits(a, [{ person: 'Asha', amount: 200 }])
    const record = await settlePerson('Asha')
    await clearSplits(a)
    expect(await undoSettle(record)).toBe(0)
    expect(await fetchSplitsFor(a.id)).toHaveLength(0)
  })

  test('nothing open: undo changes nothing', async () => {
    expect(await undoSettle(await settlePerson('Nobody'))).toBe(0)
  })
})

describe('All charts link (I-T6-2)', () => {
  test('only a link asking for charts opens them', () => {
    expect(insightsLinkParams({ charts: true }, '7')).toEqual({ view: 'insights', token: '7', charts: true })
    expect(insightsLinkParams(undefined, '8')).toEqual({ view: 'insights', token: '8', charts: false })
  })
  test('they stop being forced once the user picks a view, and never for other links', () => {
    expect(chartsLinkToken({ charts: true, token: '7' }, null)).toBe('7')
    expect(chartsLinkToken({ charts: true, token: '7' }, '7')).toBeNull()
    expect(chartsLinkToken({ charts: false, token: '8' }, null)).toBeNull()
    expect(chartsLinkToken({ accountId: 'a', token: '9' }, null)).toBeNull()
    expect(chartsLinkToken({}, null)).toBeNull()
  })
})
