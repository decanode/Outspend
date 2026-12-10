import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { StatusBar } from 'expo-status-bar'
import PageModal from '../PageModal'
import { ListRow } from '../kit'
import { Button } from '../ui'
import { AccountForm, CardForm } from '../AccountForms'
import { makeStyles, useTheme } from '../../theme/ThemeContext'
import { observeAccounts, observeCards } from '../../data/accounts'
import { saveAccountForm, saveCardForm, loadAccountSuggestions, relinkAccounts } from '../../data/accountLinks'
import { buzz } from '../../services/Haptics'

const ending = (digits) => (digits ? ` ••${digits}` : '')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * N21: add the banks and cards, so payments link to them by themselves. Endings the app has seen in
 * saved bank messages are offered first; nothing is added until the user saves a form.
 */
function AccountSetup({ accounts, cards, onClose }) {
  const styles = useStyles()
  const { colors, isDark } = useTheme()
  const [form, setForm] = useState(null) // { kind: 'account' | 'card', initial }
  const [suggestions, setSuggestions] = useState([])
  const [status, setStatus] = useState('')
  const banks = accounts.filter(a => a.type !== 'CASH')

  useEffect(() => {
    let alive = true
    loadAccountSuggestions()
      .then(next => { if (alive) setSuggestions(next) })
      .catch(e => console.error('Could not look for accounts', e))
    return () => { alive = false }
  }, [accounts, cards])

  const said = useCallback((count) => (count ? `Saved. ${plural(count, 'earlier payment')} linked.` : 'Saved.'), [])
  const save = (work) => async (values) => {
    setForm(null)
    try {
      setStatus('Saving…')
      setStatus(said(await work(null, values)))
      buzz()
    } catch (e) {
      console.error('Could not save the account', e)
      setStatus('Could not finish. Check that it is in the list, then try again.')
    }
  }
  const linkAgain = async () => {
    try {
      const count = await relinkAccounts()
      setStatus(count ? `${plural(count, 'payment')} updated.` : 'No other payment could be linked.')
    } catch (e) {
      console.error('Could not link payments', e)
      setStatus('Could not link payments. Please try again.')
    }
  }

  const plus = <Ionicons name="add-circle-outline" size={24} color={colors.primary} />

  return (
    <PageModal title="Banks and cards" onClose={onClose}>
      {/* The page behind has a coloured header with light icons; this page is plain. */}
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScrollView showsVerticalScrollIndicator={false}>
        <Text style={styles.text}>Add the bank accounts and credit cards you use. Payments then go to the right one by themselves.</Text>
        {status ? <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text> : null}

        {banks.length > 0 || cards.length > 0 ? (
          <View>
            <Text style={styles.heading} accessibilityRole="header">Added</Text>
            {banks.map(a => <ListRow key={a.id} icon="business-outline" title={a.name} subtitle={`${a.bank || 'Bank account'}${ending(a.last4)}`} />)}
            {cards.map(c => <ListRow key={c.id} icon="card-outline" title={c.name} subtitle={`${c.bank || 'Credit card'}${ending(c.last4)}`} />)}
          </View>
        ) : null}

        {suggestions.length > 0 ? (
          <View>
            <Text style={styles.heading} accessibilityRole="header">Seen in your messages</Text>
            {suggestions.map(s => {
              const title = `${s.short || (s.kind === 'card' ? 'Credit card' : 'Account')}${ending(s.digits)}`
              return (
                <ListRow key={s.key} icon={s.kind === 'card' ? 'card-outline' : 'business-outline'} title={title}
                  subtitle={`${s.kind === 'card' ? 'Credit card' : 'Bank account'}, ${plural(s.count, 'payment')}`}
                  trailing={plus} accessibilityLabel={`Add ${title}, ${s.kind === 'card' ? 'credit card' : 'bank account'}`}
                  onPress={() => setForm({ kind: s.kind, initial: { bank: s.bank, aliases: s.aliases, digits: s.digits } })} />
              )
            })}
          </View>
        ) : null}

        <Button title="Add bank account" onPress={() => setForm({ kind: 'account', initial: {} })} style={styles.button} />
        <Button title="Add credit card" onPress={() => setForm({ kind: 'card', initial: {} })} style={styles.button} />
        {banks.length > 0 || cards.length > 0 ? <Button title="Link payments again" variant="ghost" onPress={linkAgain} style={styles.button} /> : null}
        <Button title="Done" variant="ghost" onPress={onClose} style={styles.button} />
      </ScrollView>

      <AccountForm visible={!!form && form.kind === 'account'} initial={form ? form.initial : undefined} onClose={() => setForm(null)} onSave={save(saveAccountForm)} />
      <CardForm visible={!!form && form.kind === 'card'} initial={form ? form.initial : undefined} onClose={() => setForm(null)} onSave={save(saveCardForm)} />
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  text: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  status: { ...type.bodyBold, color: colors.good, marginBottom: spacing.md },
  heading: { ...type.title, color: colors.ink, marginTop: spacing.md },
  button: { marginTop: spacing.md },
}))

export default withObservables([], () => ({ accounts: observeAccounts(), cards: observeCards() }))(AccountSetup)
