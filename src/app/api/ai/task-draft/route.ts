import { NextResponse } from 'next/server'

import { requireCustomerAction } from '@/lib/auth'
import { getAiProvider } from '@/lib/env'
import { logError } from '@/lib/errors'
import { createTaskDraftFromChat } from '@/services/ai/openrouter'
import { createFallbackTaskDraft } from '@/services/ai/fallback'
import type { AiChatMessage } from '@/services/ai/types'

export const runtime = 'nodejs'

function sanitizeMessages(value: unknown): AiChatMessage[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (item): item is { role: 'user' | 'assistant'; content: string } =>
        Boolean(
          item &&
            typeof item === 'object' &&
            ((item as { role?: unknown }).role === 'user' ||
              (item as { role?: unknown }).role === 'assistant') &&
            typeof (item as { content?: unknown }).content === 'string',
        ),
    )
    .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 4000) }))
    .filter((item) => item.content.length > 0)
    .slice(-20)
}

export async function POST(request: Request) {
  try {
    await requireCustomerAction()
    const body = (await request.json()) as { messages?: unknown }
    const messages = sanitizeMessages(body.messages)

    if (!messages.some((message) => message.role === 'user')) {
      return NextResponse.json({ error: 'Describe a task before creating a request.' }, { status: 400 })
    }

    const customerDescription = messages
      .filter((message) => message.role === 'user')
      .map((message) => message.content)
      .join(' ')
      .trim()
    if (customerDescription.length < 20) {
      return NextResponse.json(
        { error: 'Please describe what needs to be done in a little more detail before building the request.' },
        { status: 422 },
      )
    }

    if (getAiProvider() === 'openrouter') {
      try {
        const draft = await createTaskDraftFromChat(messages)
        if (draft.title.trim().length >= 3 && draft.description.trim().length >= 20) {
          return NextResponse.json({ draft, provider: 'openrouter', fallback: false })
        }
        throw new Error('The model returned an incomplete task draft.')
      } catch (error) {
        logError('api.ai.taskDraft.openrouterFallback', error)
      }
    }

    const draft = await createFallbackTaskDraft(messages)
    return NextResponse.json({ draft, provider: 'deterministic', fallback: true })
  } catch (error) {
    logError('api.ai.taskDraft', error)
    return NextResponse.json(
      { error: 'We could not build the request from this chat. Please try again.' },
      { status: 500 },
    )
  }
}
