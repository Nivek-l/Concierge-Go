import { URGENCY_META } from '@/lib/constants'
import { createClient } from '@/lib/supabase/server'
import { logError } from '@/lib/errors'
import type { PricingProfileRow, TaskCategoryRow, TaskRow, TransportRouteRow, TransportZoneRow } from '@/types/database'
import { priceTask, type JourneyLegInput, type PricingDecision, type PricingProfile } from './engine'
import { inferAdditionalStops, inferExpectedWaitingMinutes, inferInspectionLevel, inferItemCount, inferParcelHandling, inferTaskStructure, pricingCategoryFor } from './task-input'

function normalizeArea(value: string | null) {
  return value?.trim().toLowerCase().replace(/\s+/g, ' ') ?? null
}

function matchZone(zones: TransportZoneRow[], area: string | null) {
  const normalized = normalizeArea(area)
  if (!normalized) return null

  const matches = zones
    .map((zone) => {
      const name = normalizeArea(zone.normalized_name)
      if (!name) return null
      if (normalized === name) return { zone, score: 10_000 + name.length }
      if (normalized.includes(name)) return { zone, score: name.length }
      if (name.includes(normalized)) return { zone, score: normalized.length }
      return null
    })
    .filter((match): match is { zone: TransportZoneRow; score: number } => match !== null)
    .sort((left, right) => right.score - left.score)

  if (!matches.length) return null
  // If two zones are equally plausible, do not silently price the wrong route.
  if (matches[1]?.score === matches[0].score) return null
  return matches[0].zone
}

function toProfile(row: PricingProfileRow): PricingProfile {
  return {
    category: row.category,
    basePriceKobo: Number(row.base_price_kobo),
    includedWaitingMinutes: row.included_waiting_minutes,
    waitingBlockMinutes: row.waiting_block_minutes,
    waitingBlockPriceKobo: Number(row.waiting_block_price_kobo),
    additionalStopPriceKobo: Number(row.additional_stop_price_kobo),
    followUpExecutionPriceKobo: Number(row.follow_up_execution_price_kobo),
    quickBandPriceKobo: Number(row.quick_band_price_kobo),
    standardBandPriceKobo: Number(row.standard_band_price_kobo),
    extendedBandPriceKobo: Number(row.extended_band_price_kobo),
    bulkyHandlingPriceKobo: Number(row.bulky_handling_price_kobo),
    fragileHandlingPriceKobo: Number(row.fragile_handling_price_kobo),
    standardInspectionPriceKobo: Number(row.standard_inspection_price_kobo),
    extendedInspectionPriceKobo: Number(row.extended_inspection_price_kobo),
  }
}

export async function estimateTaskPrice(
  task: TaskRow,
  category: TaskCategoryRow,
): Promise<PricingDecision | null> {
  const pricingCategory = pricingCategoryFor(category)
  if (!pricingCategory) return null

  try {
    const supabase = await createClient()
  const [profileResult, zonesResult] = await Promise.all([
    supabase.from('pricing_profiles').select('*').eq('category', pricingCategory).eq('active', true).maybeSingle(),
    task.city_id
      ? supabase.from('transport_zones').select('*').eq('city_id', task.city_id).eq('active', true)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (profileResult.error) throw profileResult.error
  if (zonesResult.error) throw zonesResult.error
  const profile = profileResult.data
  const zones = zonesResult.data
  if (!profile) return null
  const typedZones = (zones ?? []) as TransportZoneRow[]
  const origin = matchZone(typedZones, task.location_area)
  const destination = matchZone(typedZones, task.destination_area)
  const inferredStructure = inferTaskStructure(task)
  const structure = task.task_structure === 'one_off' ? inferredStructure : task.task_structure
  const journeys: JourneyLegInput[] = []

  if (task.destination_required) {
    let route: TransportRouteRow | null = null
    if (origin && destination && origin.id !== destination.id) {
      const { data, error } = await supabase
        .from('transport_routes')
        .select('*')
        .eq('origin_zone_id', origin.id)
        .eq('destination_zone_id', destination.id)
        .maybeSingle()
      if (error) throw error
      route = data as TransportRouteRow | null
    }
    journeys.push({
      originZoneId: origin?.id ?? null,
      destinationZoneId: destination?.id ?? null,
      typicalFareKobo: route?.typical_fare_kobo ?? null,
      lowFareKobo: route?.low_fare_kobo ?? null,
      highFareKobo: route?.high_fare_kobo ?? null,
      sampleCount: route?.sample_count ?? 0,
    })

    // A return visit is a separate route observation. Never assume the
    // outbound fare is identical in the opposite direction.
    if (structure === 'follow_up' && origin && destination && origin.id !== destination.id) {
      const { data: returnRoute, error: returnRouteError } = await supabase
        .from('transport_routes')
        .select('*')
        .eq('origin_zone_id', destination.id)
        .eq('destination_zone_id', origin.id)
        .maybeSingle()
      if (returnRouteError) throw returnRouteError
      journeys.push({
        originZoneId: destination.id,
        destinationZoneId: origin.id,
        typicalFareKobo: (returnRoute as TransportRouteRow | null)?.typical_fare_kobo ?? null,
        lowFareKobo: (returnRoute as TransportRouteRow | null)?.low_fare_kobo ?? null,
        highFareKobo: (returnRoute as TransportRouteRow | null)?.high_fare_kobo ?? null,
        sampleCount: (returnRoute as TransportRouteRow | null)?.sample_count ?? 0,
      })
    }
  } else {
    // Mobilisation is deliberately an assignment concern. A task with no
    // customer-defined journey receives no invented per-kilometre charge.
    journeys.push({
      originZoneId: null,
      destinationZoneId: origin?.id ?? null,
      typicalFareKobo: null,
      sampleCount: 0,
    })
  }

  return priceTask({
    category: pricingCategory,
    structure,
    urgencyMultiplier: URGENCY_META[task.urgency].multiplier,
    itemCount: task.item_count ?? inferItemCount(task),
    additionalStops: task.additional_stops > 0
      ? task.additional_stops
      : inferAdditionalStops(task) ?? 0,
    expectedWaitingMinutes: task.expected_waiting_minutes ?? inferExpectedWaitingMinutes(task),
    parcelHandling: inferParcelHandling(task),
    inspectionLevel: inferInspectionLevel(task),
    journeys,
  }, toProfile(profile as PricingProfileRow))
  } catch (error) {
    // The admin screen retains its established manual quote suggestion if the
    // optional route-pricing tables are unavailable or temporarily fail.
    logError('pricing.estimateTaskPrice', error, { taskId: task.id, category: pricingCategory })
    return null
  }
}
