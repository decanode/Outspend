import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class Asset extends Model {
  static table = 'assets'

  @field('type') type
  @field('label') label
  @field('value') value
  @field('monthly_amount') monthly_amount
  @field('day_of_month') day_of_month
  @field('rate') rate
  @field('value_as_of') value_as_of
  @field('updated_at') updated_at
  @field('created_at') created_at
}
