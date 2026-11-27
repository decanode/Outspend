import { Model } from '@nozbe/watermelondb'
import { field } from '@nozbe/watermelondb/decorators'

export default class Category extends Model {
  static table = 'categories'

  @field('value') value
  @field('name') name
  @field('icon') icon
  @field('color_slot') color_slot
  @field('is_custom') is_custom
  @field('is_hidden') is_hidden
  @field('created_at') created_at
}
