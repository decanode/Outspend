import { stepsForMigration } from '@nozbe/watermelondb/Schema/migrations/stepsForMigration'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'

// Column sets exactly as shipped in schema v1 (commit 7af465e) and v2.
const V1 = {
  transactions: ['amount', 'merchant', 'type', 'timestamp', 'category', 'source', 'raw_text', 'external_id', 'needs_review'],
  merchant_rules: ['pattern', 'mapped_merchant', 'category'],
  credit_cards: ['name', 'limit', 'current_spend'],
  subscriptions: ['name', 'amount', 'billing_cycle', 'next_billing_date'],
}
const V2_TRANSACTIONS_EXTRA = ['is_deleted', 'account_id', 'card_id', 'last4', 'payment_mode', 'receipt_path', 'notes', 'merchant_rule_id', 'linked_transaction_id', 'created_at', 'updated_at']

const V5_TRANSACTIONS = ['to_account_id', 'cash_rule', 'dup_state', 'dup_of', 'sms_sender', 'captured_via']
const V5_CARDS = ['opening_due', 'opening_due_at']
const V6_TRANSACTIONS = ['kind', 'kind_source', 'category_sub']
const V6_RULES = ['kind', 'category_sub']

const collect = (steps) => {
  const added = {}
  const created = {}
  for (const step of steps) {
    if (step.type === 'add_columns') added[step.table] = (added[step.table] || []).concat(step.columns)
    if (step.type === 'create_table') created[step.schema.name] = step.schema.columnArray
  }
  return { added, created }
}

const sameAsSchema = (table, cols) => {
  const defs = schema.tables[table].columns
  expect(cols.map(c => c.name).sort()).toEqual(Object.keys(defs).sort())
  for (const c of cols) {
    expect(defs[c.name].type).toBe(c.type)
    expect(!!defs[c.name].isOptional).toBe(!!c.isOptional)
  }
}

describe('schema migrations', () => {
  test('schema is at v12', () => expect(schema.version).toBe(12))

  test('v10 -> v11 adds two optional loan columns and the assets table, nothing else', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 10, toVersion: 11 })
    expect(steps.map(s => s.type)).toEqual(['add_columns', 'create_table'])
    const { added, created } = collect(steps)
    expect(added).toEqual({ loans: [{ name: 'interest_rate', type: 'number', isOptional: true }, { name: 'started_at', type: 'number', isOptional: true }] })
    for (const c of added.loans) expect(schema.tables.loans.columns[c.name]).toMatchObject({ type: c.type, isOptional: true })
    expect(Object.keys(created)).toEqual(['assets'])
    // The table as it was created in v11; v12 added four optional columns to it.
    expect(created.assets.map(c => c.name).sort()).toEqual(['created_at', 'label', 'type', 'updated_at', 'value'])
  })

  test('v11 -> v12 only adds four optional columns to assets', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 11, toVersion: 12 })
    expect(steps.map(s => s.type)).toEqual(['add_columns'])
    const { added } = collect(steps)
    expect(Object.keys(added)).toEqual(['assets'])
    expect(added.assets.map(c => c.name)).toEqual(['monthly_amount', 'day_of_month', 'rate', 'value_as_of'])
    for (const c of added.assets) {
      expect(c).toMatchObject({ type: 'number', isOptional: true })
      expect(schema.tables.assets.columns[c.name]).toMatchObject({ type: 'number', isOptional: true })
    }
  })

  test('v9 -> v10 only adds the optional account-matching columns', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 9, toVersion: 10 })
    expect(steps.map(s => s.type)).toEqual(['add_columns', 'add_columns', 'add_columns'])
    const { added } = collect(steps)
    expect(Object.fromEntries(Object.entries(added).map(([t, cols]) => [t, cols.map(c => c.name)]))).toEqual({
      transactions: ['link_source'], accounts: ['bank', 'aliases', 'card_digits', 'no_balance'], credit_cards: ['bank', 'aliases'],
    })
    for (const [table, cols] of Object.entries(added)) {
      for (const c of cols) {
        expect(c.isOptional).toBe(true)
        expect(schema.tables[table].columns[c.name]).toMatchObject({ type: c.type, isOptional: true })
      }
    }
  })

  test('v7 -> v8 only adds the optional profit-part column', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 7, toVersion: 8 })
    expect(steps.map(s => s.type)).toEqual(['add_columns'])
    expect(collect(steps).added).toEqual({ transactions: [{ name: 'gain_amount', type: 'number', isOptional: true }] })
    expect(schema.tables.transactions.columns.gain_amount).toMatchObject({ type: 'number', isOptional: true })
  })

  test('v6 -> v7 only adds one optional column and the two passing-through tables', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 6, toVersion: 7 })
    expect(steps.map(s => s.type)).toEqual(['add_columns', 'create_table', 'create_table'])
    const { added, created } = collect(steps)
    expect(added.transactions).toEqual([{ name: 'pass_amount', type: 'number', isOptional: true }])
    expect(Object.keys(created)).toEqual(['pass_records', 'pass_legs'])
    sameAsSchema('pass_records', created.pass_records)
    sameAsSchema('pass_legs', created.pass_legs)
  })

  test('v5 -> v6 only adds optional columns and the categories table', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 5, toVersion: 6 })
    expect(steps.map(s => s.type)).toEqual(['add_columns', 'add_columns', 'create_table'])
    const { added, created } = collect(steps)
    expect(added.transactions.map(c => c.name).sort()).toEqual([...V6_TRANSACTIONS].sort())
    expect(added.merchant_rules.map(c => c.name).sort()).toEqual([...V6_RULES].sort())
    for (const [table, cols] of Object.entries(added)) {
      for (const c of cols) {
        expect(c.isOptional).toBe(true)
        expect(schema.tables[table].columns[c.name]).toMatchObject({ type: c.type, isOptional: true })
      }
    }
    expect(Object.keys(created)).toEqual(['categories'])
    sameAsSchema('categories', created.categories)
  })

  test('v4 -> v5 only adds optional columns, matching the schema', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 4, toVersion: 5 })
    expect(steps.map(s => s.type)).toEqual(['add_columns', 'add_columns'])
    const { added } = collect(steps)
    expect(added.transactions.map(c => c.name).sort()).toEqual([...V5_TRANSACTIONS].sort())
    expect(added.credit_cards.map(c => c.name).sort()).toEqual([...V5_CARDS].sort())
    for (const [table, cols] of Object.entries(added)) {
      for (const c of cols) {
        expect(c.isOptional).toBe(true)
        expect(schema.tables[table].columns[c.name]).toMatchObject({ type: c.type, isOptional: true })
      }
    }
  })

  test('v1 -> v2 adds every v2 column and the accounts table', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 1, toVersion: 2 })
    const { added, created } = collect(steps)
    const v2Tx = Object.keys(schema.tables.transactions.columns).filter(c => !V1.transactions.includes(c) && !['transfer', 'tags', 'my_share', 'currency', ...V5_TRANSACTIONS, ...V6_TRANSACTIONS, 'pass_amount', 'gain_amount', 'link_source'].includes(c))
    expect((added.transactions || []).map(c => c.name).sort()).toEqual(v2Tx.sort())
    expect(v2Tx.sort()).toEqual([...V2_TRANSACTIONS_EXTRA].sort())
    expect(Object.keys(created)).toEqual(['accounts'])
    // The columns added to accounts in v10 come from that migration, not from this one.
    const v10 = collect(stepsForMigration({ migrations, fromVersion: 9, toVersion: 10 })).added.accounts
    sameAsSchema('accounts', [...created.accounts, ...v10])
  })

  test('v2 -> v3 adds transfer/tags/my_share and the budgets, goals, splits tables', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 2, toVersion: 3 })
    const { added, created } = collect(steps)
    expect(added.transactions.map(c => c.name).sort()).toEqual(['my_share', 'tags', 'transfer'])
    for (const c of added.transactions) {
      expect(schema.tables.transactions.columns[c.name].type).toBe(c.type)
      expect(!!schema.tables.transactions.columns[c.name].isOptional).toBe(!!c.isOptional)
    }
    expect(Object.keys(created).sort()).toEqual(['budgets', 'goals', 'splits'])
    for (const [table, cols] of Object.entries(created)) sameAsSchema(table, cols)
  })

  test('v3 -> v4 adds the optional currency column', () => {
    const { added } = collect(stepsForMigration({ migrations, fromVersion: 3, toVersion: 4 }))
    expect(added.transactions).toEqual([{ name: 'currency', type: 'string', isOptional: true }])
    expect(schema.tables.transactions.columns.currency).toMatchObject({ type: 'string', isOptional: true })
  })

  test('a fresh v1 install can reach the newest version in one go', () => {
    const steps = stepsForMigration({ migrations, fromVersion: 1, toVersion: schema.version })
    expect(steps).toBeTruthy()
    const { added, created } = collect(steps)
    const allNewTx = Object.keys(schema.tables.transactions.columns).filter(c => !V1.transactions.includes(c))
    expect(added.transactions.map(c => c.name).sort()).toEqual(allNewTx.sort())
    expect(Object.keys(created).sort()).toEqual(['accounts', 'assets', 'budgets', 'categories', 'goals', 'loan_payments', 'loans', 'pass_legs', 'pass_records', 'splits'])
  })
})
