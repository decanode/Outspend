import { schemaMigrations, addColumns, createTable } from '@nozbe/watermelondb/Schema/migrations'

export default schemaMigrations({
  migrations: [
    {
      toVersion: 12,
      steps: [
        addColumns({
          table: 'assets',
          columns: [
            { name: 'monthly_amount', type: 'number', isOptional: true },
            { name: 'day_of_month', type: 'number', isOptional: true },
            { name: 'rate', type: 'number', isOptional: true },
            { name: 'value_as_of', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 11,
      steps: [
        addColumns({
          table: 'loans',
          columns: [
            { name: 'interest_rate', type: 'number', isOptional: true },
            { name: 'started_at', type: 'number', isOptional: true },
          ],
        }),
        createTable({
          name: 'assets',
          columns: [
            { name: 'type', type: 'string' },
            { name: 'label', type: 'string' },
            { name: 'value', type: 'number' },
            { name: 'updated_at', type: 'number' },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 10,
      steps: [
        addColumns({ table: 'transactions', columns: [{ name: 'link_source', type: 'string', isOptional: true }] }),
        addColumns({
          table: 'accounts',
          columns: [
            { name: 'bank', type: 'string', isOptional: true },
            { name: 'aliases', type: 'string', isOptional: true },
            { name: 'card_digits', type: 'string', isOptional: true },
            { name: 'no_balance', type: 'boolean', isOptional: true },
          ],
        }),
        addColumns({
          table: 'credit_cards',
          columns: [
            { name: 'bank', type: 'string', isOptional: true },
            { name: 'aliases', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 9,
      steps: [
        addColumns({
          table: 'subscriptions',
          columns: [
            { name: 'cancelled_at', type: 'number', isOptional: true },
            { name: 'trial_end', type: 'number', isOptional: true },
            { name: 'checked_at', type: 'number', isOptional: true },
          ],
        }),
        createTable({
          name: 'loans',
          columns: [
            { name: 'lender', type: 'string' },
            { name: 'borrowed', type: 'number', isOptional: true },
            { name: 'emi_amount', type: 'number', isOptional: true },
            { name: 'due_day', type: 'number', isOptional: true },
            { name: 'end_date', type: 'number', isOptional: true },
            { name: 'subscription_id', type: 'string', isOptional: true },
            { name: 'card_id', type: 'string', isOptional: true },
            { name: 'in_card_dues', type: 'boolean', isOptional: true },
            { name: 'owed_amount', type: 'number', isOptional: true },
            { name: 'owed_at', type: 'number', isOptional: true },
            { name: 'remind', type: 'boolean', isOptional: true },
            { name: 'closed_at', type: 'number', isOptional: true },
            { name: 'created_at', type: 'number' },
          ],
        }),
        createTable({
          name: 'loan_payments',
          columns: [
            { name: 'loan_id', type: 'string', isIndexed: true },
            { name: 'transaction_id', type: 'string' },
            { name: 'principal', type: 'number', isOptional: true },
            { name: 'interest', type: 'number', isOptional: true },
            { name: 'fee', type: 'number', isOptional: true },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 8,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [{ name: 'gain_amount', type: 'number', isOptional: true }],
        }),
      ],
    },
    {
      toVersion: 7,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [{ name: 'pass_amount', type: 'number', isOptional: true }],
        }),
        createTable({
          name: 'pass_records',
          columns: [
            { name: 'title', type: 'string' },
            { name: 'person', type: 'string', isOptional: true },
            { name: 'lender', type: 'string', isOptional: true },
            { name: 'lender_card_id', type: 'string', isOptional: true },
            { name: 'in_card_dues', type: 'boolean', isOptional: true },
            { name: 'return_date', type: 'number', isOptional: true },
            { name: 'repay_date', type: 'number', isOptional: true },
            { name: 'reopened', type: 'boolean' },
            { name: 'written_off', type: 'number', isOptional: true },
            { name: 'written_off_at', type: 'number', isOptional: true },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
          ],
        }),
        createTable({
          name: 'pass_legs',
          columns: [
            { name: 'record_id', type: 'string', isIndexed: true },
            { name: 'role', type: 'string' },
            { name: 'principal', type: 'number' },
            { name: 'extra', type: 'number' },
            { name: 'transaction_id', type: 'string', isOptional: true },
            { name: 'timestamp', type: 'number' },
            { name: 'is_hand', type: 'boolean' },
            { name: 'mirror_id', type: 'string', isOptional: true },
            { name: 'not_same', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 6,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'kind', type: 'string', isOptional: true },
            { name: 'kind_source', type: 'string', isOptional: true },
            { name: 'category_sub', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'merchant_rules',
          columns: [
            { name: 'kind', type: 'string', isOptional: true },
            { name: 'category_sub', type: 'string', isOptional: true },
          ],
        }),
        createTable({
          name: 'categories',
          columns: [
            { name: 'value', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'icon', type: 'string', isOptional: true },
            { name: 'color_slot', type: 'number' },
            { name: 'is_custom', type: 'boolean' },
            { name: 'is_hidden', type: 'boolean' },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 5,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'to_account_id', type: 'string', isOptional: true },
            { name: 'cash_rule', type: 'string', isOptional: true },
            { name: 'dup_state', type: 'string', isOptional: true },
            { name: 'dup_of', type: 'string', isOptional: true },
            { name: 'sms_sender', type: 'string', isOptional: true },
            { name: 'captured_via', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'credit_cards',
          columns: [
            { name: 'opening_due', type: 'number', isOptional: true },
            { name: 'opening_due_at', type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 4,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [{ name: 'currency', type: 'string', isOptional: true }],
        }),
      ],
    },
    {
      toVersion: 3,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'transfer', type: 'string', isOptional: true },
            { name: 'tags', type: 'string', isOptional: true },
            { name: 'my_share', type: 'number', isOptional: true },
          ],
        }),
        createTable({
          name: 'budgets',
          columns: [
            { name: 'category', type: 'string' },
            { name: 'amount', type: 'number' },
            { name: 'created_at', type: 'number' },
          ],
        }),
        createTable({
          name: 'goals',
          columns: [
            { name: 'name', type: 'string' },
            { name: 'target_amount', type: 'number' },
            { name: 'saved_amount', type: 'number' },
            { name: 'target_date', type: 'number' },
            { name: 'created_at', type: 'number' },
          ],
        }),
        createTable({
          name: 'splits',
          columns: [
            { name: 'transaction_id', type: 'string', isIndexed: true },
            { name: 'person', type: 'string' },
            { name: 'amount', type: 'number' },
            { name: 'is_settled', type: 'boolean' },
            { name: 'settled_at', type: 'number', isOptional: true },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 2,
      steps: [
        addColumns({
          table: 'transactions',
          columns: [
            { name: 'is_deleted', type: 'boolean' },
            { name: 'account_id', type: 'string', isOptional: true },
            { name: 'card_id', type: 'string', isOptional: true },
            { name: 'last4', type: 'string', isOptional: true },
            { name: 'payment_mode', type: 'string', isOptional: true },
            { name: 'receipt_path', type: 'string', isOptional: true },
            { name: 'notes', type: 'string', isOptional: true },
            { name: 'merchant_rule_id', type: 'string', isOptional: true },
            { name: 'linked_transaction_id', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
          ],
        }),
        addColumns({
          table: 'credit_cards',
          columns: [
            { name: 'last4', type: 'string', isOptional: true },
            { name: 'billing_day', type: 'number', isOptional: true },
          ],
        }),
        addColumns({
          table: 'subscriptions',
          columns: [
            { name: 'merchant', type: 'string', isOptional: true },
            { name: 'is_active', type: 'boolean' },
            { name: 'detected_from_tx_id', type: 'string', isOptional: true },
            { name: 'notification_id', type: 'string', isOptional: true },
          ],
        }),
        createTable({
          name: 'accounts',
          columns: [
            { name: 'name', type: 'string' },
            { name: 'type', type: 'string' },
            { name: 'balance', type: 'number' },
            { name: 'last_reconciled_at', type: 'number' },
            { name: 'last4', type: 'string', isOptional: true },
            { name: 'created_at', type: 'number' },
          ],
        }),
      ],
    },
  ],
})
