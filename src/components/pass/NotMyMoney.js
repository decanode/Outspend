import React, { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { Sheet, Button } from '../ui'
import { ListRow } from '../kit'
import RecordForm from './RecordForm'
import LegForm from './LegForm'
import usePassWrite from './usePassWrite'
import usePassStyles from './styles'
import { fetchPass, createRecord, deleteRecord, addLeg } from '../../data/pass'
import { ROLE, availableToLink } from '../../services/PassThrough'
import { rolesFor, presetRole, splitRecords, whoLine, EMPTY_SUMMARY } from '../../services/PassView'

/**
 * Payment screen > "What was this?" > "Not my money": start a record or add to an open one. Nothing is saved
 * until the amounts are confirmed. onDone(recordId) after saving.
 */
export default function NotMyMoney({ tx, onDone, onClose }) {
  const styles = usePassStyles()
  const [state, setState] = useState(null)
  // { step: 'choose' } | { step: 'details' } | { step: 'amounts', summary, fields?, newDate? }
  const [at, setAt] = useState({ step: 'choose' })
  const run = usePassWrite()

  useEffect(() => {
    let alive = true
    fetchPass().then(next => { if (alive) setState(next) }).catch(e => console.error('Could not load records', e))
    return () => { alive = false }
  }, [])

  if (!state) return null
  const roles = rolesFor(tx.type)
  const fallback = tx.type === 'DEBIT' ? ROLE.LENT : ROLE.RETURNED
  const available = availableToLink(tx.id, state.legs, state.txs, fallback)
  const { open } = splitRecords(state.summaries)

  const save = async ({ role, principal, extra }) => {
    const { summary, fields, newDate } = at
    onClose()
    let created = null
    const result = await run(async () => {
      let id = summary.id
      if (fields) {
        const made = await createRecord(fields)
        if (!made.ok) return made
        id = created = made.id
      }
      const added = await addLeg(id, { role, principal, extra, transactionId: tx.id })
      // Never leave an empty record behind when its first payment could not be added.
      if (!added.ok && created) await deleteRecord(created)
      return added.ok ? { ok: true, id } : added
    }, { newDate })
    if (result.ok) onDone(result.id)
  }

  if (at.step === 'details') {
    return (
      <RecordForm saveLabel="Next: check amounts" onClose={onClose}
        onSave={(fields, { newDate }) => setAt({ step: 'amounts', summary: EMPTY_SUMMARY, fields, newDate })} />
    )
  }
  if (at.step === 'amounts') {
    return (
      <LegForm title={at.fields ? at.fields.title : at.summary.record.title} summary={at.summary} roles={roles}
        role={presetRole(tx.type, at.fields ? null : at.summary)} tx={tx} available={available} saveLabel="Save"
        onClose={onClose} onSave={save} />
    )
  }
  return (
    <Sheet visible onClose={onClose} title="Not my money">
      <Text style={styles.note}>For money you borrowed for someone, passed on, got back or repaid. The part you add stops counting as your spending or income. Account balances stay the same.</Text>
      {available > 0 ? (
        <>
          {open.map(s => (
            <ListRow key={s.id} icon="repeat-outline" title={s.record.title} subtitle={whoLine(s.record) || 'Add to this record'}
              accessibilityLabel={`Add to ${s.record.title}`} onPress={() => setAt({ step: 'amounts', summary: s })} />
          ))}
          <Button title="Start a new record" variant="primary" onPress={() => setAt({ step: 'details' })} />
        </>
      ) : <Text style={styles.text}>None of this payment is left to add. It may already be in a record, or be split so that your share is zero.</Text>}
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}
