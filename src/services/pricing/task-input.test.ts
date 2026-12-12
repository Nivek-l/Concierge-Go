import assert from 'node:assert/strict'
import test from 'node:test'

import {
  inferAdditionalStops,
  inferExpectedWaitingMinutes,
  inferInspectionLevel,
  inferItemCount,
  inferParcelHandling,
  inferTaskStructure,
  pricingCategoryFor,
} from './task-input'

test('maps the live property-verification category to inspection pricing', () => {
  assert.equal(
    pricingCategoryFor({ slug: 'property-verification', name: 'Property Verification' }),
    'inspection',
  )
})

test('recognises two stops and derives one additional stop', () => {
  const task = { description: 'Collect the package from Marian and make two stops before delivery.', additional_instructions: null }
  assert.equal(inferTaskStructure(task), 'multi_stop')
  assert.equal(inferAdditionalStops(task), 1)
})

test('recognises explicit additional stops and waiting time', () => {
  const task = { description: 'Queue for 45 minutes and make 2 additional stops.', additional_instructions: null }
  assert.equal(inferAdditionalStops(task), 2)
  assert.equal(inferExpectedWaitingMinutes(task), 45)
})

test('detects fragile parcels and extended property inspections', () => {
  assert.equal(
    inferParcelHandling({ description: 'Collect a fragile glass item.', additional_instructions: null }),
    'fragile',
  )
  assert.equal(
    inferInspectionLevel({ description: 'Please provide a comprehensive full report.', additional_instructions: null }),
    'extended',
  )
})

test('extracts grocery quantities from common units', () => {
  assert.equal(
    inferItemCount({ description: 'Buy 6 bottles of water and 2 bags of rice.', additional_instructions: null }),
    6,
  )
})

test('keeps unsupported categories on the legacy quote path', () => {
  assert.equal(
    pricingCategoryFor({ slug: 'events', name: 'Events' }),
    null,
  )
})
