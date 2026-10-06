import { URGENCY_META } from '@/lib/constants'
import { createClient } from '@/lib/supabase/server'
import type { PricingProfileRow, TaskCategoryRow, TaskRow, TransportRouteRow, TransportZoneRow } from '@/types/database'
import { priceTask, type JourneyLegInput, type PricingDecision, type PricingProfile } from './engine'
import { inferItemCount, inferTaskStructure, pricingCategoryFor } from './task-input'

function normalizeArea(value: string | null) {
  return value?.trim().toLowerCase().replace(/\s+/g, ' ') ?? null
}

function matchZone(zones: TransportZoneRow[], area: string | null) {
  const normalized = normalizeArea(area)
  if (!normalized) return null
  return zones.find((zone) =>
    normalized === zone.normalized_name
    || normalized.includes(zone.normalized_name)
    || zone.normalized_name.includes(normalized),
  ) ?? null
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

  const supabase = await createClient()
  const [{ data: profile }, { data: zones }] = await Promise.all([
    supabase.from('pricing_profiles').select('*').eq('category', pricingCategory).eq('active', true).maybeSingle(),
    task.city_id
      ? supabase.from('transport_zones').select('*').eq('city_id', task.city_id).eq('active', true)
      : Promise.resolve({ data: [] }),
  ])

  if (!profile) return null
  const typedZones = (zones ?? []) as TransportZoneRow[]
  const origin = matchZone(typedZones, task.location_area)
  const destination = matchZone(typedZones, task.destination_area)
  const journeys: JourneyLegInput[] = []

  if (task.destination_required) {
    let route: TransportRouteRow | null = null
    if (origin && destination && origin.id !== destination.id) {
      const { data } = await supabase
        .from('transport_routes')
        .select('*')
        .eq('origin_zone_id', origin.id)
        .eq('destination_zone_id', destination.id)
        .maybeSingle()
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

  const structure = task.task_structure ?? inferTaskStructure(task)
  if (structure === 'follow_up') journeys.push(...journeys.map((leg) => ({
    ...leg,
    originZoneId: leg.destinationZoneId,
    destinationZoneId: leg.originZoneId,
  })))

  return priceTask({
    category: pricingCategory,
    structure,
    urgencyMultiplier: URGENCY_META[task.urgency].multiplier,
    itemCount: task.item_count ?? inferItemCount(task),
    additionalStops: task.additional_stops ?? 0,
    expectedWaitingMinutes: task.expected_waiting_minutes ?? undefined,
    parcelHandling: 'normal',
    inspectionLevel: 'basic',
    journeys,
  }, toProfile(profile as PricingProfileRow))
}
