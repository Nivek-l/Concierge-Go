import assert from 'node:assert/strict'
import test from 'node:test'

import { createFallbackTaskDraft, fallbackChatReply } from './fallback'
import type { AiChatMessage } from './types'

test('fallback assistant asks for the pickup or visit location first', () => {
  const history: AiChatMessage[] = [{ role: 'user', content: 'Please buy groceries for me.' }]
  assert.match(fallbackChatReply(history), /exact place/i)
})

test('fallback draft extracts only explicit category, timing and budget details', async () => {
  const history: AiChatMessage[] = [
    {
      role: 'user',
      content: 'Please buy three bags of rice from Watt Market and deliver them to my sister in Marian, Calabar on 2026-12-20 in the morning. Budget is ₦15,000.',
    },
  ]
  const draft = await createFallbackTaskDraft(history)

  assert.equal(draft.categorySlug, 'shopping-sourcing')
  assert.equal(draft.destinationRequired, true)
  assert.equal(draft.preferredDate, '2026-12-20')
  assert.equal(draft.preferredTimeSlot, 'Morning (8am – 12pm)')
  assert.equal(draft.budgetNaira, 15_000)
  assert.equal(draft.locationAddress, '')
  assert.ok(draft.missingFields.includes('Exact pickup or visit address'))
  assert.ok(draft.missingFields.includes('Delivery destination address'))
})

test('fallback draft rejects impossible calendar dates instead of storing them', async () => {
  const draft = await createFallbackTaskDraft([
    { role: 'user', content: 'Please collect my certificate from the school on 2026-99-99.' },
  ])
  assert.equal(draft.preferredDate, null)
  assert.ok(draft.missingFields.includes('Preferred date or time'))
})

test('does not silently change an explicitly requested city to Calabar', async () => {
  const draft = await createFallbackTaskDraft([
    { role: 'user', content: 'Please collect my transcript from the university in Uyo.' },
  ])
  assert.equal(draft.citySlug, 'uyo')
})

test('does not mistake a city mention for a usable pickup address', () => {
  assert.match(
    fallbackChatReply([{ role: 'user', content: 'Please collect a document in Calabar.' }]),
    /exact place/i,
  )
})
