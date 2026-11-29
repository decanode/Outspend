import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class LoanPayment extends Model {
  static table = 'loan_payments'

  @field('loan_id') loan_id
  @field('transaction_id') transaction_id
  @field('principal') principal
  @field('interest') interest
  @field('fee') fee
  @field('created_at') created_at
}
