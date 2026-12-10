import { planIngest } from '../src/services/IngestPlanner'

const T0 = new Date(2027, 0, 5, 12, 0).getTime()
const MIN = 60000

const note = (title, text, at, pkg = 'com.phonepe.app') => ({ sender: pkg, body: `${title} ${text}`, timestamp: at, notification: true, via: 'NOTIFICATION' })
const sms = (body, at) => ({ sender: 'VM-HDFCBK', body, timestamp: at, via: 'LIVE' })

// Run messages one after another, like arrivals, keeping what was saved.
const arrive = (steps) => {
  let rows = []
  let n = 0
  const results = []
  for (const msg of steps) {
    const plan = planIngest([msg], { existing: rows })
    const made = plan.creates.map(d => ({ ...d, id: `row${n++}` }))
    const idOf = new Map(plan.creates.map((d, i) => [d.tempId, made[i].id]))
    made.forEach(d => { if (idOf.has(d.dup_of)) d.dup_of = idOf.get(d.dup_of) })
    for (const u of plan.updates) rows = rows.map(r => (r.id === u.id ? { ...r, ...u.patch } : r))
    rows = [...rows, ...made]
    results.push({ plan, made })
  }
  return { rows, results, shown: rows.filter(r => !r.is_deleted) }
}

describe('notification and SMS for one payment', () => {
  const payment = (at) => note('Paid ₹750', 'to Fresh Mart', at)
  const text = (at) => sms('Rs.750.00 debited from a/c XX1234 on 05-01-27 to VPA freshmart@okhdfc. UPI Ref 700112233445', at)

  test('notification first, then the SMS: one payment, source NOTIFICATION kept, SMS hidden as merged', () => {
    const { shown, rows } = arrive([payment(T0), text(T0 + 90 * 1000)])
    expect(shown).toHaveLength(1)
    expect(shown[0].source).toBe('NOTIFICATION')
    const hidden = rows.find(r => r.is_deleted)
    expect(hidden).toMatchObject({ source: 'SMS', dup_state: 'MERGED', dup_of: shown[0].id })
    expect(shown[0].last4).toBe('1234') // what only the text knew is kept
  })

  test('SMS first, then the notification: one payment', () => {
    const { shown, rows } = arrive([text(T0), payment(T0 + 60 * 1000)])
    expect(shown).toHaveLength(1)
    expect(shown[0].source).toBe('SMS')
    expect(rows.find(r => r.is_deleted)).toMatchObject({ source: 'NOTIFICATION', dup_state: 'MERGED' })
  })

  test('a notification and an SMS far apart are two payments', () => {
    const { shown } = arrive([payment(T0), text(T0 + 30 * MIN)])
    expect(shown).toHaveLength(2)
  })

  test('a different amount is never merged', () => {
    const { shown } = arrive([note('Paid ₹760', 'to Fresh Mart', T0), text(T0 + 30 * 1000)])
    expect(shown).toHaveLength(2)
  })
})

describe('two real payments that look alike', () => {
  test('two notifications, same amount and payee a few minutes apart: both counted, the second only flagged', () => {
    const { shown, rows } = arrive([note('Paid ₹20', 'to Chai Point', T0), note('Paid ₹20', 'to Chai Point', T0 + 2 * MIN)])
    expect(shown).toHaveLength(2)
    expect(rows.filter(r => r.dup_state === 'MERGED')).toHaveLength(0)
    expect(shown[1].dup_state).toBe('SUSPECT')
  })

  test('the same notification delivered twice is saved once', () => {
    const { shown, results } = arrive([note('Paid ₹20', 'to Chai Point', T0), note('Paid ₹20', 'to Chai Point', T0)])
    expect(shown).toHaveLength(1)
    expect(results[1].plan.skipped).toBe(1)
  })

  test('a second purchase after a notification-and-SMS pair is not swallowed by the pair', () => {
    const pay = (at) => note('Paid ₹750', 'to Fresh Mart', at)
    const text = (at) => sms('Rs.750.00 debited from a/c XX1234 on 05-01-27 to VPA freshmart@okhdfc. UPI Ref 700112233445', at)
    const { shown } = arrive([pay(T0), text(T0 + 30 * 1000), pay(T0 + 2 * MIN)])
    expect(shown).toHaveLength(2)
    expect(shown.some(r => r.dup_state === 'SUSPECT')).toBe(true)
  })

  test('a notification and an SMS with the same reference are one payment', () => {
    const withRef = note('Paid ₹750', 'to Fresh Mart UPI Ref 700112233445', T0)
    const { shown } = arrive([withRef, sms('Rs.750.00 debited from a/c XX1234 to VPA freshmart@okhdfc. UPI Ref 700112233445', T0 + 20 * MIN)])
    expect(shown).toHaveLength(1)
  })
})

describe('a hand-entered payment', () => {
  test('is matched by the notification for the same amount', () => {
    const manual = { id: 'm1', external_id: null, amount: 80, type: 'DEBIT', timestamp: T0 - 10 * MIN, source: 'MANUAL', merchant: 'Tea', is_deleted: false, raw_text: null }
    const plan = planIngest([note('Paid ₹80', 'to Tea Stall', T0)], { existing: [manual] })
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates[0]).toMatchObject({ id: 'm1', patch: { source: 'VERIFIED_NOTIFICATION' } })
  })
})
