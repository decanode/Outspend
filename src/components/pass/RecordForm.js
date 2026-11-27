import React, { useEffect, useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Field, Button, Chip, DateField } from '../ui'
import { col, toPlain } from '../../data/util'
import { recordFormError, DUES_QUESTION, DUES_HELP } from '../../services/PassView'
import { toDateInput, parseDateInput } from '../../utils/format'
import usePassStyles from './styles'

const NOON = () => new Date(2000, 0, 1, 12).getTime()

const DueDate = ({ label, setLabel, value, onChange }) => {
  const styles = usePassStyles()
  return (
    <View style={styles.block}>
      <DateField label={label} placeholder={setLabel} value={value ? toDateInput(value) : ''}
        onChange={(v) => onChange(parseDateInput(v, NOON()))} />
      {value ? <Button title="Remove this date" variant="ghost" onPress={() => onChange(null)} /> : null}
    </View>
  )
}

/** Create or edit a record. onSave(fields, { newDate }) gets fields ready for data/pass. */
export default function RecordForm({ record = null, saveLabel = 'Save', onSave, onClose }) {
  const styles = usePassStyles()
  const was = record || {}
  const [title, setTitle] = useState(was.title || '')
  const [person, setPerson] = useState(was.person || '')
  const [lender, setLender] = useState(was.lender || '')
  const [cardId, setCardId] = useState(was.lender_card_id || null)
  const [inDues, setInDues] = useState(was.in_card_dues === true || was.in_card_dues === false ? was.in_card_dues : null)
  const [returnDate, setReturnDate] = useState(was.return_date || null)
  const [repayDate, setRepayDate] = useState(was.repay_date || null)
  const [cards, setCards] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    col('credit_cards').query().fetch()
      .then(rows => { if (alive) setCards(rows.map(toPlain)) })
      .catch(e => console.error('Could not load cards', e))
    return () => { alive = false }
  }, [])

  const pickCard = (id) => {
    if (id !== cardId) setInDues(null)
    setCardId(id)
  }

  const submit = () => {
    const problem = recordFormError({ title, cardId, inDues })
    if (problem) return setError(problem)
    const newDate = (!!returnDate && returnDate !== was.return_date) || (!!repayDate && repayDate !== was.repay_date)
    onSave({
      title, person, lender, lender_card_id: cardId, in_card_dues: cardId ? inDues : null,
      return_date: returnDate, repay_date: repayDate,
    }, { newDate })
  }

  return (
    <Sheet visible onClose={onClose} title={record ? 'Edit details' : 'New passing-through record'}>
      <Field label="Name for this record" value={title} onChangeText={setTitle} placeholder="Loan for a friend" style={styles.block} />
      <Field label="Who got the money (optional)" value={person} onChangeText={setPerson} placeholder="Asha" style={styles.block} />
      <Field label="Who lent it (optional)" value={lender} onChangeText={setLender} placeholder="A bank, a person or a card" style={styles.block} />
      {cards.length ? (
        <View style={styles.block}>
          <Text style={styles.label}>If it came from one of your cards, choose it</Text>
          <View style={styles.wrap}>
            <Chip label="Not one of these" selected={!cardId} onPress={() => pickCard(null)} />
            {cards.map(c => <Chip key={c.id} label={c.name} selected={cardId === c.id} onPress={() => pickCard(c.id)} />)}
          </View>
          {cardId ? (
            <View>
              <Text style={styles.strong}>{DUES_QUESTION}</Text>
              <Text style={styles.note}>{DUES_HELP}</Text>
              <View style={styles.wrap}>
                <Chip label="Yes, it is included" selected={inDues === true} onPress={() => setInDues(true)} />
                <Chip label="No, it is not" selected={inDues === false} onPress={() => setInDues(false)} />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      <DueDate label="When should it come back? (optional)" setLabel="Set a return date" value={returnDate} onChange={setReturnDate} />
      <DueDate label="When will you repay? (optional)" setLabel="Set a repay date" value={repayDate} onChange={setRepayDate} />
      <Text style={styles.note}>With a date, you get a reminder on this phone at 9 in the morning that day.</Text>
      {error ? <Text style={styles.error} accessibilityLiveRegion="assertive">{error}</Text> : null}
      <Button title={saveLabel} onPress={submit} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}
