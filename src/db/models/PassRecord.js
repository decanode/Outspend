import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class PassRecord extends Model {
  static table = 'pass_records'

  @field('title') title
  @field('person') person
  @field('lender') lender
  @field('lender_card_id') lender_card_id
  @field('in_card_dues') in_card_dues
  @field('return_date') return_date
  @field('repay_date') repay_date
  @field('reopened') reopened
  @field('written_off') written_off
  @field('written_off_at') written_off_at
  @field('created_at') created_at
  @field('updated_at') updated_at
}
