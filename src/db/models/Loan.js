import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class Loan extends Model {
  static table = 'loans'

  @field('lender') lender
  @field('borrowed') borrowed
  @field('emi_amount') emi_amount
  @field('due_day') due_day
  @field('end_date') end_date
  @field('subscription_id') subscription_id
  @field('card_id') card_id
  @field('in_card_dues') in_card_dues
  @field('owed_amount') owed_amount
  @field('owed_at') owed_at
  @field('remind') remind
  @field('closed_at') closed_at
  @field('interest_rate') interest_rate
  @field('started_at') started_at
  @field('created_at') created_at
}
