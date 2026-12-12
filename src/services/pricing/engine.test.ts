import assert from 'node:assert/strict'
import test from 'node:test'

import { confidenceFromSamples, median, priceTask, type PricingProfile } from './engine'

const profile: PricingProfile = {
  category: 'document',
  basePriceKobo: 80_000,
  includedWaitingMinutes: 20,
  waitingBlockMinutes: 30,
  waitingBlockPriceKobo: 50_000,
  additionalStopPriceKobo: 50_000,
  followUpExecutionPriceKobo: 80_000,
  quickBandPriceKobo: 0,
  standardBandPriceKobo: 0,
  extendedBandPriceKobo: 0,
  bulkyHandlingPriceKobo: 0,
  fragileHandlingPriceKobo: 0,
  standardInspectionPriceKobo: 0,
  extendedInspectionPriceKobo: 0,
}

test('uses the median without being distorted by an outlier', () => {
  assert.equal(median([40_000, 40_000, 50_000, 50_000, 50_000, 60_000, 200_000]), 50_000)
})

test('confidence thresholds match the v1 policy', () => {
  assert.equal(confidenceFromSamples(0), 'unknown')
  assert.equal(confidenceFromSamples(4), 'low')
  assert.equal(confidenceFromSamples(5), 'medium')
  assert.equal(confidenceFromSamples(15), 'high')
})

test('prices concrete effort and each known journey leg', () => {
  const result = priceTask({
    category: 'document',
    structure: 'follow_up',
    expectedWaitingMinutes: 75,
    additionalStops: 1,
    journeys: [
      { originZoneId: 'a', destinationZoneId: 'b', typicalFareKobo: 50_000, sampleCount: 20 },
      { originZoneId: 'b', destinationZoneId: 'a', typicalFareKobo: 60_000, sampleCount: 8 },
    ],
  }, profile)

  assert.equal(result.executionPriceKobo, 310_000)
  assert.equal(result.transportPriceKobo, 115_000)
  assert.equal(result.totalKobo, 425_000)
  assert.equal(result.confidence, 'medium')
  assert.equal(result.requiresManualReview, false)
})

test('does not invent a per-kilometre fare for an unknown route', () => {
  const result = priceTask({
    category: 'document',
    structure: 'one_off',
    journeys: [{ originZoneId: null, destinationZoneId: 'b', sampleCount: 0 }],
  }, profile)

  assert.equal(result.transportPriceKobo, 0)
  assert.equal(result.confidence, 'unknown')
  assert.equal(result.requiresManualReview, true)
})


test('does not apply a shopping band when item count is unknown', () => {
  const groceryProfile = { ...profile, category: 'grocery' as const, basePriceKobo: 100_000, quickBandPriceKobo: 25_000 }
  const result = priceTask({ category: 'grocery', structure: 'one_off', journeys: [] }, groceryProfile)
  assert.equal(result.executionPriceKobo, 100_000)
})

test('flags multi-stop work when the stop count is missing', () => {
  const result = priceTask({ category: 'document', structure: 'multi_stop', journeys: [] }, profile)
  assert.equal(result.requiresManualReview, true)
  assert.ok(result.reasons.some((reason) => reason.includes('number of additional stops')))
})

test('rejects invalid waiting configuration instead of producing an infinite charge', () => {
  assert.throws(
    () => priceTask({ category: 'document', structure: 'one_off', expectedWaitingMinutes: 60, journeys: [] }, {
      ...profile,
      waitingBlockMinutes: 0,
    }),
    /waiting-time settings/,
  )
})

test('rejects negative or non-finite route fares', () => {
  assert.throws(
    () => priceTask({ category: 'document', structure: 'one_off', journeys: [{ originZoneId: 'a', destinationZoneId: 'b', typicalFareKobo: -100, sampleCount: 5 }] }, profile),
    /route fare/,
  )
})

test('requires manual route review for additional stops without separate route legs', () => {
  const result = priceTask({
    category: 'document',
    structure: 'multi_stop',
    additionalStops: 2,
    journeys: [{ originZoneId: 'a', destinationZoneId: 'b', typicalFareKobo: 50_000, sampleCount: 20 }],
  }, profile)

  assert.equal(result.requiresManualReview, true)
  assert.ok(result.reasons.some((reason) => reason.includes('each additional stop')))
})
