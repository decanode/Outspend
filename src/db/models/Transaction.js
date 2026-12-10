import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class Transaction extends Model {
  static table = 'transactions'

  @field('amount') amount
  @field('merchant') merchant
  @field('type') type
  @field('timestamp') timestamp
  @field('category') category
  @field('source') source
  @field('raw_text') raw_text
  @field('external_id') external_id
  @field('needs_review') needs_review
  @field('is_deleted') is_deleted
  @field('account_id') account_id
  @field('card_id') card_id
  @field('last4') last4
  @field('payment_mode') payment_mode
  @field('receipt_path') receipt_path
  @field('notes') notes
  @field('merchant_rule_id') merchant_rule_id
  @field('linked_transaction_id') linked_transaction_id
  @field('transfer') transfer
  @field('tags') tags
  @field('my_share') my_share
  @field('currency') currency
  @field('created_at') created_at
  @field('updated_at') updated_at
  @field('to_account_id') to_account_id
  @field('cash_rule') cash_rule
  @field('dup_state') dup_state
  @field('dup_of') dup_of
  @field('sms_sender') sms_sender
  @field('captured_via') captured_via
  @field('kind') kind
  @field('kind_source') kind_source
  @field('category_sub') category_sub
  @field('pass_amount') pass_amount
  @field('gain_amount') gain_amount
  @field('link_source') link_source
}
