'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, MapPin, Sparkles, Star } from 'lucide-react'

import { assignAgentAction, reassignAgentAction } from '@/actions/admin'
import { formatNaira, initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/sonner'
import type { AssignmentCandidate } from '@/types/domain'
import type { TaskRow } from '@/types/database'
import { rankCandidates } from '@/services/matching'

export function AssignAgentPanel({
  taskId,
  candidates,
  currentAgentId,
  agentPayoutKobo,
  taskContext,
}: {
  taskId: string
  candidates: AssignmentCandidate[]
  currentAgentId?: string | null
  agentPayoutKobo?: number
  taskContext: Pick<TaskRow, 'urgency' | 'location_area' | 'city_id' | 'requires_proof'>
}) {
  const router = useRouter()
  const [selected, setSelected] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [isPending, setPending] = useState(false)

  const ranked = useMemo(
    () => rankCandidates(candidates, { task: taskContext }),
    [candidates, taskContext],
  )
  const recommendedAgentId =
    ranked.find((entry) => entry.blockers.length === 0)?.candidate.agentId ?? null

  async function handleAssign() {
    if (!selected) {
      toast.error('Choose an agent first.')
      return
    }
    if (currentAgentId && reason.trim().length < 5) {
      toast.error('Give a brief reason for the reassignment.')
      return
    }

    setPending(true)
    const formData = new FormData()
    formData.set('taskId', taskId)
    formData.set('agentId', selected)
    if (currentAgentId) formData.set('reason', reason)
    else if (reason.trim()) formData.set('note', reason)

    const result = currentAgentId ? await reassignAgentAction(formData) : await assignAgentAction(formData)
    setPending(false)

    if (result.ok) {
      toast.success(result.message ?? 'Agent assigned.')
      setSelected(null)
      setReason('')
      router.refresh()
    } else {
      toast.error(result.error)
    }
  }

  if (candidates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No verified agents are available right now.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">Smart agent matching</p>
        <p className="mt-1">
          The matching algorithm ranks candidates by service-area fit, availability, workload, customer ratings and
          task history. Operations still makes the final assignment.
        </p>
      </div>
      <ul className="max-h-96 space-y-2 overflow-y-auto">
        {ranked.map((entry) => {
          const { candidate, reasons, blockers, score } = entry
          const isCurrent = candidate.agentId === currentAgentId
          const disabled = isCurrent || blockers.length > 0
          const active = selected === candidate.agentId
          const recommended = candidate.agentId === recommendedAgentId

          return (
            <li key={candidate.agentId}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setSelected(candidate.agentId)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                  active && 'border-primary bg-primary-subtle',
                  disabled && 'cursor-not-allowed opacity-50',
                  !active && !disabled && 'hover:border-primary/40',
                )}
              >
                <Avatar className="h-9 w-9 shrink-0">
                  <AvatarImage src={candidate.avatarUrl ?? undefined} alt="" />
                  <AvatarFallback className="text-xs">{initials(candidate.fullName)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-semibold">{candidate.fullName}</p>
                    {isCurrent ? <Badge variant="progress">Current</Badge> : null}
                    {candidate.coversTaskArea ? <Badge variant="success">In area</Badge> : null}
                    {recommended ? <Badge variant="info"><Sparkles className="mr-1 h-3 w-3" aria-hidden />Best match</Badge> : null}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="flex items-center gap-0.5">
                      <Star className="h-3 w-3 fill-warning text-warning" aria-hidden />
                      {candidate.rating.toFixed(1)} ({candidate.ratingCount})
                    </span>
                    <span>{candidate.completedTasks} completed</span>
                    <span>
                      {candidate.activeTaskCount}/{candidate.maxActiveTasks} active
                    </span>
                  </p>
                  {!disabled && reasons.length > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {reasons.slice(0, 2).join(' · ')} · Match score {score}
                    </p>
                  ) : null}
                  {blockers.length > 0 ? (
                    <p className="mt-1 text-xs text-destructive">{blockers.join(' · ')}</p>
                  ) : null}
                  {candidate.serviceAreas.length > 0 ? (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                      {candidate.serviceAreas.join(', ')}
                    </p>
                  ) : null}
                </div>
                {active ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden /> : null}
              </button>
            </li>
          )
        })}
      </ul>

      {agentPayoutKobo ? (
        <p className="text-xs text-muted-foreground">
          Agent payout for this task: <strong>{formatNaira(agentPayoutKobo)}</strong>
        </p>
      ) : null}

      {currentAgentId ? (
        <Textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Reason for reassignment"
          rows={2}
        />
      ) : null}

      <Button className="w-full" loading={isPending} disabled={!selected} onClick={handleAssign}>
        {currentAgentId ? 'Reassign agent' : 'Assign agent'}
      </Button>
    </div>
  )
}
