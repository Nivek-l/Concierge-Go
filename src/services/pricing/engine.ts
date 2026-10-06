export const PRICING_CATEGORIES = ['grocery', 'document', 'parcel', 'inspection'] as const
export type PricingCategory = (typeof PRICING_CATEGORIES)[number]

export const TASK_STRUCTURES = ['one_off', 'follow_up', 'multi_stop'] as const
export type TaskStructure = (typeof TASK_STRUCTURES)[number]

export type FareConfidence = 'unknown' | 'low' | 'medium' | 'high'

export interface PricingProfile {
  category: PricingCategory
  basePriceKobo: number
  includedWaitingMinutes: number
  waitingBlockMinutes: number
  waitingBlockPriceKobo: number
  additionalStopPriceKobo: number
  followUpExecutionPriceKobo: number
  quickBandPriceKobo: number
  standardBandPriceKobo: number
  extendedBandPriceKobo: number
  bulkyHandlingPriceKobo: number
  fragileHandlingPriceKobo: number
  standardInspectionPriceKobo: number
  extendedInspectionPriceKobo: number
}

export interface JourneyLegInput {
  originZoneId: string | null
  destinationZoneId: string | null
  typicalFareKobo?: number | null
  lowFareKobo?: number | null
  highFareKobo?: number | null
  sampleCount?: number
}

export interface PriceTaskInput {
  category: PricingCategory
  structure: TaskStructure
  urgencyMultiplier?: number
  itemCount?: number
  additionalStops?: number
  expectedWaitingMinutes?: number
  parcelHandling?: 'normal' | 'bulky' | 'fragile'
  inspectionLevel?: 'basic' | 'standard' | 'extended'
  taskExpenseKobo?: number
  paymentHandlingFeeKobo?: number
  journeys: JourneyLegInput[]
}

export interface PricedJourneyLeg extends JourneyLegInput {
  confidence: FareConfidence
  fareKobo: number | null
  bufferRate: number
  requiresManualReview: boolean
}

export interface PricingDecision {
  executionPriceKobo: number
  transportPriceKobo: number
  taskExpenseKobo: number
  paymentHandlingFeeKobo: number
  totalKobo: number
  confidence: FareConfidence
  requiresManualReview: boolean
  reasons: string[]
  legs: PricedJourneyLeg[]
}

const CONFIDENCE_RANK: Record<FareConfidence, number> = {
  unknown: 0,
  low: 1,
  medium: 2,
  high: 3,
}

export function confidenceFromSamples(sampleCount: number): FareConfidence {
  if (sampleCount <= 0) return 'unknown'
  if (sampleCount < 5) return 'low'
  if (sampleCount < 15) return 'medium'
  return 'high'
}

function confidenceBuffer(confidence: FareConfidence) {
  if (confidence === 'low') return 0.2
  if (confidence === 'medium') return 0.1
  return 0
}

/** Nigerian customer prices are presented in useful ₦50 increments. */
export function roundToNearestFifty(kobo: number) {
  return Math.round(kobo / 5000) * 5000
}

export function median(values: number[]) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

function priceLeg(leg: JourneyLegInput): PricedJourneyLeg {
  const sampleCount = Math.max(0, leg.sampleCount ?? 0)
  const confidence = confidenceFromSamples(sampleCount)
  const typical = leg.typicalFareKobo ?? null
  const bufferRate = confidenceBuffer(confidence)
  const fareKobo = typical === null ? null : roundToNearestFifty(typical * (1 + bufferRate))

  return {
    ...leg,
    sampleCount,
    confidence,
    bufferRate,
    fareKobo,
    requiresManualReview: confidence === 'unknown' || typical === null,
  }
}

function executionAdjustments(input: PriceTaskInput, profile: PricingProfile) {
  const reasons: string[] = [`${input.category} base execution price`]
  let amount = profile.basePriceKobo

  if (input.structure === 'follow_up') {
    amount += profile.followUpExecutionPriceKobo
    reasons.push('follow-up visit execution')
  }

  const stops = Math.max(0, input.additionalStops ?? 0)
  if (stops) {
    amount += stops * profile.additionalStopPriceKobo
    reasons.push(`${stops} additional stop${stops === 1 ? '' : 's'}`)
  }

  const excessWaiting = Math.max(
    0,
    (input.expectedWaitingMinutes ?? 0) - profile.includedWaitingMinutes,
  )
  if (excessWaiting) {
    const blocks = Math.ceil(excessWaiting / profile.waitingBlockMinutes)
    amount += blocks * profile.waitingBlockPriceKobo
    reasons.push(`${blocks} paid waiting block${blocks === 1 ? '' : 's'}`)
  }

  if (input.category === 'grocery') {
    const itemCount = Math.max(0, input.itemCount ?? 0)
    const bandPrice = itemCount <= 5
      ? profile.quickBandPriceKobo
      : itemCount <= 15
        ? profile.standardBandPriceKobo
        : profile.extendedBandPriceKobo
    amount += bandPrice
    reasons.push(`${itemCount <= 5 ? 'quick' : itemCount <= 15 ? 'standard' : 'extended'} shopping band`)
  }

  if (input.category === 'parcel' && input.parcelHandling !== 'normal') {
    amount += input.parcelHandling === 'bulky'
      ? profile.bulkyHandlingPriceKobo
      : profile.fragileHandlingPriceKobo
    reasons.push(`${input.parcelHandling} parcel handling`)
  }

  if (input.category === 'inspection' && input.inspectionLevel !== 'basic') {
    amount += input.inspectionLevel === 'extended'
      ? profile.extendedInspectionPriceKobo
      : profile.standardInspectionPriceKobo
    reasons.push(`${input.inspectionLevel ?? 'standard'} inspection output`)
  }

  return { amount, reasons }
}

export function priceTask(input: PriceTaskInput, profile: PricingProfile): PricingDecision {
  if (input.category !== profile.category) {
    throw new Error('The pricing profile does not match the task category.')
  }

  const execution = executionAdjustments(input, profile)
  const urgencyMultiplier = Math.max(1, input.urgencyMultiplier ?? 1)
  const executionPriceKobo = roundToNearestFifty(execution.amount * urgencyMultiplier)
  const legs = input.journeys.map(priceLeg)
  const knownTransport = legs.reduce((sum, leg) => sum + (leg.fareKobo ?? 0), 0)
  const requiresManualReview = legs.some((leg) => leg.requiresManualReview)
  const confidence = legs.length === 0
    ? 'unknown'
    : legs.reduce<FareConfidence>((lowest, leg) =>
        CONFIDENCE_RANK[leg.confidence] < CONFIDENCE_RANK[lowest] ? leg.confidence : lowest,
      'high')
  const taskExpenseKobo = Math.max(0, input.taskExpenseKobo ?? 0)
  const paymentHandlingFeeKobo = Math.max(0, input.paymentHandlingFeeKobo ?? 0)

  return {
    executionPriceKobo,
    transportPriceKobo: knownTransport,
    taskExpenseKobo,
    paymentHandlingFeeKobo,
    totalKobo:
      executionPriceKobo + knownTransport + taskExpenseKobo + paymentHandlingFeeKobo,
    confidence,
    requiresManualReview,
    reasons: requiresManualReview
      ? [...execution.reasons, 'one or more journey legs need an admin fare']
      : execution.reasons,
    legs,
  }
}
