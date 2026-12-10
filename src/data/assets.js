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

// A monthly amount of 0 or nothing means "none": the day and rate that go with it are dropped too.
const extras = ({ monthly_amount: monthly, day_of_month: day, rate }) => {
  const on = typeof monthly === 'number' && monthly > 0
  return { monthly_amount: on ? monthly : null, day_of_month: on ? day : null, rate: typeof rate === 'number' && rate > 0 ? rate : null }
}

const write = (a, fields, now) => {
  const more = extras(fields)
  a.type = fields.type
  a.label = fields.label.trim()
  a.value = fields.value // what it is worth now, as typed: growth is counted from this moment
  a.monthly_amount = more.monthly_amount
  a.day_of_month = more.day_of_month
  a.rate = more.rate
  a.value_as_of = now
  a.updated_at = now
}

export const createAsset = async (fields) => {
  check(fields)
  const now = Date.now()
  return database.write(() => assets().create(a => {
    write(a, fields, now)
    a.created_at = now
  }))
}

export const updateAsset = async (id, fields) => {
  check(fields)
  return database.write(async () => {
    const row = await assets().find(id)
    await row.update(a => write(a, fields, Date.now()))
  })
}

export const deleteAsset = (id) => database.write(async () => {
  const row = await assets().find(id)
  await row.destroyPermanently()
})
