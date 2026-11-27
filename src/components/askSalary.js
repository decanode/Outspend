// "Is this your regular salary?" (DESIGN.md N15). Only a Yes sets or changes the salary source.
import { Alert } from 'react-native'
import { shouldAskSalary } from '../services/PayCycle'
import { getSettings } from '../services/Settings'
import { confirmSalarySource } from '../data/payCycle'
import { afterChange } from '../services/PostChange'

/** Call after `category` was saved on `tx` (a row, or the values just saved). onYes: refresh settings views. */
export default async function askRegularSalary(tx, category, onYes) {
  try {
    const { salarySource } = await getSettings()
    const row = { type: tx.type, merchant: tx.merchant, card_id: tx.card_id, currency: tx.currency, kind: tx.kind, transfer: tx.transfer, source: tx.source, pass_amount: tx.pass_amount, amount: tx.amount, category }
    if (!shouldAskSalary(row, category, salarySource)) return
    const merchant = row.merchant
    const yes = async () => {
      await confirmSalarySource(merchant)
      await afterChange()
      if (onYes) onYes()
    }
    Alert.alert('Is this your regular salary?',
      `Yes: your spending periods will start on the day money from ${merchant} arrives. Give a bonus from them another income category, so it starts no new period.`,
      [{ text: 'No', style: 'cancel' }, { text: 'Yes', onPress: () => yes().catch(e => console.error('Could not save the salary source', e)) }])
  } catch (e) {
    console.error('Could not ask about the salary', e)
  }
}
