jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

import { database } from '../src/db'
import { ingestMessages, processIncomingSms } from '../src/services/TransactionManager'
import { createTransaction, softDeleteTransaction, restoreTransaction, wipeAllData } from '../src/data/transactions'
import { createAccount, createCard, setCardDue, recordCardPayment, deleteAccount } from '../src/data/accounts'
import {
  getCashPocket, getCashSummary, adjustCashPocket, undoCashAdjustment, recordCashPayment, recordCashWithdrawal,
  assignWithdrawalSource, listAtmHistoryCandidates, applyAtmHistory, undoAtmHistory, setCashPocket,
} from '../src/data/cash'
import {
  listSuspectedDuplicates, listOldDuplicateCandidates, listMergedDuplicates, mergeDuplicate, keepBothPayments,
  unmergeDuplicate,
} from '../src/data/duplicates'
import { getBalanceCheck, acceptStatedBalance, undoAcceptedBalance, getNetWorth, getCardDue } from '../src/data/balances'
import { setSplits } from '../src/data/splits'
import { setTransferFlag } from '../src/data/transfers'
import { buildBackupObject, restoreBackupObject, backupSettings } from '../src/services/Backup'
import { resetSettings, updateSettings, getSettings } from '../src/services/Settings'
import { aggregateSpend, accountBalance } from '../src/services/Analytics'
import { toPlain, col } from '../src/data/util'

const MIN = 60000
const DAY = 86400000
const T0 = Date.now() - 3600 * 1000
const BANK = 'VM-HDFCBK'
const sms = (body, ts = T0, sender = BANK) => ({ sender, body, timestamp: ts })
const all = () => col('transactions').query().fetch()
const live = async () => (await all()).filter(t => !t.is_deleted)
const spent = async () => aggregateSpend((await all()).map(toPlain), 0, Date.now() + DAY).total
const balanceOf = async (account) => accountBalance(toPlain(account), (await all()).map(toPlain))
const bankAccount = async (balance = 10000, last4 = '1234') => {
  const a = await createAccount({ name: 'Bank', type: 'SAVINGS', balance, last4 })
  await database.write(() => a.update(r => { r.last_reconciled_at = T0 - 10 * DAY }))
  return a
}
const ATM = 'Rs.2000.00 withdrawn from ATM using A/c XX1234 on 04-10-26'

beforeEach(async () => { await wipeAllData(); await resetSettings() })

describe('cash pocket', () => {
  test('a live withdrawal creates the pocket and moves money without spending it', async () => {
    const bank = await bankAccount()
    const r = await processIncomingSms(BANK, ATM, T0)
    expect(r).toMatchObject({ created: 1, needsReview: [] })
    const pocket = await getCashPocket()
    expect(pocket).toMatchObject({ type: 'CASH', name: 'Cash' })
    expect((await all())[0]).toMatchObject({ merchant: 'Cash withdrawal', transfer: 'AUTO', to_account_id: pocket.id, account_id: bank.id })
    expect((await getCashSummary()).balance).toBe(2000)
    expect(await balanceOf(bank)).toBe(8000)
    expect(await spent()).toBe(0)
    expect((await getNetWorth()).total).toBe(10000)

    await recordCashPayment({ amount: 300, merchant: 'Vegetables' })
    expect((await getCashSummary()).balance).toBe(1700)
    expect(await spent()).toBe(300)
    expect((await getNetWorth()).total).toBe(9700)
    expect(await col('accounts').query().fetchCount()).toBe(2)
  })

  test('imported history creates an empty pocket: old cash does not reappear', async () => {
    await ingestMessages([sms(ATM, T0 - 5 * DAY), sms(ATM, T0 - 2 * DAY)], { via: 'INBOX' })
    expect((await getCashSummary()).balance).toBe(0)
    expect(await spent()).toBe(0)
  })

  test('delete, restore and "not a transfer" keep both sides together', async () => {
    const bank = await bankAccount()
    await processIncomingSms(BANK, ATM, T0)
    const [tx] = await all()
    await softDeleteTransaction(tx)
    expect([(await getCashSummary()).balance, await balanceOf(bank)]).toEqual([0, 10000])
    await processIncomingSms(BANK, ATM, T0)
    expect(await live()).toHaveLength(0)
    await restoreTransaction(tx)
    expect([(await getCashSummary()).balance, await balanceOf(bank)]).toEqual([2000, 8000])
    await setTransferFlag(tx, false)
    expect([(await getCashSummary()).balance, await spent()]).toEqual([0, 2000])
    await setTransferFlag(tx, true)
    expect([(await getCashSummary()).balance, await spent()]).toEqual([2000, 0])
  })

  test('uses the chosen cash account, and makes a new one if it is deleted', async () => {
    await createAccount({ name: 'Old', type: 'CASH', balance: 50 })
    const mine = await createAccount({ name: 'Mine', type: 'CASH', balance: 0 })
    await setCashPocket(mine.id)
    await processIncomingSms(BANK, ATM, Date.now() + 1000)
    expect((await all())[0].to_account_id).toBe(mine.id)
    await deleteAccount(mine)
    expect((await getCashPocket()).name).toBe('Old')
  })

  test('the fee stays spending, a reversal gives the cash back and is not negative spending', async () => {
    const bank = await bankAccount()
    await processIncomingSms(BANK, ATM, T0)
    await processIncomingSms(BANK, 'Rs.23.60 debited from A/c XX1234 towards ATM withdrawal charges', T0 + MIN)
    await processIncomingSms(BANK, 'Rs.2000.00 reversed to A/c XX1234 for ATM txn on 04-10-26', T0 + 20 * MIN)
    const refund = (await all()).find(t => t.type === 'REFUND')
    expect(refund.transfer).toBe('AUTO')
    expect(refund.linked_transaction_id).toBeTruthy()
    expect((await getCashSummary()).balance).toBe(0)
    expect(await balanceOf(bank)).toBeCloseTo(9976.4)
    expect(await spent()).toBeCloseTo(23.6)
  })

  test('a shop refund of the same amount never attaches to a withdrawal', async () => {
    await processIncomingSms(BANK, ATM, T0)
    await processIncomingSms(BANK, 'Refund of Rs.2000.00 credited to your A/c XX1234', T0 + MIN)
    const refund = (await all()).find(t => t.type === 'REFUND')
    expect(refund).toMatchObject({ transfer: null, linked_transaction_id: null, to_account_id: null })
  })

  test('foreign cash is neither spending nor pocket money', async () => {
    await processIncomingSms(BANK, 'USD 100.00 withdrawn from ATM using card XX9999', T0)
    expect((await all())[0]).toMatchObject({ currency: 'USD', transfer: 'AUTO', to_account_id: null })
    expect(await getCashPocket()).toBeNull()
  })

  test('a cash payment entry is never swallowed by a bank message', async () => {
    await recordCashPayment({ amount: 2000, merchant: 'Plumber', timestamp: T0 - MIN })
    const r = await processIncomingSms(BANK, ATM, T0)
    expect(r).toMatchObject({ created: 1, merged: 0 })
    expect(await spent()).toBe(2000)
    await processIncomingSms(BANK, 'Paid Rs.2000 to Starbucks on 1-1-26', T0 + 1000)
    expect(await live()).toHaveLength(3)
  })

  test('a hand-entered withdrawal absorbs its bank message; an ordinary manual entry does not', async () => {
    await createTransaction({ amount: 2000, merchant: 'lunch', timestamp: T0 })
    await recordCashWithdrawal({ amount: 2000, timestamp: T0 - MIN })
    const r = await processIncomingSms(BANK, ATM, T0 + MIN)
    expect(r).toMatchObject({ created: 0, merged: 1 })
    expect(await live()).toHaveLength(2)
    expect(await spent()).toBe(2000)
    expect((await getCashSummary()).balance).toBe(2000)
  })

  test('counting cash: optionally record the missing part as spending, with undo', async () => {
    await processIncomingSms(BANK, ATM, T0)
    const result = await adjustCashPocket(1200, { countGapAsSpend: true })
    expect(result.gap).toBe(-800)
    expect([(await getCashSummary()).balance, await spent()]).toEqual([1200, 800])
    await undoCashAdjustment(result)
    expect([(await getCashSummary()).balance, await spent()]).toEqual([2000, 0])
    await adjustCashPocket(100)
    expect([(await getCashSummary()).balance, await spent()]).toEqual([100, 0])
  })

  test('a withdrawal cannot be split, and its source can be assigned', async () => {
    const bank = await bankAccount(10000, null)
    await processIncomingSms(BANK, 'Rs.2000 withdrawn from ATM on 04-10-26', T0)
    const [tx] = await all()
    expect(await setSplits(tx, [{ person: 'A', amount: 10 }])).toBe(false)
    expect(await getNetWorth()).toMatchObject({ total: 10000, unmatchedIds: [tx.id] })
    await assignWithdrawalSource(tx.id, bank.id)
    expect(await getNetWorth()).toMatchObject({ total: 10000, unmatchedIds: [] })
  })

  test('old history changes only when the user applies it, and undo restores it', async () => {
    const old = await createTransaction({ amount: 2000, merchant: 'ATM X', source: 'SMS', raw_text: ATM, timestamp: T0 - DAY })
    const splitOne = await createTransaction({ amount: 900, merchant: 'ATM Y', source: 'SMS', raw_text: ATM, timestamp: T0 - DAY })
    await setSplits(splitOne, [{ person: 'A', amount: 100 }])
    await processIncomingSms(BANK, 'Paid Rs.50 to Swiggy', T0)
    expect(old.transfer).toBeNull()
    expect(await spent()).toBe(2850)

    const list = await listAtmHistoryCandidates()
    expect(list.map(c => [c.tx.id, c.blocked]).sort()).toEqual([[old.id, null], [splitOne.id, 'split']].sort())
    expect(await applyAtmHistory([old.id, splitOne.id])).toBe(1)
    expect(await spent()).toBe(850)
    expect((await getCashSummary()).balance).toBe(0) // the new pocket starts today
    expect(old).toMatchObject({ merchant: 'ATM X', cash_rule: 'HISTORY' })

    expect(await undoAtmHistory()).toBe(1)
    expect(old).toMatchObject({ transfer: null, to_account_id: null, cash_rule: null })
    expect(await spent()).toBe(2850)
  })
})

describe('double messages', () => {
  const bankMsg = 'Sent Rs.250.00 from A/c XX1234 to SWIGGY UPI Ref 628374655012'
  const appMsg = 'Paid Rs 250 to Swiggy. UPI Ref: 628374655012'

  test('a shared reference hides the second message, and re-imports change nothing', async () => {
    const bank = await bankAccount()
    const msgs = [sms(bankMsg), sms(appMsg, T0 + MIN, 'AX-PAYAPP')]
    const r = await ingestMessages(msgs)
    expect(r).toMatchObject({ created: 1, duplicates: 1, suspected: 0 })
    expect(r.createdTx).toHaveLength(1)
    await ingestMessages(msgs)
    expect(await all()).toHaveLength(2)
    expect(await balanceOf(bank)).toBe(9750)
    expect(await spent()).toBe(250)
    expect(await listMergedDuplicates()).toHaveLength(1)
  })

  test('an automatic merge can be undone and the decision survives re-import', async () => {
    const msgs = [sms(bankMsg), sms(appMsg, T0 + MIN, 'AX-PAYAPP')]
    for (const m of msgs) await ingestMessages([m])
    const [pair] = await listMergedDuplicates()
    await unmergeDuplicate(pair.duplicate.id)
    for (const m of msgs) await ingestMessages([m])
    expect(await spent()).toBe(500)
    expect(await listOldDuplicateCandidates()).toEqual([])
  })

  test('the hidden message fills in what the first one lacked', async () => {
    const bank = await bankAccount()
    await ingestMessages([sms('Paid Rs 250. UPI Ref: 628374655012', T0, 'AX-PAYAPP')])
    await ingestMessages([sms(bankMsg, T0 + MIN)])
    const [kept] = await live()
    expect(kept).toMatchObject({ merchant: 'Swiggy', account_id: bank.id, needs_review: false })
    expect(await balanceOf(bank)).toBe(9750)
  })

  test('two identical purchases both stay; the user decides and it sticks', async () => {
    const a = sms('Paid Rs.20 to Chai Point on 1-1-26', T0)
    const b = sms('Paid Rs.20 to Chai Point on 1-1-26', T0 + 3 * MIN)
    await ingestMessages([a], { via: 'LIVE' })
    const r = await ingestMessages([b], { via: 'LIVE' })
    expect(r).toMatchObject({ created: 1, suspected: 1, duplicates: 0 })
    expect(await spent()).toBe(40)
    const [pair] = await listSuspectedDuplicates()
    await keepBothPayments(pair.duplicate.id)
    await ingestMessages([a, b], { via: 'INBOX' })
    await ingestMessages([a, b], { via: 'LIVE' })
    expect(await spent()).toBe(40)
    expect(await listSuspectedDuplicates()).toEqual([])
  })

  test('"same payment" hides it for good, moving refunds; splits block hiding', async () => {
    const a = sms('Paid Rs.500 to Shop on 1-1-26', T0)
    const b = sms('Rs 500 paid to Shop', T0 + MIN, 'AX-SHOPCO')
    await ingestMessages([a, b])
    const [{ duplicate, original }] = await listSuspectedDuplicates()
    const refund = await createTransaction({ amount: 500, type: 'REFUND', merchant: 'Shop' })
    await database.write(() => refund.update(r => { r.linked_transaction_id = duplicate.id }))
    await setSplits(duplicate, [{ person: 'A', amount: 100 }])
    expect(await mergeDuplicate(duplicate.id, original.id)).toEqual({ ok: false, reason: 'has_splits' })
    // the user may keep the other one instead
    expect(await mergeDuplicate(original.id, duplicate.id)).toEqual({ ok: true })
    expect(duplicate).toMatchObject({ dup_state: 'KEPT', dup_of: null, is_deleted: false })
    await ingestMessages([a, b])
    expect((await live()).map(t => t.id).sort()).toEqual([duplicate.id, refund.id].sort())
    expect(refund.linked_transaction_id).toBe(duplicate.id)
  })

  test('live capture then inbox sync of the same text stores one payment, one copy for one copy', async () => {
    const body = 'Paid Rs.20 to Chai Point on 1-1-26'
    await processIncomingSms(BANK, body, T0)
    const r = await ingestMessages([sms(body, T0 + 3000)], { via: 'INBOX' })
    expect(r).toMatchObject({ created: 0, duplicates: 1 })
    await ingestMessages([sms(body, T0 + 3000)], { via: 'INBOX' })
    expect(await live()).toHaveLength(1)
    // a second real purchase the live listener missed is not swallowed by the same first row
    const next = await ingestMessages([sms(body, T0 + 60000)], { via: 'INBOX' })
    expect(next).toMatchObject({ created: 1, suspected: 1 })
    expect(await spent()).toBe(40)
  })

  test('two live purchases then both seen again in the inbox stay two', async () => {
    const body = 'Paid Rs.20 to Chai Point on 1-1-26'
    await processIncomingSms(BANK, body, T0)
    await processIncomingSms(BANK, body, T0 + 30000)
    await ingestMessages([sms(body, T0 + 2000), sms(body, T0 + 32000)], { via: 'INBOX' })
    expect(await live()).toHaveLength(2)
  })

  test('a second message of a withdrawal does not double the cash', async () => {
    await processIncomingSms(BANK, `${ATM} Ref 123456789012`, T0)
    await processIncomingSms('AX-NPCI', 'Rs 2000 cash withdrawn. RRN 123456789012', T0 + MIN)
    expect((await getCashSummary()).balance).toBe(2000)
    expect(await live()).toHaveLength(1)
  })

  test('old suspected pairs are only listed until the user acts', async () => {
    for (const [i, sender] of ['A', 'B'].entries()) {
      await createTransaction({ amount: 70, merchant: 'Shop', source: 'SMS', raw_text: `msg ${sender}`, timestamp: T0 + i * MIN })
    }
    const [pair] = await listOldDuplicateCandidates()
    expect(await spent()).toBe(140)
    await mergeDuplicate(pair.duplicate.id, pair.original.id)
    expect(await spent()).toBe(70)
    await unmergeDuplicate(pair.duplicate.id)
    expect(await spent()).toBe(140)
    expect(await listOldDuplicateCandidates()).toEqual([])
  })
})

describe('balance self-check', () => {
  const debit = (bal, ts) => sms(`Rs.100 debited from A/c XX1234 to Metro. Avl Bal Rs.${bal}`, ts)

  test('shows the gap, changes only on accept, supports undo, and ignores older imports', async () => {
    const account = await bankAccount(1000)
    await ingestMessages([debit(700, T0)])
    expect(await getBalanceCheck(account.id)).toMatchObject({ status: 'gap', stated: 700, appBalance: 900, gap: -200 })
    expect(account.balance).toBe(1000)
    await createTransaction({ amount: 50, account_id: account.id, timestamp: T0 + MIN })
    const undo = await acceptStatedBalance(account.id)
    expect(await balanceOf(account)).toBe(650)
    await ingestMessages([debit(5000, T0 - DAY)])
    expect(await balanceOf(account)).toBe(650)
    expect((await getBalanceCheck(account.id)).status).toBe('older')
    expect(await acceptStatedBalance(account.id)).toBeNull()
    await undoAcceptedBalance(undo)
    expect(account.balance).toBe(1000)
  })

  test('works for messages saved before the account existed', async () => {
    await ingestMessages([debit(700, T0)])
    const account = await bankAccount(700)
    expect((await getBalanceCheck(account.id)).status).toBe('match')
  })
})

describe('card dues', () => {
  test('new card-bill notices are not spending and reduce the due', async () => {
    const card = await createCard({ name: 'Card', limit: 50000, last4: '4321', billing_day: 1 })
    await setCardDue(card, 8000, T0 - DAY)
    await ingestMessages([
      sms('Spent Rs.500 On HDFC Bank Card 4321 At SHOP On 2026-10-09', T0),
      sms('Rs.5,000.00 paid towards your HDFC Bank Credit Card XX4321 via autopay on 05-10-26.', T0 + MIN),
    ])
    expect(await spent()).toBe(500)
    expect((await getCardDue(card.id)).outstanding).toBe(3500)
    await recordCardPayment(card, 1000)
    expect((await getCardDue(card.id)).outstanding).toBe(2500)
    expect(await spent()).toBe(500)
    expect((await getNetWorth()).total).toBe(-2500)
  })
})

describe('backup', () => {
  test('new fields and the pocket choice survive a round trip', async () => {
    await bankAccount()
    await createCard({ name: 'C', limit: 1, billing_day: 1, opening_due: 42 })
    await processIncomingSms(BANK, ATM, T0)
    await processIncomingSms('AX-OTHER', 'Rs 2000 cash withdrawn', T0 + MIN)
    const backup = JSON.parse(JSON.stringify(await buildBackupObject()))
    const pocketId = (await getCashPocket()).id
    expect(backupSettings(backup).cashPocketId).toBe(pocketId)
    await wipeAllData()
    await resetSettings()
    expect((await getSettings()).cashPocketId).toBeNull()
    expect(await all()).toHaveLength(0)
    await restoreBackupObject(backup)
    await updateSettings(backupSettings(backup))
    expect((await buildBackupObject()).tables).toEqual(backup.tables)
    expect((await listSuspectedDuplicates())).toHaveLength(1)
    expect((await getCashPocket()).id).toBe(pocketId)
  })

  test('a backup from before these fields still restores', async () => {
    await createCard({ name: 'C', limit: 1, billing_day: 1 })
    await createTransaction({ amount: 5, merchant: 'x' })
    const backup = JSON.parse(JSON.stringify(await buildBackupObject()))
    for (const r of backup.tables.transactions) for (const k of ['to_account_id', 'cash_rule', 'dup_state', 'dup_of', 'sms_sender', 'captured_via']) delete r[k]
    for (const r of backup.tables.credit_cards) { delete r.opening_due; delete r.opening_due_at }
    delete backup.settings.cashPocketId
    await wipeAllData()
    await restoreBackupObject(backup)
    const [tx] = await all()
    expect(tx).toMatchObject({ amount: 5 })
    expect(tx.to_account_id ?? null).toBeNull()
    expect((await col('credit_cards').query().fetch())[0].opening_due ?? null).toBeNull()
  })
})
