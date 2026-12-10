import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class Asset extends Model {
  static table = 'assets'

  @field('type') type
  @field('label') label
  @field('value') value
  @field('updated_at') updated_at
  @field('created_at') created_at
}
