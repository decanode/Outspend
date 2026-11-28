import { captureEntry, addEntry, describeEntry, safePreview, MAX_ENTRIES } from '../src/services/CaptureStatus'

const PAYMENT = 'Rs.10.00 debited from A/c XX0000 to TEST SHOP on 27-11-26. UPI Ref 100000000001'

describe('iPhone capture status', () => {
  test('says whether a payment was added or was already there', () => {
    expect(captureEntry(PAYMENT, { created: 1, merged: 0 }).outcome).toBe('ADDED')
    expect(captureEntry(PAYMENT, { created: 0, merged: 0 }).outcome).toBe('ALREADY')
  })

  test('shows what arrived when it is not a payment, such as only a sender name', () => {
    const entry = captureEntry('AX-TESTBK-S', { created: 0, merged: 0 })
    expect(entry.outcome).toBe('NOT_PAYMENT')
    expect(describeEntry(entry)).toContain('AX-TESTBK-S')
  })

  test('never keeps a one-time code', () => {
    const entry = captureEntry('123456 is your OTP for a payment of Rs 500. Do not share.', { created: 0, merged: 0 })
    expect(entry.preview).toBe('')
    expect(describeEntry(entry)).not.toContain('123456')
  })

  test('reports a failed save', () => {
    expect(captureEntry(PAYMENT, null, { error: true }).outcome).toBe('ERROR')
  })

  test('hides long numbers and keeps only the latest few', () => {
    expect(safePreview(PAYMENT)).not.toContain('100000000001')
    let log = []
    for (let i = 0; i < MAX_ENTRIES + 3; i++) log = addEntry(log, { at: i })
    expect(log).toHaveLength(MAX_ENTRIES)
    expect(log[0].at).toBe(MAX_ENTRIES + 2)
  })
})
