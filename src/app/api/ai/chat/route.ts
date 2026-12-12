import { NextResponse } from 'next/server'

import { requireCustomerAction } from '@/lib/auth'
import { getAiProvider } from '@/lib/env'
import { logError } from '@/lib/errors'
import { chatWithOpenRouter } from '@/services/ai/openrouter'
import { cleanAiChatReply } from '@/services/ai/sanitize'
import { fallbackChatReply } from '@/services/ai/fallback'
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

    if (!messages.length || messages[messages.length - 1]?.role !== 'user') {
      return NextResponse.json({ error: 'Send a message to continue.' }, { status: 400 })
    }

    if (getAiProvider() === 'openrouter') {
      try {
        const reply = cleanAiChatReply(await chatWithOpenRouter(messages))
        if (!reply) throw new Error('OpenRouter returned no customer-facing text.')
        return NextResponse.json({ reply, provider: 'openrouter', fallback: false })
      } catch (error) {
        logError('api.ai.chat.openrouterFallback', error)
      }
    }

    // Keep the request flow usable without pretending a rules-based reply is
    // the language model. The UI can disclose this fallback to the customer.
    return NextResponse.json({
      reply: fallbackChatReply(messages),
      provider: 'deterministic',
      fallback: true,
    })
  } catch (error) {
    logError('api.ai.chat', error)
    return NextResponse.json(
      { error: 'The AI assistant is unavailable right now. Please try again or use the regular request form.' },
      { status: 500 },
    )
  }
}
