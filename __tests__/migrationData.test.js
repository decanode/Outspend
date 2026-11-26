// A real upgrade of a filled v4 database: every old value must survive and the new columns start empty.
import { Database } from '@nozbe/watermelondb'
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs'
import { appSchema, tableSchema } from '@nozbe/watermelondb'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'
const Transaction = require('../src/db/models/Transaction').default
const CreditCard = require('../src/db/models/CreditCard').default

const V5 = {
  transactions: ['to_account_id', 'cash_rule', 'dup_state', 'dup_of', 'sms_sender', 'captured_via'],
  credit_cards: ['opening_due', 'opening_due_at'],
}

const schemaV4 = appSchema({
  version: 4,
  tables: Object.values(schema.tables).map(t =>
    tableSchema({ name: t.name, columns: t.columnArray.filter(c => !(V5[t.name] || []).includes(c.name)) })),
})

const options = { useWebWorker: false, useIncrementalIndexedDB: false }

test('upgrading a v4 database keeps every row and value', async () => {
  const before = new LokiJSAdapter({
    ...options,
    schema: schemaV4,
    migrations: { ...migrations, sortedMigrations: migrations.sortedMigrations.filter(m => m.toVersion <= 4), maxVersion: 4 },
    dbName: 'upgrade',
  })
  const old = new Database({ adapter: before, modelClasses: [Transaction, CreditCard] })
  const row = { id: 't1', amount: 2000, merchant: 'ATM', type: 'DEBIT', timestamp: 5, source: 'SMS', external_id: 'sms_x', needs_review: false, is_deleted: false, my_share: 500 }
  await old.write(async () => {
    await old.collections.get('transactions').create(r => {
      r._raw.id = row.id
      for (const [k, v] of Object.entries(row)) if (k !== 'id') r._setRaw(k, v)
    })
    await old.collections.get('credit_cards').create(r => { r._raw.id = 'c1'; r._setRaw('name', 'Card'); r._setRaw('limit', 100) })
  })

  const upgraded = new Database({ adapter: await before.testClone({ schema, migrations }), modelClasses: [Transaction, CreditCard] })
  const tx = await upgraded.collections.get('transactions').find('t1')
  for (const [k, v] of Object.entries(row)) if (k !== 'id') expect(tx[k]).toBe(v)
  for (const k of V5.transactions) expect(tx[k] ?? null).toBeNull()
  const card = await upgraded.collections.get('credit_cards').find('c1')
  expect(card).toMatchObject({ name: 'Card', limit: 100 })
  expect(card.opening_due ?? null).toBeNull()

  // The new columns can be written after the upgrade.
  await upgraded.write(() => tx.update(r => { r.to_account_id = 'a1'; r.dup_state = 'KEPT' }))
  expect(tx).toMatchObject({ to_account_id: 'a1', dup_state: 'KEPT' })
})
