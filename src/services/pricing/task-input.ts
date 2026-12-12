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
  if (/multiple (?:stop|location)|several (?:stop|location)|\b(?:two|three|four|five|six|seven|eight|nine|[2-9])\s+(?:stops?|locations?)\b/.test(text)) {
    return 'multi_stop'
  }
  return 'one_off'
}

const NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
}

function numberFromText(value: string) {
  return /^\d+$/.test(value) ? Number(value) : NUMBER_WORDS[value.toLowerCase()]
}

export function inferAdditionalStops(task: Pick<TaskRow, 'description' | 'additional_instructions'>) {
  const text = `${task.description} ${task.additional_instructions ?? ''}`.toLowerCase()
  const explicitAdditional = text.match(/\b(\d+|two|three|four|five|six|seven|eight|nine)\s+additional stops?\b/)
  if (explicitAdditional) return numberFromText(explicitAdditional[1])

  const totalStops = text.match(/\b(\d+|two|three|four|five|six|seven|eight|nine)\s+(?:stops?|locations?)\b/)
  if (totalStops) return Math.max(0, numberFromText(totalStops[1]) - 1)
  return undefined
}

export function inferExpectedWaitingMinutes(task: Pick<TaskRow, 'description' | 'additional_instructions'>) {
  const text = `${task.description} ${task.additional_instructions ?? ''}`.toLowerCase()
  const minutes = text.match(/\b(?:wait|waiting|queue|queuing|stand in line)\s+(?:for\s+)?(\d{1,3})\s*(?:minutes?|mins?)\b/)
  if (minutes) return Number(minutes[1])
  const hours = text.match(/\b(?:wait|waiting|queue|queuing)\s+(?:for\s+)?(\d{1,2})\s*hours?\b/)
  if (hours) return Number(hours[1]) * 60
  return undefined
}

export function inferParcelHandling(task: Pick<TaskRow, 'description' | 'additional_instructions'>): 'normal' | 'bulky' | 'fragile' {
  const text = `${task.description} ${task.additional_instructions ?? ''}`.toLowerCase()
  if (/\b(fragile|breakable|glassware|glass item|glass bottle)\b/.test(text)) return 'fragile'
  if (/\b(bulky|heavy|oversized|furniture|large appliance)\b/.test(text)) return 'bulky'
  return 'normal'
}

export function inferInspectionLevel(task: Pick<TaskRow, 'description' | 'additional_instructions'>): 'basic' | 'standard' | 'extended' {
  const text = `${task.description} ${task.additional_instructions ?? ''}`.toLowerCase()
  if (/\b(comprehensive|full report|detailed inspection|detailed report|structural inspection|multiple rooms)\b/.test(text)) return 'extended'
  if (/\b(photos and video|video report|written report|condition report)\b/.test(text)) return 'standard'
  return 'basic'
}

export function inferItemCount(task: Pick<TaskRow, 'description' | 'additional_instructions'>) {
  const text = `${task.description} ${task.additional_instructions ?? ''}`
  const explicit = text.match(/\b(\d{1,3})\s+(?:items?|things?|products?|bags?|bottles?|packs?|pieces?|units?|cartons?)\b/i)
  return explicit ? Number(explicit[1]) : undefined
}
