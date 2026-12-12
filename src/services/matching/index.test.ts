import assert from 'node:assert/strict'
import test from 'node:test'

import { autoSelectAgent, rankCandidates } from './index'
import type { AssignmentCandidate } from '@/types/domain'

const task = {
  urgency: 'standard' as const,
  location_area: 'Marian',
  city_id: 'city-1',
  requires_proof: true,
}

function candidate(overrides: Partial<AssignmentCandidate> = {}): AssignmentCandidate {
  return {
    agentId: 'agent-1',
    fullName: 'Test Agent',
    avatarUrl: null,
    headline: null,
    rating: 4.8,
    ratingCount: 12,
    completedTasks: 24,
    activeTaskCount: 0,
    maxActiveTasks: 4,
    isAvailable: true,
    transportMode: 'car',
    serviceAreas: ['Marian'],
    coversTaskCity: true,
    coversTaskArea: true,
    ...overrides,
  }
}

test('ranks an eligible agent covering the exact task area highly', () => {
  const exact = candidate({ agentId: 'exact' })
  const cityOnly = candidate({
    agentId: 'city-only',
    coversTaskArea: false,
    rating: 4.2,
    completedTasks: 8,
  })

  const ranked = rankCandidates([cityOnly, exact], { task })

  assert.equal(ranked[0].candidate.agentId, 'exact')
  assert.equal(ranked[0].blockers.length, 0)
  assert.ok(ranked[0].reasons.includes('Works in this exact area'))
})

test('blocks unavailable agents and agents at their active-task limit', () => {
  const unavailable = candidate({ agentId: 'unavailable', isAvailable: false })
  const atCapacity = candidate({
    agentId: 'full',
    activeTaskCount: 4,
    maxActiveTasks: 4,
  })

  const ranked = rankCandidates([unavailable, atCapacity], { task })

  assert.ok(ranked.every((entry) => entry.blockers.length > 0))
  assert.equal(autoSelectAgent([unavailable, atCapacity], { task }), null)
})

test('does not automatically recommend an agent outside the task city', () => {
  const outsideCity = candidate({ coversTaskCity: false, coversTaskArea: false })

  assert.equal(autoSelectAgent([outsideCity], { task }), null)
})
