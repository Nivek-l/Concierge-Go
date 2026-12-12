import assert from 'node:assert/strict'
import test from 'node:test'

import { inferTaskStructure, pricingCategoryFor } from './task-input'

test('maps the live property-verification category to inspection pricing', () => {
  assert.equal(
    pricingCategoryFor({ slug: 'property-verification', name: 'Property Verification' }),
    'inspection',
  )
})

test('recognises two stops and multiple locations', () => {
  assert.equal(
    inferTaskStructure({ description: 'Collect the package from Marian and make two stops before delivery.', additional_instructions: null }),
    'multi_stop',
  )
})

test('keeps unsupported categories on the legacy quote path', () => {
  assert.equal(
    pricingCategoryFor({ slug: 'events', name: 'Events' }),
    null,
  )
})
