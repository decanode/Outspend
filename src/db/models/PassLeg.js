import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class PassLeg extends Model {
  static table = 'pass_legs'

  @field('record_id') record_id
  @field('role') role
  @field('principal') principal
  @field('extra') extra
  @field('transaction_id') transaction_id
  @field('timestamp') timestamp
  @field('is_hand') is_hand
  @field('mirror_id') mirror_id
  @field('not_same') not_same
  @field('created_at') created_at
}
