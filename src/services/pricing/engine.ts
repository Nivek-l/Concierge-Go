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
  if (!Number.isFinite(sampleCount) || sampleCount <= 0) return 'unknown'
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
  if (!Number.isFinite(kobo) || kobo < 0) {
    throw new Error('A price must be a finite, non-negative amount in kobo.')
  }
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
  const sampleCount = leg.sampleCount ?? 0
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    throw new Error('Route sample count must be a non-negative integer.')
  }
  const typical = leg.typicalFareKobo ?? null
  if (typical !== null && (!Number.isFinite(typical) || typical < 0)) {
    throw new Error('A route fare must be a finite, non-negative amount in kobo.')
  }
  const confidence = confidenceFromSamples(sampleCount)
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

  if (input.category === 'grocery' && input.itemCount !== undefined) {
    const itemCount = input.itemCount
    if (!Number.isInteger(itemCount) || itemCount < 0) {
      throw new Error('Shopping item count must be a non-negative integer.')
    }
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

  const profileAmounts = [
    profile.basePriceKobo, profile.waitingBlockPriceKobo, profile.additionalStopPriceKobo,
    profile.followUpExecutionPriceKobo, profile.quickBandPriceKobo, profile.standardBandPriceKobo,
    profile.extendedBandPriceKobo, profile.bulkyHandlingPriceKobo, profile.fragileHandlingPriceKobo,
    profile.standardInspectionPriceKobo, profile.extendedInspectionPriceKobo,
  ]
  if (profileAmounts.some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw new Error('Pricing profile contains an invalid amount.')
  }
  if (!Number.isInteger(profile.includedWaitingMinutes) || profile.includedWaitingMinutes < 0 ||
      !Number.isInteger(profile.waitingBlockMinutes) || profile.waitingBlockMinutes <= 0) {
    throw new Error('Pricing profile contains invalid waiting-time settings.')
  }

  const urgencyMultiplier = input.urgencyMultiplier ?? 1
  if (!Number.isFinite(urgencyMultiplier) || urgencyMultiplier < 1) {
    throw new Error('Urgency multiplier must be a finite number greater than or equal to 1.')
  }
  if (input.additionalStops !== undefined &&
      (!Number.isInteger(input.additionalStops) || input.additionalStops < 0)) {
    throw new Error('Additional stops must be a non-negative integer.')
  }
  if (input.expectedWaitingMinutes !== undefined &&
      (!Number.isInteger(input.expectedWaitingMinutes) || input.expectedWaitingMinutes < 0)) {
    throw new Error('Expected waiting time must be a non-negative integer.')
  }

  const execution = executionAdjustments(input, profile)
  const executionPriceKobo = roundToNearestFifty(execution.amount * urgencyMultiplier)
  const legs = input.journeys.map(priceLeg)
  const knownTransport = legs.reduce((sum, leg) => sum + (leg.fareKobo ?? 0), 0)
  const missingMultiStopCount = input.structure === 'multi_stop' && (input.additionalStops ?? 0) < 1
  const multiStopRouteReview = input.structure === 'multi_stop' && (input.additionalStops ?? 0) > 0
  const requiresManualReview =
    legs.some((leg) => leg.requiresManualReview) || missingMultiStopCount || multiStopRouteReview
  const confidence = legs.length === 0
    ? 'unknown'
    : legs.reduce<FareConfidence>((lowest, leg) =>
        CONFIDENCE_RANK[leg.confidence] < CONFIDENCE_RANK[lowest] ? leg.confidence : lowest,
      'high')
  const taskExpenseKobo = input.taskExpenseKobo ?? 0
  const paymentHandlingFeeKobo = input.paymentHandlingFeeKobo ?? 0
  if (!Number.isFinite(taskExpenseKobo) || taskExpenseKobo < 0 ||
      !Number.isFinite(paymentHandlingFeeKobo) || paymentHandlingFeeKobo < 0) {
    throw new Error('Task expenses and payment fees must be finite, non-negative amounts in kobo.')
  }

  return {
    executionPriceKobo,
    transportPriceKobo: knownTransport,
    taskExpenseKobo,
    paymentHandlingFeeKobo,
    totalKobo:
      executionPriceKobo + knownTransport + taskExpenseKobo + paymentHandlingFeeKobo,
    confidence,
    requiresManualReview,
    reasons: [
      ...execution.reasons,
      ...(legs.some((leg) => leg.requiresManualReview)
        ? ['one or more journey legs need an admin fare']
        : []),
      ...(missingMultiStopCount ? ['confirm the number of additional stops before quoting'] : []),
      ...(multiStopRouteReview ? ['confirm transport fares for each additional stop before quoting'] : []),
    ],
    legs,
  }
}
