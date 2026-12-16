import { Check, Circle } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { TaskStatus } from '@/types/database'

const STEPS: { label: string; statuses: TaskStatus[] }[] = [
  { label: 'Requested', statuses: ['submitted', 'under_review'] },
  { label: 'Quoted', statuses: ['quoted'] },
  { label: 'Paid', statuses: ['awaiting_payment', 'paid'] },
  { label: 'Agent assigned', statuses: ['assigned'] },
  { label: 'On the way', statuses: ['en_route', 'arrived', 'in_progress'] },
  { label: 'Confirmation', statuses: ['awaiting_confirmation', 'completed'] },
]

export function TaskProgressStepper({ status }: { status: TaskStatus }) {
  const currentIndex = STEPS.findIndex((step) => step.statuses.includes(status))
  const terminal = status === 'cancelled' || status === 'disputed'

  if (terminal) {
    return (
      <div className="rounded-2xl border bg-card px-4 py-3">
        <p className="text-sm font-semibold">
          {status === 'cancelled' ? 'This task was cancelled' : 'This task is under review'}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Check the task updates below for the latest information.
        </p>
      </div>
    )
  }

  return (
    <section
      aria-label="Task progress"
      className="rounded-2xl border bg-card px-4 py-4 shadow-sm sm:px-5"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Your task progress</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {status === 'awaiting_confirmation' ? 'Waiting for your confirmation' : currentIndex >= 0 ? STEPS[currentIndex].label : 'Preparing your request'}
          </p>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
          {currentIndex >= 0 ? `Step ${currentIndex + 1} of ${STEPS.length}` : 'In progress'}
        </span>
      </div>

      <ol className="flex items-start overflow-x-auto pb-1">
        {STEPS.map((step, index) => {
          const done = currentIndex > index || status === 'completed'
          const current = currentIndex === index
          return (
            <li key={step.label === 'Confirmation' && status === 'awaiting_confirmation' ? 'Your confirmation' : step.label} className="flex min-w-[5.25rem] flex-1 flex-col items-center">
              <div className="flex w-full items-center">
                {index > 0 ? (
                  <span className={cn('h-0.5 flex-1', done || current ? 'bg-primary' : 'bg-border')} />
                ) : (
                  <span className="h-0.5 flex-1 bg-transparent" />
                )}
                <span
                  className={cn(
                    'grid h-7 w-7 shrink-0 place-items-center rounded-full border-2',
                    done
                      ? 'border-primary bg-primary text-primary-foreground'
                      : current
                        ? 'border-primary bg-primary/10 text-primary ring-4 ring-primary/10'
                        : 'border-border bg-background text-muted-foreground',
                  )}
                  aria-current={current ? 'step' : undefined}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <Circle className="h-2 w-2 fill-current" />}
                </span>
                {index < STEPS.length - 1 ? (
                  <span className={cn('h-0.5 flex-1', done ? 'bg-primary' : 'bg-border')} />
                ) : (
                  <span className="h-0.5 flex-1 bg-transparent" />
                )}
              </div>
              <span className={cn(
                'mt-2 max-w-[5.5rem] text-center text-[10px] font-medium leading-tight sm:text-xs',
                current ? 'text-primary' : done ? 'text-foreground' : 'text-muted-foreground',
              )}>
                {step.label}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
