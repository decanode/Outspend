// All people, account numbers and messages here are made up.
import { matchMerchant } from '../src/services/MerchantMatcher'
import { INDIA_MERCHANTS } from '../src/regions/india/merchants'
import { parseSmsTransaction } from '../src/services/RegexEngine'
import { SMS_FIXTURES } from './fixtures/sms'

const match = (input) => matchMerchant({ region: 'IN', ...input })
const brief = (r) => r && [r.kind, r.group, r.sub, r.confidence]

describe('merchant data', () => {
  const KINDS = ['SPEND', 'INCOME', 'INVEST', 'TRANSFER', 'CASH', 'LOAN', 'PASS', 'REFUND']
  const GROUPS = ['food', 'home', 'bills', 'transport', 'shopping', 'health', 'fun', 'travel', 'family', 'fees', 'care', 'gifts', 'pets', 'other']

  test('uses only design ids, with unique entry ids and aliases', () => {
    const ids = INDIA_MERCHANTS.map(m => m.id)
    const aliases = INDIA_MERCHANTS.flatMap(m => m.aliases)
    expect(ids.filter((a, i) => ids.indexOf(a) !== i)).toEqual([])
    expect(aliases.filter((a, i) => aliases.indexOf(a) !== i)).toEqual([])
    for (const m of INDIA_MERCHANTS) {
      if (m.kind !== null) expect(KINDS).toContain(m.kind)
      if (m.kind === 'SPEND') expect(GROUPS).toContain(m.group)
      else expect(m.group).toBeNull()
      if (m.sub !== null) expect(['delivery', 'dining', 'groceries']).toContain(m.sub)
      expect([null, 'sure', 'suggest']).toContain(m.confidence)
      for (const a of m.aliases) expect(a).toMatch(/^[a-z0-9]+( [a-z0-9]+)*$/)
    }
  })
})

describe('known names', () => {
  test.each([
    ['Swiggy', ['SPEND', 'food', 'delivery', 'sure']],
    ['ZOMATO LTD', ['SPEND', 'food', 'delivery', 'sure']],
    ['Zepto Marketplace Pvt', ['SPEND', 'food', 'groceries', 'sure']],
    ['SWIGGY INSTAMART', ['SPEND', 'food', 'groceries', 'sure']],
    ['BUNDL TECHNOLOG', ['SPEND', 'food', 'delivery', 'sure']],
    ['Amazon Fresh', ['SPEND', 'food', 'groceries', 'sure']],
    ['RAZORPAY*SWIGGY', ['SPEND', 'food', 'delivery', 'sure']],
    ['Uber India', ['SPEND', 'transport', null, 'sure']],
    ['Delhi Metro Rail Corp', ['SPEND', 'transport', null, 'sure']],
    ['NETC FASTAG', ['SPEND', 'transport', null, 'sure']],
    ['BANGALORE ELECTRICITY SUPP', ['SPEND', 'bills', null, 'sure']],
    ['BESCOM ELECTRICITY BILL', ['SPEND', 'bills', null, 'sure']],
    ['Jio Prepaid', ['SPEND', 'bills', null, 'sure']],
    ['Netflix', ['SPEND', 'fun', null, 'sure']],
    ['MEDPLUS PHARMACY', ['SPEND', 'health', null, 'sure']],
    ['Dr Lal PathLabs', ['SPEND', 'health', null, 'sure']],
    ['IRCTC', ['SPEND', 'travel', null, 'sure']],
    ['HDFC LIFE', ['SPEND', 'fees', null, 'sure']],
    ['Zerodha Broking Ltd', ['INVEST', null, null, 'sure']],
    ['NPS Trust', ['INVEST', null, null, 'sure']],
    ['Amazon Seller Services', ['SPEND', 'shopping', null, 'suggest']],
    ['Bajaj Finance Ltd', ['LOAN', null, null, 'suggest']],
    ['CRED Club', ['TRANSFER', null, null, 'suggest']],
    ['ACH D- DEMOFUND-SIP', ['INVEST', null, null, 'sure']],
    ['NACH LOAN EMI 000111', ['LOAN', null, null, 'sure']],
  ])('%s', (payee, expected) => {
    expect(brief(match({ payee, type: 'DEBIT' }))).toEqual(expected)
  })

  test('returns the documented shape', () => {
    expect(match({ payee: 'SWIGGY LTD' })).toEqual({
      kind: 'SPEND', group: 'food', sub: 'delivery', displayName: 'Swiggy', confidence: 'sure', reason: 'brand',
    })
  })

  test('raises a lender to sure when the message says EMI', () => {
    const r = match({ payee: 'Bajaj Finance', text: 'Rs.100 debited towards EMI on 01-01-26' })
    expect(brief(r)).toEqual(['LOAN', null, null, 'sure'])
    expect(r.reason).toBe('brand-with-clue')
  })

  test('reads a brand from a merchant UPI id', () => {
    expect(match({ vpa: 'zomato.rzp@examplebank' }).reason).toBe('upi-id')
    expect(brief(match({ payee: 'swiggy@examplebank' }))).toEqual(['SPEND', 'food', 'delivery', 'sure'])
    expect(match({ payee: 'Some Trading Name', vpa: 'netflix@examplebank' }).confidence).toBe('suggest')
  })

  test('only suggests a brand found in the message when there is no payee', () => {
    const r = match({ payee: 'Unknown Vendor', text: 'Rs.100 debited from A/c XX0000 for MYNTRA order' })
    expect([r.displayName, r.confidence, r.reason]).toEqual(['Myntra', 'suggest', 'brand-in-text'])
  })

  test.each([
    ['Rs.100 debited from A/c XX0000 towards your SIP on 01-01-26', 'INVEST'],
    ['Rs.100 debited from HDFC Bank A/c XX0000 for Home Loan EMI', 'LOAN'],
    ['Rs.100 paid towards your HDFC Bank Credit Card XX0000 via autopay', 'TRANSFER'],
    ['Rs.100 withdrawn from ATM using card XX0000', 'CASH'],
  ])('wording: %s', (text, kind) => {
    expect(match({ text }).kind).toBe(kind)
  })
})

describe('near misses must not match', () => {
  test.each([
    // Made-up people whose names look like brands or payment words
    'Ola Fernsby', 'Jio Quillon', 'Uber Tamsin', 'Indigo Varnam', 'Zara Imaginary', 'Emi Placeholder',
    'Sip Madeupson', 'Lic Pretend', 'Cred Invented', 'Oyo Sampleton', 'Mr Swiggy Testwala', 'Smt Netflix Demo',
    'Quillon Fictus', 'Testila Dummyraj',
    // Not whole words
    'Swiggyraj Stores', 'Olaf Traders', 'Amazonite Gems', 'Ubertech Fabricators', 'Airtelier Studio',
    'Jiovanni Bakes', 'Credence Textiles', 'Kfcx Enterprises', 'Zomatoo',
    // No typo matching
    'Swigy', 'Netflx', 'Flipkrat',
    // Common words
    'More Fresh Fruits', 'Star Traders', 'Central Hardware', 'Apollo Tyres', 'Reliance Traders',
    'Max Furnishers', 'Shell Collectors', 'Metro Tailors', 'Lifestyle Corner', 'Indigo Paints',
    'Sip N Chill', 'Best Bakery', 'Act Studio', 'Prime Motors', 'Westside Garage',
    // Gateways, wallets and mixed names alone
    'Paytm', 'RAZORPAY', 'PayU Payments', 'BillDesk', 'PhonePe', 'Google Pay', 'CCAvenue', 'Amazon Pay India',
    'Airtel Payments Bank',
    // Banks and bare mandate codes
    'HDFC Bank', 'State Bank of India', 'ICICI Bank Ltd', 'ACH D- DEMO ENTERPRISES-000111', 'NACH DR 000222', 'ECS 000333',
  ])('%s', (payee) => {
    expect(match({ payee, type: 'DEBIT' })).toBeNull()
  })

  test.each([
    'quillon.fictus@okaxis', '0000000000@ybl', 'swiggy@okhdfcbank', 'ola.fernsby@ybl', 'swiggyraj@ybl',
    'jio.quillon@examplebank', 'paytmqr000@paytm', 'testvendor@ybl',
  ])('UPI id %s', (vpa) => {
    expect(match({ vpa })).toBeNull()
  })

  test.each([
    'Rs.100 debited from A/c XX0000. Not you? Call 0000000000. Download the Swiggy app',
    'Rs.100 debited from A/c XX0000 -HDFC Bank. Offer: shop at Myntra and save',
    'Rs.100 spent on Amazon Pay ICICI Bank Card XX0000. T&C apply',
    'Rs.100 spent on Flipkart Axis Bank Credit Card XX0000',
    'Rs.100 debited from A/c XX0000. Convert to EMI at www.example.invalid',
    'Rs.100 debited from A/c XX0000 on 01-01-26. NACH ref 000111',
    'Rs.100 debited from A/c XX0000; quillon.fictus@okaxis credited. Ref SIP payment',
    'Rs.100 debited from Airtel Payments Bank a/c XX0000',
    'Rs.100 debited from HDFC Bank A/c XX0000 UPI Ref 000111',
    'Rs.100 paid via Paytm',
    'Rs.100 sent to my uber cool friend',
  ])('message: %s', (text) => {
    expect(match({ payee: 'Unknown Vendor', text })).toBeNull()
  })

  test.each([
    'Rs.100 to Quillon Fictus towards EMI',
    'Rs.100 to Quillon Fictus for Netflix',
    'Rs.100 to Quillon Fictus SIP installment',
  ])('never lets the message classify an unknown person: %s', (text) => {
    expect(match({ payee: 'Quillon Fictus', text })).toBeNull()
  })

  test('ignores other names in the message when the payee is known', () => {
    expect(match({ payee: 'Netflix', text: 'Rs.100 paid to Netflix for Zomato Gold' }).group).toBe('fun')
  })

  test('works only for India and only for money going out', () => {
    expect(matchMerchant({ payee: 'Swiggy', region: 'GB' })).toBeNull()
    expect(matchMerchant({ payee: 'Swiggy' })).toBeNull()
    expect(matchMerchant()).toBeNull()
    expect(match({ payee: 'Swiggy', type: 'CREDIT' })).toBeNull()
    expect(match({ payee: 'Zerodha', type: 'REFUND' })).toBeNull()
    expect(match({})).toBeNull()
  })
})

describe('with parsed bank messages', () => {
  test('classifies the sample debits and leaves the rest to the user', () => {
    const found = []
    for (const { sender, body, expect: wanted } of SMS_FIXTURES) {
      if (!wanted) continue
      const tx = parseSmsTransaction(sender, body)
      if (!tx || tx.type !== 'DEBIT') continue
      const r = match({ payee: tx.merchant, vpa: tx.vpa, text: body, type: tx.type })
      if (r) found.push(`${tx.merchant} > ${r.displayName} ${r.confidence}`)
    }
    expect(found.map(line => line.split(' > ')[1])).toEqual([
      'Swiggy sure', 'Zomato sure', 'Uber sure', 'MedPlus sure', 'Blinkit sure', 'Starbucks sure', 'Myntra sure', 'Netflix sure',
      'Cash withdrawal sure', 'BESCOM sure', 'Netflix sure', 'Delhi Metro sure', 'Myntra sure', 'Card bill payment sure',
    ])
  })
})
