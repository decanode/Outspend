import React, { useState, useCallback } from 'react'
import { Alert } from 'react-native'
import { Snackbar } from './ui'
import { isPassRow } from '../services/MoneyKind'
import { PASS_ROW_NOTE } from '../services/KindView'
import { deletedMessage } from '../services/PassView'
import { buzz } from '../services/Haptics'
import { softDeleteTransaction, restoreTransaction } from '../data/transactions'

/** Soft-delete a transaction and offer Undo. Returns [requestDelete, <Snackbar/>]. */
export default function useDeleteWithUndo() {
  const [deleted, setDeleted] = useState(null)

  const requestDelete = useCallback(async (tx) => {
    if (isPassRow(tx)) {
      Alert.alert('Cannot delete this', PASS_ROW_NOTE)
      return
    }
    await softDeleteTransaction(tx)
    buzz()
    setDeleted(tx)
  }, [])

  const dismiss = useCallback(() => setDeleted(null), [])
  const undo = useCallback(async () => {
    if (deleted) await restoreTransaction(deleted)
    setDeleted(null)
  }, [deleted])

  const node = (
    <Snackbar
      message={deleted ? deletedMessage(deleted) : null}
      actionLabel="Undo"
      onAction={undo}
      onDismiss={dismiss}
    />
  )
  return [requestDelete, node]
}
