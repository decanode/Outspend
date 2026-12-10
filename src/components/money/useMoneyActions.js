// Every Money-tab write: confirmation first, then Undo where the data API can put things back.
import { useCallback, useState } from 'react'
import { Alert } from 'react-native'
import { relinkAccounts } from '../../data/accountLinks'
import { updateAccount, reconcileAccount, deleteAccount, setCardDue, clearCardDue, recordCardPayment, deleteCard } from '../../data/accounts'
import { adjustCashPocket, undoCashAdjustment, recordCashWithdrawal, assignWithdrawalSource, applyAtmHistory, undoAtmHistory, setCashPocket } from '../../data/cash'
import { acceptStatedBalance, undoAcceptedBalance } from '../../data/balances'
import { createSubscription, updateSubscription, deleteSubscription, trackRecurring, setPlanGroup, dismissSuggestionKey, restoreSuggestion, cancelPlan, resumePlan } from '../../data/subscriptions'
import { deleteBudget } from '../../data/budgets'
import { updateGoal, addToGoal, deleteGoal } from '../../data/goals'
import { settlePerson, undoSettle } from '../../data/splits'
import { softDeleteTransaction } from '../../data/transactions'
import { scheduleSubscriptionReminder, cancelSubscriptionReminder, initNotifications, refreshPlanReminders } from '../../services/NotificationService'
import { getSettings } from '../../services/Settings'
import { afterChange } from '../../services/PostChange'
import { signedMoney } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { buzz } from '../../services/Haptics'

const refresh = () => afterChange().catch(() => {})

const failed = (e) => {
  console.error('Money action failed', e)
  Alert.alert('Something went wrong', 'The change may not have been saved. Check the figures and try again.')
}

const run = async (work) => {
  try { await work() } catch (e) { failed(e) }
}

const confirm = (title, message, action, onPress, style) =>
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style, onPress: () => run(onPress) },
  ])

const withReminder = async (sub) => {
  if (await initNotifications()) await scheduleSubscriptionReminder(sub)
}

/** reload: re-reads what is not observed (settings, balance checks, suggestions, old ATM rows). */
export default function useMoneyActions({ close, reload }) {
  const [undoState, setUndo] = useState(null) // { id, message, undo }

  const offerUndo = useCallback((message, undo) => setUndo({ id: Date.now(), message, undo }), [])
  const dismissUndo = useCallback(() => setUndo(null), [])
  const undoLast = () => {
    const last = undoState
    setUndo(null)
    if (last) run(async () => { await last.undo(); reload() })
  }

  const finish = (message, undo) => {
    buzz()
    close()
    reload()
    offerUndo(message, undo)
  }

  const setBalance = (account, value, clear) => run(async () => {
    const previous = { balance: account.balance, last_reconciled_at: account.last_reconciled_at, no_balance: !!account.no_balance }
    await reconcileAccount(account, value)
    clear()
    finish(`${account.name} balance updated`, () => updateAccount(account, previous))
  })

  const countCash = (value, countGapAsSpend, clear) => run(async () => {
    const result = await adjustCashPocket(value, { countGapAsSpend })
    if (result.spendTxId) await refresh()
    clear()
    finish('Cash count saved', async () => {
      await undoCashAdjustment(result)
      if (result.spendTxId) await refresh()
    })
  })

  /** balance = what the app shows now. Only the cash pocket can record a shortfall as spending. */
  const adjust = ({ account, balance, isPocket }, value, clear) => {
    const question = `Set ${account.name} to ${signedMoney(value)}? Future transactions will be counted from now.`
    if (!isPocket) return confirm(account.type === 'CASH' ? 'Save cash count' : 'Reconcile balance', question, 'Update', () => setBalance(account, value, clear))
    confirmCount(value, balance, clear)
  }

  const confirmCount = (value, balance, clear = () => {}) => {
    const missing = Math.round((balance - value) * 100) / 100
    if (missing <= 0) return confirm('Save cash count', `Set your cash to ${formatMoney(value)}? Future transactions will be counted from now.`, 'Update', () => countCash(value, false, clear))
    Alert.alert('Save cash count', `You have ${formatMoney(missing)} less than the app expected. Save the difference as cash spending too?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Only update cash', onPress: () => countCash(value, false, clear) },
      { text: 'Count as spending', onPress: () => countCash(value, true, clear) },
    ])
  }

  const acceptBankFigure = ({ account, check }) =>
    confirm('Use bank figure', `Set ${account.name} to ${signedMoney(check.stated)} as of that message? Later payments still apply.`, 'Update', async () => {
      const data = await acceptStatedBalance(account.id)
      if (!data) { reload(); return Alert.alert('Nothing to change', 'The balance no longer differs from the bank message.') }
      finish(`${account.name} matches the bank figure`, () => undoAcceptedBalance(data))
    })

  const choosePocket = (account) => run(async () => {
    const previous = (await getSettings()).cashPocketId
    await setCashPocket(account.id)
    finish(`ATM withdrawals now go into ${account.name}`, () => setCashPocket(previous))
  })

  const saveWithdrawal = ({ amount, fromAccountId }) =>
    confirm('Record ATM withdrawal', `Move ${formatMoney(amount)} into your cash pocket? It does not count as spending.`, 'Record', async () => {
      const tx = await recordCashWithdrawal({ amount, fromAccountId })
      await refresh()
      finish('Withdrawal recorded', async () => { await softDeleteTransaction(tx); await refresh() })
    })

  const assignSource = (tx, account) => run(async () => {
    await assignWithdrawalSource(tx.id, account.id)
    await refresh()
    finish(`Cash taken from ${account.name}`, async () => { await assignWithdrawalSource(tx.id, null); await refresh() })
  })

  const applyAtm = (ids) =>
    confirm('Treat as cash moves', `${ids.length} old withdrawal${ids.length === 1 ? '' : 's'} will stop counting as spending. Past totals will change.`, 'Apply', async () => {
      const changed = await applyAtmHistory(ids)
      await refresh()
      finish(`${changed} changed to cash moves`, async () => { await undoAtmHistory(ids); await refresh() })
    })

  const undoAtm = (ids) =>
    confirm('Undo cash moves', ids ? 'This withdrawal will count as spending again.' : 'All of these will count as spending again.', 'Undo', async () => {
      await undoAtmHistory(ids)
      await refresh()
      reload()
    })

  const setDue = (card, value) =>
    confirm('Set amount owed', `Set what you owe on ${card.name} to ${signedMoney(value)} as of now?`, 'Update', async () => {
      const previous = { opening_due: card.opening_due, opening_due_at: card.opening_due_at }
      await setCardDue(card, value)
      finish('Amount owed updated', () => clearCardDue(card, previous))
    })

  const backToEstimate = (card) =>
    confirm('Go back to the estimate', 'The amount you entered is removed and the due is estimated from your messages.', 'Use estimate', async () => {
      const previous = { opening_due: card.opening_due, opening_due_at: card.opening_due_at }
      await clearCardDue(card)
      finish('Showing the estimate', () => clearCardDue(card, previous))
    })

  const cardPayment = (card, amount) =>
    confirm('Record payment', `Record a ${formatMoney(amount)} bill payment on ${card.name}?`, 'Record', async () => {
      const tx = await recordCardPayment(card, amount)
      await refresh()
      finish('Payment recorded', async () => { await softDeleteTransaction(tx); await refresh() })
    })

  const confirmDelete = (title, remove, message = 'This cannot be undone. Your transactions are not deleted.') =>
    confirm(title, message, 'Delete', async () => { close(); await remove(); buzz(); reload() }, 'destructive')

  const removeAccount = (account) => confirmDelete('Delete account?', async () => { await deleteAccount(account); await relinkAccounts() })
  const removeCard = (card) => confirmDelete('Delete card?', async () => { await deleteCard(card); await relinkAccounts() })
  const removeSubscription = (sub) => confirmDelete('Delete subscription?', async () => {
    await cancelSubscriptionReminder(sub)
    await deleteSubscription(sub)
    await refreshPlanReminders()
  })
  const removeBudget = (budget) => confirmDelete('Delete budget?', async () => { await deleteBudget(budget); await refresh() }, 'This cannot be undone.')
  const removeGoal = (goal) => confirmDelete('Delete goal?', () => deleteGoal(goal), 'This cannot be undone.')

  const goalMoney = (goal, amount) => run(async () => {
    const previous = { saved_amount: goal.saved_amount }
    await addToGoal(goal, amount)
    buzz() // also the tap for a goal reached: reaching it is always one of these saves
    offerUndo(`${goal.name} updated`, () => updateGoal(goal, previous))
  })

  const settle = (p) =>
    confirm(`Settle with ${p.person}?`, `Mark ${p.amountText} (${p.countText}) as received.`, 'Mark settled', async () => {
      const record = await settlePerson(p.person)
      buzz()
      reload()
      offerUndo(`${p.person} settled`, () => undoSettle(record))
    })

  const toggleSubscription = (sub) => run(async () => {
    if (sub.is_active) await updateSubscription(sub, { is_active: false })
    else await resumePlan(sub)
    await scheduleSubscriptionReminder(sub)
    await refreshPlanReminders()
    reload()
  })

  const markCancelled = (sub) =>
    confirm(`Mark ${sub.name} cancelled?`, 'This does not cancel it with the company. Reminders and money set aside for it stop. It is kept as history.', 'Mark cancelled', async () => {
      await cancelPlan(sub)
      await scheduleSubscriptionReminder(sub)
      await refreshPlanReminders()
      await refresh()
      finish(`${sub.name} marked cancelled`, async () => {
        await resumePlan(sub)
        await scheduleSubscriptionReminder(sub)
        await refreshPlanReminders()
      })
    })

  /** "Still using it?" answered: not asked again for six months. */
  const keepUsing = (sub) => run(async () => {
    await updateSubscription(sub, { checked_at: Date.now() })
    reload()
  })

  /** After a loan is saved or changed: its reminder needs permission and a fresh schedule. */
  const loanChanged = async (wantsReminder) => {
    if (wantsReminder) await initNotifications()
    await refreshPlanReminders().catch(e => console.error('Reminders not updated', e))
    reload()
  }

  const saveSubscription = (editing, { group, ...values }) => run(async () => {
    let sub = editing
    if (editing) {
      // An item found from a payment keeps that payee: renaming it must not stop its payments matching.
      await updateSubscription(editing, { ...values, merchant: editing.detected_from_tx_id ? editing.merchant : values.name })
    } else {
      sub = await createSubscription({ ...values, merchant: values.name })
    }
    await setPlanGroup(sub.id, group)
    await withReminder(sub)
    await refreshPlanReminders()
    buzz()
    reload()
  })

  const trackSuggestion = (s) => run(async () => {
    const { sub, created } = await trackRecurring(s)
    if (created) await withReminder(sub)
    reload()
  })

  const dismissSuggestion = (s) => run(async () => {
    await dismissSuggestionKey(s.key)
    reload()
  })

  const restoreDismissed = (s) => run(async () => {
    await restoreSuggestion(s)
    reload()
  })

  const changeGroup = (id, group) => run(async () => {
    await setPlanGroup(id, group)
    reload()
  })

  return {
    undoState, dismissUndo, undoLast, run, refresh,
    adjust, confirmCount, acceptBankFigure, choosePocket, saveWithdrawal, assignSource, applyAtm, undoAtm,
    setDue, backToEstimate, cardPayment, removeAccount, removeCard, removeSubscription, removeBudget, removeGoal,
    goalMoney, settle, markCancelled, keepUsing, loanChanged, toggleSubscription,saveSubscription, trackSuggestion, dismissSuggestion, restoreDismissed, changeGroup,
  }
}
