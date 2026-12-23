import { analyzeSms } from '../src/services/RegexEngine'
import { compareMessages } from '../src/services/DuplicateGuard'

// One NEFT of 4988 from ICICI: the bank sent a "paid" text, a "credited to the beneficiary" confirmation and an OTP.
// Only the "paid" text is a payment. Before, all three made entries, one of them as income.
const T = Date.parse('2026-12-21T12:37:00+05:30')
const SENDER = 'VM-ICICIT-S'
const PAID = 'You have paid Rs 4988 using ICICI Bank InstaBIZ through NEFT from your Account XXXXXXXX0042 with Ref. No. 2657938283 on December 21,  2026 at 12:37 hours'
const CREDITED = 'ICICI BANK NEFT Transaction with reference number IN42635558425745 for Rs. 4988.00 has been credited to the beneficiary account on 21-12-2026 at 13:58:05'
const OTP = '224282 is OTP for transfer of INR 4988 from ICICI Bank Acc ***0042 to Acc ****4839. OTPs are SECRET. DO NOT disclose.'

describe('one NEFT, three messages', () => {
  test('the "paid" text is one debit, and the date is not taken as the payee', () => {
    const r = analyzeSms(SENDER, PAID, T)
    expect(r.tx).toMatchObject({ type: 'DEBIT', amount: 4988, last4: '0042', merchant: 'Unknown Vendor', needs_review: true })
  })
  test('"credited to the beneficiary account" is a confirmation, not income', () => {
    expect(analyzeSms(SENDER, CREDITED, T)).toEqual({ reject: 'confirmation', amount: 4988, currency: 'INR' })
    expect(analyzeSms(SENDER, 'Rs 500 has been credited to the beneficiary account', T).tx).toBeUndefined()
    expect(analyzeSms(SENDER, "Payee's account has been credited with Rs 500 via IMPS", T).reject).toBe('confirmation')
  })
  test('the OTP is still skipped', () => {
    expect(analyzeSms(SENDER, OTP, T).reject).toBe('otp')
  })
  test('money that really comes to the owner is still income', () => {
    expect(analyzeSms(SENDER, 'Rs 4988.00 credited to your A/c XX0042 on 21-12-26 by NEFT from ABC Traders', T).tx).toMatchObject({ type: 'CREDIT', amount: 4988 })
    expect(analyzeSms(SENDER, 'NEFT credit of Rs 4988 received in your account XX0042', T).tx).toMatchObject({ type: 'CREDIT' })
  })
})

describe('payees that are really dates or boilerplate', () => {
  const merchant = (body) => analyzeSms(SENDER, body, T).tx.merchant
  test('"on <date>" and "To dispute, call" are not payees', () => {
    expect(merchant('Rs 4988 debited from A/c XX0042 on December 21, 2026')).toBe('Unknown Vendor')
    expect(merchant('Rs 4988 debited from A/c XX0042 on 21st Dec 2026')).toBe('Unknown Vendor')
    expect(merchant('Rs 4988 debited from A/c XX0042 on 21-12-2026')).toBe('Unknown Vendor')
    expect(merchant('Rs 4988 debited from A/c XX0042 on 21-Dec-26. Not you? To dispute, call 18002662')).toBe('Unknown Vendor')
  })
  test('a real payee is still found', () => {
    expect(merchant('Rs 250 debited from A/c XX0042 on 21-Dec-26 at Swiggy')).toBe('Swiggy')
    expect(merchant('Rs 250 debited from A/c XX0042 to Ramesh Kumar on 21-Dec-26')).toBe('Ramesh Kumar')
  })
})

describe('the same NEFT told by two debit texts', () => {
  const PAID = 'You have paid Rs 3640 using ICICI Bank InstaBIZ through NEFT from your Account XXXXXXXX0042 with Ref. No. 2658613640 on December 21, 2026 at 18:25 hours'
  const ALERT = 'ICICI Bank Acc XX042 debited Rs. 3,640.00 on 21-Dec-26 InfoINF*NEFT*IN42.Avl Bal Rs. 4,819.96.To dispute call 18002662 or SMS BLOCK 042 to 9215676766'
  const draft = (sender, body, at) => ({ ...analyzeSms(sender, body, at).tx, sms_sender: sender, timestamp: at })
  const t0 = Date.parse('2026-12-21T18:25:00+05:30')

  test('are recognised as one payment', () => {
    const a = draft('VM-ICICIT-S', PAID, t0)
    const b = draft('VM-ICICIB-S', ALERT, t0 + 60000)
    expect(compareMessages(a, b)).toEqual({ level: 'SAME', reason: 'TRANSFER' })
    expect(compareMessages(b, a)).toEqual({ level: 'SAME', reason: 'TRANSFER' })
  })
  test('the account in "Acc XX042" is read as an ending', () => {
    const { digitMentions } = require('../src/services/AccountMatcher')
    expect(digitMentions(ALERT)).toEqual([{ kind: 'account', digits: '042' }])
  })
  const notSame = (r) => r === null || r.level !== 'SAME'
  test('a different account, a different amount, a later time or two references stay separate', () => {
    const a = draft('VM-ICICIT-S', PAID, t0)
    expect(notSame(compareMessages(a, draft('VM-ICICIB-S', ALERT.replace('XX042', 'XX777'), t0 + 60000)))).toBe(true)
    expect(compareMessages(a, draft('VM-ICICIB-S', ALERT.replace('3,640.00', '3,641.00'), t0 + 60000))).toBeNull()
    expect(compareMessages(a, draft('VM-ICICIB-S', ALERT, t0 + 30 * 60000))).toBeNull()
    const other = PAID.replace('2658613640', '2658613999')
    expect(notSame(compareMessages(a, draft('VM-ICICIT-S', other, t0 + 120000)))).toBe(true)
  })
  test('a UPI payment of the same amount is not treated as a transfer pair', () => {
    const upi = (n) => draft('VM-ICICIB-S', `ICICI Bank Acc XX042 debited Rs. 3,640.00 on 21-Dec-26; Swiggy credited. UPI:5${n}1234567890`, t0 + n * 60000)
    expect(notSame(compareMessages(upi(0), upi(2)))).toBe(true)
  })
})

describe('the whole transfer, through the ingest planner', () => {
  const { planIngest } = require('../src/services/IngestPlanner')
  const accounts = [{ id: 'a1', name: 'ICICI COMPANY ACCOUNT', type: 'SAVINGS', bank: 'ICICI Bank', last4: '0042' }]
  const t0 = Date.parse('2026-12-21T18:25:00+05:30')
  const messages = [
    { sender: 'VM-ICICIT-S', timestamp: t0, body: 'You have paid Rs 3640 using ICICI Bank InstaBIZ through NEFT from your Account XXXXXXXX0042 with Ref. No. 2658613640 on December 21, 2026 at 18:25 hours' },
    { sender: 'VM-ICICIB-S', timestamp: t0 + 60000, body: 'ICICI Bank Acc XX042 debited Rs. 3,640.00 on 21-Dec-26 InfoINF*NEFT*IN42.Avl Bal Rs. 4,819.96.To dispute call 18002662 or SMS BLOCK 042 to 9215676766' },
    { sender: 'VM-ICICIT-S', timestamp: t0 + 72 * 60000, body: 'ICICI BANK NEFT Transaction with reference number IN42635558740806 for Rs. 3640.00 has been credited to the beneficiary account on 21-12-2026 at 19:18:14' },
    { sender: 'VM-ICICIT-S', timestamp: t0 - 60000, body: '224282 is OTP for transfer of INR 3640 from ICICI Bank Acc ***0042 to Acc ****4839. OTPs are SECRET. DO NOT disclose.' },
  ]
  test('one NEFT, four messages: one payment is counted', () => {
    const plan = planIngest(messages, { existing: [], rules: [], accounts, cards: [] })
    const counted = plan.creates.filter(d => !d.is_deleted)
    expect(counted).toHaveLength(1)
    expect(counted[0]).toMatchObject({ type: 'DEBIT', amount: 3640, account_id: 'a1' })
    expect(plan.creates.some(d => d.type === 'CREDIT')).toBe(false)
  })
  test('the same in any arrival order', () => {
    const plan = planIngest([...messages].reverse(), { existing: [], rules: [], accounts, cards: [] })
    expect(plan.creates.filter(d => !d.is_deleted)).toHaveLength(1)
  })
})
