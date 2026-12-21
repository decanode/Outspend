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

describe('two debit texts for one payment', () => {
  const base = { amount: 4988, type: 'DEBIT', currency: 'INR', timestamp: T, source: 'SMS', sms_sender: 'VM-ICICIT-S', last4: '0042' }
  test('a date or "dispute" payee no longer makes them look like two payments', () => {
    const a = { ...base, ...analyzeSms(SENDER, PAID, T).tx }
    const b = { ...base, ...analyzeSms(SENDER, 'Rs 4988.00 debited from A/c XX0042 on 21-Dec-26 NEFT. Not you? To dispute, call 18002662', T + 60000).tx, timestamp: T + 60000, last4: '0042' }
    expect(compareMessages(a, b)).toMatchObject({ level: 'SUSPECT' })
  })
})
