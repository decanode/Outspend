import { appSchema, tableSchema } from '@nozbe/watermelondb'

export default appSchema({
  version: 12,
  tables: [
    tableSchema({
      // N19 the user's own borrowing. See services/Loans.js. Money passed on stays in pass_records.
      name: 'loans',
      columns: [
        { name: 'lender', type: 'string' },
        { name: 'borrowed', type: 'number', isOptional: true },
        { name: 'emi_amount', type: 'number', isOptional: true },
        { name: 'due_day', type: 'number', isOptional: true }, // day of month
        { name: 'end_date', type: 'number', isOptional: true },
        { name: 'subscription_id', type: 'string', isOptional: true }, // tracked EMI
        { name: 'card_id', type: 'string', isOptional: true },
        { name: 'in_card_dues', type: 'boolean', isOptional: true }, // null = yes, when a card is linked
        { name: 'owed_amount', type: 'number', isOptional: true }, // the lender's statement figure (null = not known)
        { name: 'owed_at', type: 'number', isOptional: true }, // the date of that figure
        { name: 'remind', type: 'boolean', isOptional: true },
        { name: 'closed_at', type: 'number', isOptional: true },
        { name: 'interest_rate', type: 'number', isOptional: true }, // yearly percent, for the Voyage leak and the estimate
        { name: 'started_at', type: 'number', isOptional: true }, // first EMI date, for how much of the tenure is behind
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      // N23 Voyage: what the user owns beyond the bank accounts the app already tracks. See services/Assets.js.
      name: 'assets',
      columns: [
        { name: 'type', type: 'string' },
        { name: 'label', type: 'string' },
        { name: 'value', type: 'number' }, // what it was worth on value_as_of, as typed
        { name: 'monthly_amount', type: 'number', isOptional: true }, // a SIP, RD or pension top-up added every month
        { name: 'day_of_month', type: 'number', isOptional: true }, // 1 to 31; a short month uses its last day
        { name: 'rate', type: 'number', isOptional: true }, // yearly percent, for a deposit or fund that pays interest
        { name: 'value_as_of', type: 'number', isOptional: true }, // when the value was typed; the growth is counted from here
        { name: 'updated_at', type: 'number' },
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      // Payments the user linked to a loan. A null part is not known, never zero.
      name: 'loan_payments',
      columns: [
        { name: 'loan_id', type: 'string', isIndexed: true },
        { name: 'transaction_id', type: 'string' },
        { name: 'principal', type: 'number', isOptional: true },
        { name: 'interest', type: 'number', isOptional: true },
        { name: 'fee', type: 'number', isOptional: true },
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      // N10 money passing through. See services/PassThrough.js.
      name: 'pass_records',
      columns: [
        { name: 'title', type: 'string' },
        { name: 'person', type: 'string', isOptional: true },
        { name: 'lender', type: 'string', isOptional: true },
        { name: 'lender_card_id', type: 'string', isOptional: true },
        { name: 'in_card_dues', type: 'boolean', isOptional: true }, // null = yes, when the lender is a card
        { name: 'return_date', type: 'number', isOptional: true },
        { name: 'repay_date', type: 'number', isOptional: true },
        { name: 'reopened', type: 'boolean' }, // the user reopened a balanced record
        { name: 'written_off', type: 'number', isOptional: true },
        { name: 'written_off_at', type: 'number', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'pass_legs',
      columns: [
        { name: 'record_id', type: 'string', isIndexed: true },
        { name: 'role', type: 'string' }, // BORROWED | LENT | RETURNED | REPAID
        { name: 'principal', type: 'number' },
        { name: 'extra', type: 'number' }, // interest or fee
        { name: 'transaction_id', type: 'string', isOptional: true }, // null for a hand-entered leg
        { name: 'timestamp', type: 'number' },
        { name: 'is_hand', type: 'boolean' },
        { name: 'mirror_id', type: 'string', isOptional: true }, // row that moves an account for a hand leg
        { name: 'not_same', type: 'string', isOptional: true }, // payment ids the user said are different
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'transactions',
      columns: [
        { name: 'amount', type: 'number' },
        { name: 'merchant', type: 'string' },
        { name: 'type', type: 'string' }, // DEBIT, CREDIT, REFUND
        { name: 'timestamp', type: 'number', isIndexed: true },
        { name: 'category', type: 'string', isOptional: true },
        { name: 'source', type: 'string' }, // SMS, NOTIFICATION, GMAIL, MANUAL, VOICE, VERIFIED_SMS, VERIFIED_NOTIFICATION
        { name: 'raw_text', type: 'string', isOptional: true },
        { name: 'external_id', type: 'string', isOptional: true, isIndexed: true },
        { name: 'needs_review', type: 'boolean' },
        { name: 'is_deleted', type: 'boolean' },
        { name: 'account_id', type: 'string', isOptional: true },
        { name: 'card_id', type: 'string', isOptional: true },
        { name: 'last4', type: 'string', isOptional: true },
        { name: 'payment_mode', type: 'string', isOptional: true }, // UPI, CARD, NEFT, ATM...
        { name: 'receipt_path', type: 'string', isOptional: true },
        { name: 'notes', type: 'string', isOptional: true },
        { name: 'merchant_rule_id', type: 'string', isOptional: true },
        { name: 'linked_transaction_id', type: 'string', isOptional: true }, // refund -> original debit
        { name: 'transfer', type: 'string', isOptional: true }, // AUTO | USER | NOT (null = not evaluated)
        { name: 'tags', type: 'string', isOptional: true }, // comma separated, lowercase
        { name: 'my_share', type: 'number', isOptional: true }, // your part of a split payment
        { name: 'currency', type: 'string', isOptional: true }, // ISO code when NOT the home currency (null = home)
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'to_account_id', type: 'string', isOptional: true }, // cash account that receives a withdrawal
        { name: 'cash_rule', type: 'string', isOptional: true }, // HISTORY = the user applied the cash rule to an old row
        { name: 'dup_state', type: 'string', isOptional: true }, // SUSPECT | MERGED (hidden) | KEPT (user: both real)
        { name: 'dup_of', type: 'string', isOptional: true }, // the payment this may repeat
        { name: 'sms_sender', type: 'string', isOptional: true },
        { name: 'captured_via', type: 'string', isOptional: true }, // LIVE | INBOX | SHARED
        { name: 'kind', type: 'string', isOptional: true }, // money kind that was chosen (null = decided by the old rules)
        { name: 'kind_source', type: 'string', isOptional: true }, // USER (this payment) | RULE (its payee's usual kind)
        { name: 'category_sub', type: 'string', isOptional: true }, // food sub-type id
        { name: 'pass_amount', type: 'number', isOptional: true }, // part held by passing-through records; counts nowhere
        { name: 'gain_amount', type: 'number', isOptional: true }, // profit part of investment money coming back; counts as income
        { name: 'link_source', type: 'string', isOptional: true }, // N21 account link: AUTO (the app) | USER (chosen, never changed)
      ]
    }),
    tableSchema({
      name: 'merchant_rules',
      columns: [
        { name: 'pattern', type: 'string' }, // substring, or /regex/ ; matched against merchant + raw text
        { name: 'mapped_merchant', type: 'string' },
        { name: 'category', type: 'string', isOptional: true },
        { name: 'kind', type: 'string', isOptional: true }, // this payee's usual money kind
        { name: 'category_sub', type: 'string', isOptional: true },
      ]
    }),
    tableSchema({
      // Categories the user added, and renamed or hidden built-ins. See constants/categories.js.
      name: 'categories',
      columns: [
        { name: 'value', type: 'string' }, // what rows store in `category`; never changes
        { name: 'name', type: 'string' }, // label shown
        { name: 'icon', type: 'string', isOptional: true },
        { name: 'color_slot', type: 'number' },
        { name: 'is_custom', type: 'boolean' },
        { name: 'is_hidden', type: 'boolean' },
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'credit_cards',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'limit', type: 'number' },
        { name: 'current_spend', type: 'number' },
        { name: 'last4', type: 'string', isOptional: true },
        { name: 'billing_day', type: 'number', isOptional: true }, // day of month the cycle starts
        { name: 'opening_due', type: 'number', isOptional: true }, // amount owed at opening_due_at (null = not set)
        { name: 'opening_due_at', type: 'number', isOptional: true },
        { name: 'bank', type: 'string', isOptional: true }, // N21: used to recognise its messages
        { name: 'aliases', type: 'string', isOptional: true }, // short names, comma separated
      ]
    }),
    tableSchema({
      name: 'subscriptions',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'amount', type: 'number' },
        { name: 'billing_cycle', type: 'string' }, // MONTHLY, YEARLY
        { name: 'next_billing_date', type: 'number' },
        { name: 'merchant', type: 'string', isOptional: true },
        { name: 'is_active', type: 'boolean' },
        { name: 'detected_from_tx_id', type: 'string', isOptional: true },
        { name: 'notification_id', type: 'string', isOptional: true },
        { name: 'cancelled_at', type: 'number', isOptional: true }, // N20: marked cancelled; kept as history
        { name: 'trial_end', type: 'number', isOptional: true },
        { name: 'checked_at', type: 'number', isOptional: true }, // "Still using it?" last answered or dismissed
      ]
    }),
    tableSchema({
      name: 'accounts',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'type', type: 'string' }, // SAVINGS, WALLET, CASH
        { name: 'balance', type: 'number' }, // balance as of last_reconciled_at
        { name: 'last_reconciled_at', type: 'number' },
        { name: 'last4', type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'bank', type: 'string', isOptional: true }, // N21
        { name: 'aliases', type: 'string', isOptional: true },
        { name: 'card_digits', type: 'string', isOptional: true }, // debit card endings, comma separated
        { name: 'no_balance', type: 'boolean', isOptional: true }, // set up without a balance: left out of totals until one is typed
      ]
    }),
    tableSchema({
      name: 'budgets',
      columns: [
        { name: 'category', type: 'string' }, // category name, or ALL for the overall monthly cap
        { name: 'amount', type: 'number' },
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'goals',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'target_amount', type: 'number' },
        { name: 'saved_amount', type: 'number' },
        { name: 'target_date', type: 'number' },
        { name: 'created_at', type: 'number' },
      ]
    }),
    tableSchema({
      name: 'splits',
      columns: [
        { name: 'transaction_id', type: 'string', isIndexed: true },
        { name: 'person', type: 'string' },
        { name: 'amount', type: 'number' }, // what this person owes you
        { name: 'is_settled', type: 'boolean' },
        { name: 'settled_at', type: 'number', isOptional: true },
        { name: 'created_at', type: 'number' },
      ]
    }),
  ]
})
