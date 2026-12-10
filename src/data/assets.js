// N23 reads and writes for what the user owns. Nothing here touches a transaction.
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { assetProblem } from '../services/Assets'

const assets = () => col('assets')

export const observeAssets = () => watch(assets().query())
export const fetchAssets = async () => (await assets().query().fetch()).map(toPlain)

const check = (fields) => {
  const problem = assetProblem(fields)
  if (problem) throw new Error(problem)
}

export const createAsset = async ({ type, label, value }) => {
  check({ type, label, value })
  const now = Date.now()
  return database.write(() => assets().create(a => {
    a.type = type
    a.label = label.trim()
    a.value = value
    a.updated_at = now
    a.created_at = now
  }))
}

export const updateAsset = async (id, { type, label, value }) => {
  check({ type, label, value })
  return database.write(async () => {
    const row = await assets().find(id)
    await row.update(a => {
      a.type = type
      a.label = label.trim()
      a.value = value
      a.updated_at = Date.now()
    })
  })
}

export const deleteAsset = (id) => database.write(async () => {
  const row = await assets().find(id)
  await row.destroyPermanently()
})
