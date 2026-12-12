import type { TaskCategoryRow, TaskRow } from '@/types/database'
import type { PricingCategory, TaskStructure } from './engine'

const CATEGORY_BY_SLUG: Record<string, PricingCategory> = {
  'shopping-sourcing': 'grocery',
  'documents-administration': 'document',
  'parcel-collection': 'parcel',
  'property-inspection': 'inspection',
  'property-verification': 'inspection',
  'property-local-checks': 'inspection',
}

export function pricingCategoryFor(category: Pick<TaskCategoryRow, 'slug' | 'name'>): PricingCategory | null {
  const mapped = CATEGORY_BY_SLUG[category.slug]
  if (mapped) return mapped
  const value = `${category.slug} ${category.name}`.toLowerCase()
  if (/grocery|shopping|purchase|sourcing/.test(value)) return 'grocery'
  if (/document|admin|submission/.test(value)) return 'document'
  if (/parcel|delivery|collection/.test(value)) return 'parcel'
  if (/property|inspection|on-site|local check/.test(value)) return 'inspection'
  return null
}

export function inferTaskStructure(task: Pick<TaskRow, 'description' | 'additional_instructions'>): TaskStructure {
  const text = `${task.description} ${task.additional_instructions ?? ''}`.toLowerCase()
  if (/follow[ -]?up|return (?:on|next|later)|come back|collect (?:it )?(?:tomorrow|later|next)/.test(text)) {
    return 'follow_up'
  }
  if (/multiple (?:stop|location)|several (?:stop|location)|\b(?:two|three|four|five|six|seven|eight|nine|[2-9])\\s+(?:stops?|locations?)\b/.test(text)) {
    return 'multi_stop'
  }
  return 'one_off'
}

export function inferItemCount(task: Pick<TaskRow, 'description'>) {
  const explicit = task.description.match(/\b(\d{1,3})\s+(?:items?|things?|products?)\b/i)
  return explicit ? Number(explicit[1]) : undefined
}
