'use client'

import { useActionState, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'

import { createQuoteAction, type CreateQuoteResult } from '@/actions/admin'
import { formatNaira } from '@/lib/format'
import type { PricingDecision } from '@/services/pricing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FormError } from '@/components/shared/field'
import { toast } from '@/components/ui/sonner'

function toKobo(nairaValue: string) {
  const n = Number(nairaValue)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export function QuoteForm({
  taskId,
  suggested,
}: {
  taskId: string
  suggested?: {
    serviceFeeNaira: number
    serviceChargeNaira: number
    confidence?: 'unknown' | 'low' | 'medium' | 'high'
    requiresManualReview?: boolean
    reasons?: string[]
    snapshot?: PricingDecision
  }
}) {
  const router = useRouter()
  const [serviceFee, setServiceFee] = useState(String(suggested?.serviceFeeNaira ?? ''))
  const [serviceCharge, setServiceCharge] = useState(
    String(suggested?.serviceChargeNaira ?? ''),
  )
  const [additionalFee, setAdditionalFee] = useState('0')

  const [state, formAction, isPending] = useActionState<CreateQuoteResult | null, FormData>(
    createQuoteAction,
    null,
  )

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? 'Quote sent.')
      router.refresh()
    }
  }, [state, router])

  const totalKobo = useMemo(
    () => toKobo(serviceFee) + toKobo(serviceCharge) + toKobo(additionalFee),
    [serviceFee, serviceCharge, additionalFee],
  )
  const serviceChargeKobo = toKobo(serviceCharge)
  const transportKobo = Math.round(serviceChargeKobo * 0.2)
  const executionKobo = serviceChargeKobo - transportKobo
  const agentShareKobo = Math.round(serviceChargeKobo * 0.6)

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="taskId" value={taskId} />
      <input
        type="hidden"
        name="pricingSnapshot"
        value={suggested ? JSON.stringify(suggested) : ''}
      />
      <input type="hidden" name="pricingConfidence" value={suggested?.confidence ?? ''} />
      <input
        type="hidden"
        name="requiresManualReview"
        value={String(Boolean(suggested?.requiresManualReview))}
      />
      <FormError message={state && !state.ok ? state.error : null} />

      {suggested?.snapshot ? (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p className="font-medium">Pricing engine breakdown</p>
          <div className="flex justify-between gap-3 text-muted-foreground">
            <span>Task execution estimate</span>
            <span className="font-medium text-foreground">{formatNaira(suggested.snapshot.executionPriceKobo)}</span>
          </div>
          <div className="flex justify-between gap-3 text-muted-foreground">
            <span>Route fare estimate</span>
            <span className="font-medium text-foreground">{formatNaira(suggested.snapshot.transportPriceKobo)}</span>
          </div>
          {suggested.snapshot.taskExpenseKobo > 0 ? (
            <div className="flex justify-between gap-3 text-muted-foreground">
              <span>Task expenses</span>
              <span className="font-medium text-foreground">{formatNaira(suggested.snapshot.taskExpenseKobo)}</span>
            </div>
          ) : null}
          {suggested.snapshot.paymentHandlingFeeKobo > 0 ? (
            <div className="flex justify-between gap-3 text-muted-foreground">
              <span>Payment handling</span>
              <span className="font-medium text-foreground">{formatNaira(suggested.snapshot.paymentHandlingFeeKobo)}</span>
            </div>
          ) : null}
          <div className="flex justify-between gap-3 border-t pt-2">
            <span className="font-semibold">Engine estimate</span>
            <span className="font-semibold">{formatNaira(suggested.snapshot.totalKobo)}</span>
          </div>
          {suggested.reasons?.length ? (
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {suggested.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      {suggested?.requiresManualReview ? (
        <div className="rounded-lg border border-warning/30 bg-warning-subtle/40 p-3 text-sm">
          <p className="font-medium">Transport fare needs operations confirmation</p>
          <p className="mt-1 text-muted-foreground">
            The route is new or has no reliable observations. Enter the locally confirmed transport amount before sending.
          </p>
        </div>
      ) : suggested?.confidence ? (
        <p className="text-xs text-muted-foreground">
          Transport data confidence: <span className="font-medium capitalize">{suggested.confidence}</span>
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="serviceFeeNaira" label="Service fee (₦)" required error={fieldErrors?.serviceFeeNaira}>
          {(props) => (
            <Input
              {...props}
              name="serviceFeeNaira"
              type="number"
              min="0"
              step="50"
              value={serviceFee}
              onChange={(e) => setServiceFee(e.target.value)}
              required
            />
          )}
        </Field>
        <Field
          name="serviceChargeNaira"
          label="Total service charge (₦)"
          required
          hint="Transportation and task execution are calculated automatically."
          error={fieldErrors?.serviceChargeNaira}
        >
          {(props) => (
            <Input
              {...props}
              name="serviceChargeNaira"
              type="number"
              min="0"
              step="50"
              value={serviceCharge}
              onChange={(e) => setServiceCharge(e.target.value)}
              required
            />
          )}
        </Field>
      </div>

      <Field name="additionalFeeNaira" label="Additional charges (₦)" hint="Optional">
        {(props) => (
          <Input
            {...props}
            name="additionalFeeNaira"
            type="number"
            min="0"
            step="50"
            value={additionalFee}
            onChange={(e) => setAdditionalFee(e.target.value)}
          />
        )}
      </Field>

      <Field name="additionalFeeNote" label="Note for additional charges" hint="Shown to the customer if there's an additional charge">
        {(props) => <Input {...props} name="additionalFeeNote" placeholder="e.g. Parking / entry fee" />}
      </Field>

      <div className="rounded-lg border bg-muted/40 p-3.5 text-sm">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Transportation (20%)</span>
          <span>{formatNaira(transportKobo)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-muted-foreground">
          <span>Task execution fee (80%)</span>
          <span>{formatNaira(executionKobo)}</span>
        </div>
        <div className="my-2 border-t" />
        <div className="flex items-center justify-between">
          <span className="font-medium">Go Agent payout (60% of service charge)</span>
          <span className="font-semibold">{formatNaira(agentShareKobo)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-muted-foreground">
          <span>Concierge Go share (40% of service charge)</span>
          <span>{formatNaira(serviceChargeKobo - agentShareKobo)}</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Transportation is included in the agent payout; it is not added twice.
        </p>
      </div>

      <Field name="notes" label="Notes for the customer" hint="Optional">
        {(props) => <Textarea {...props} name="notes" rows={2} />}
      </Field>

      <Field name="expiresInHours" label="Quote expires in (hours)">
        {(props) => <Input {...props} name="expiresInHours" type="number" min="1" max="168" defaultValue={48} />}
      </Field>

      <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-3.5">
        <span className="text-sm font-medium">Total to customer</span>
        <span className="font-display text-lg font-bold tracking-tight">{formatNaira(totalKobo)}</span>
      </div>

      <Button type="submit" loading={isPending}>
        Send quote
      </Button>
    </form>
  )
}
