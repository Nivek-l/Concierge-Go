import { deterministicInterpreter } from './deterministic'
import { CATEGORY_NAMES, type AiChatMessage, type AiTaskDraft } from './types'

function customerText(history: AiChatMessage[]) {
  return history
    .filter((message) => message.role === 'user')
    .map((message) => message.content.trim())
    .filter(Boolean)
    .join('\n')
}

function titleFrom(text: string, categorySlug: string) {
  const firstSentence = text.split(/[.!?\n]/).map((part) => part.trim()).find(Boolean) ?? ''
  if (firstSentence.length >= 3) return firstSentence.slice(0, 120)
  return CATEGORY_NAMES[categorySlug] ? `${CATEGORY_NAMES[categorySlug]} request` : 'Concierge request'
}

function parseBudget(text: string): number | null {
  const match = text.match(/(?:₦|NGN\s?|\bN\s?)([\d,]+(?:\.\d{1,2})?)/i)
  if (!match) return null
  const value = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

function parseDate(text: string): string | null {
  const match = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (!match) return null
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  return date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
    ? match[0]
    : null
}

function detectCitySlug(text: string) {
  const cities: Array<[RegExp, string]> = [
    [/\bport\s+harcourt\b/i, 'port-harcourt'],
    [/\bcalabar\b/i, 'calabar'],
    [/\buyo\b/i, 'uyo'],
    [/\blagos\b/i, 'lagos'],
    [/\babuja\b/i, 'abuja'],
    [/\benugu\b/i, 'enugu'],
  ]
  return cities.find(([pattern]) => pattern.test(text))?.[1] ?? 'calabar'
}

function parseTimeSlot(text: string): string | null {
  if (/\b(morning|before noon)\b/i.test(text)) return 'Morning (8am – 12pm)'
  if (/\b(afternoon|after noon)\b/i.test(text)) return 'Afternoon (12pm – 4pm)'
  if (/\b(evening)\b/i.test(text)) return 'Evening (4pm – 7pm)'
  if (/\b(any time|anytime|flexible)\b/i.test(text)) return 'Any time during the day'
  return null
}

/**
 * Honest zero-cost fallback used when OpenRouter is not configured or is
 * temporarily unavailable. It extracts only explicit customer information.
 */
export async function createFallbackTaskDraft(history: AiChatMessage[]): Promise<AiTaskDraft> {
  const description = customerText(history)
  const interpretation = await deterministicInterpreter.interpret({ description })
  const categorySlug = interpretation.categorySlug in CATEGORY_NAMES
    ? interpretation.categorySlug
    : 'other'
  const title = titleFrom(description, categorySlug)
  const destinationRequired = /\b(deliver|drop\s?off|take\s+(?:it|this|them)\s+to|bring\s+(?:it|this|them)\s+to|send\s+to)\b/i.test(description)
  const preferredDate = parseDate(description)
  const preferredTimeSlot = parseTimeSlot(description)
  const budgetNaira = parseBudget(description)
  const missingFields = [
    'Exact pickup or visit address',
    ...(destinationRequired ? ['Delivery destination address'] : []),
    ...(!preferredDate && !preferredTimeSlot ? ['Preferred date or time'] : []),
    ...(interpretation.notes.some((note) => note.toLowerCase().includes('money')) && budgetNaira === null
      ? ['Spending limit or purchase budget']
      : []),
  ]

  return {
    title,
    description,
    categorySlug,
    urgency: interpretation.suggestedUrgency,
    citySlug: detectCitySlug(description),
    locationAddress: '',
    locationArea: null,
    locationLandmark: null,
    destinationRequired,
    destinationAddress: null,
    destinationArea: null,
    preferredDate,
    preferredTimeSlot,
    budgetNaira,
    additionalInstructions: null,
    summary: `You want help with: ${title}. Review the details and fill in anything still missing before submitting.`,
    missingFields: missingFields.slice(0, 8),
  }
}

export function fallbackChatReply(history: AiChatMessage[]): string {
  const text = customerText(history).toLowerCase()
  if (!text.trim()) {
    return 'Tell me what you need done, and I’ll help organise it into a clear request. What would you like a Go Agent to handle?'
  }
  const hasPickupPoint = /\b(from|at|near|inside|visit|go to|pick up at|collect from)\b/.test(text)
  const hasPlaceDetail = /\b(address|street|area|landmark|marian|watt|ekorinim|state housing|8 miles)\b/.test(text)
  if (!hasPickupPoint || !hasPlaceDetail) {
    return 'Got it. What is the exact place the Go Agent should visit or collect the item from? Please share the street or venue, area and a nearby landmark if you have them.'
  }
  if (/\b(deliver|drop\s?off|take\s+(?:it|this|them)\s+to|bring\s+(?:it|this|them)\s+to|send\s+to)\b/.test(text) &&
      !/\b(destination|deliver to|drop off at|take it to|bring it to)\b/.test(text)) {
    return 'Where should the Go Agent take or deliver it? Please share the destination address or area.'
  }
  if (!/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2}|morning|afternoon|evening|any time|anytime)\b/.test(text)) {
    return 'When would you like this handled? You can give me a date, a time window, or let me know if your timing is flexible.'
  }
  return 'Thanks, I have the main details. Is there a contact person, reference number, spending limit or special instruction the Go Agent should know before carrying this out?'
}
