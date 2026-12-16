# Concierge Go

**You ask. We handle it.**

Concierge Go is a Calabar-first digital concierge for getting everyday real-world tasks done. It connects customers who need something handled with local Go Agents and an operations team. It is broader than parcel delivery: requests can involve document collection or submission, shopping, errands, property checks and other on-the-ground tasks.

Live product: https://conciergego.vercel.app

## The problem

Many local tasks still depend on personal contacts, scattered WhatsApp messages, phone calls or physically visiting an office or business. That makes it difficult to delegate work, understand the cost, follow progress and know whether the task was actually completed.

Concierge Go structures that process in one place.

## What is implemented in this sprint

The following describes code paths present in the hackathon branch. A feature still depends on the relevant deployment configuration and, for database changes, migrations being applied.

- **AI-assisted task intake:** customers can describe an errand in a conversation. The OpenRouter integration can turn the conversation into a structured draft, which is transferred into the regular task form for review. The customer must correct missing details and submit manually.
- **Honest AI fallback:** when the model/provider is unavailable, the API can return a deterministic, rules-based response or draft and the interface labels the fallback. Do not present fallback output as a live model response.
- **Structured task requests:** manual and AI-prefilled requests share the same form for category, city, description, address, optional destination, timing, urgency, budget, instructions, attachments and optional location pins.
- **Operations-led quoting:** the admin sends a quote with a visible breakdown for service, transport, additional charges and platform/task execution fees. The customer can accept or decline with a reason. Pricing is an operations quote; this sprint does not claim an autonomous AI pricing engine.
- **Payment and agent reservation flow:** the branch includes database functions to reserve an eligible verified agent before checkout, then confirm assignment after server-side payment verification. The reservation is time-limited. These database migrations must be applied to the target Supabase project before this flow can be demonstrated end-to-end.
- **Customer, agent and admin workflows:** the application has separate role-based experiences for requesting tasks, executing assigned work and coordinating operations.
- **Task progress and proof:** task status, messages, attachments and completion evidence support the execution and customer-review workflow.
- **Live task map:** the customer task page subscribes to task-location changes through Supabase Realtime. The map uses Leaflet/OpenStreetMap tiles and an OSRM-compatible road-routing endpoint; it can show the Go Agent, task location, optional destination and an opt-in customer location marker. Customer location stays in that browser session and is not sent to the agent by this map control.
- **PWA:** the web application is installable on compatible devices.

## Demo scope and limitations

For a reliable demonstration, use a test customer, a verified test Go Agent and an admin account in a configured environment. Show only workflows that you have personally tested in that environment.

Important limitations to disclose:
- AI chat and task drafting require a working OpenRouter key for model-generated responses. The deterministic fallback is not generative AI.
- The quote is prepared by operations. Do not describe it as automatic or AI-generated pricing.
- Pre-payment agent reservation and server-side assignment depend on applying the new Supabase migrations and configuring the payment provider/webhook correctly.
- Live tracking requires an assigned agent, an active tracking status, permission/location access on the agent device, Supabase Realtime and a working routing endpoint.
- The map currently uses Leaflet, OpenStreetMap and OSRM-compatible routing, not Google Maps.
- The public OSRM endpoint and public OpenStreetMap tile service are suitable for a controlled demo, not a guaranteed high-volume production service.
- Payments, agent payouts, refunds, identity verification and real-world task fulfilment should not be represented as production-validated unless separately tested.

## User journey

1. Customer describes a task in Go Assistant or opens the manual request form.
2. Customer reviews and completes the structured request, then submits it.
3. Operations reviews the request and sends a transparent quote.
4. Customer accepts the quote and proceeds to checkout.
5. The server reserves an eligible verified agent before payment. After payment is verified, the assignment is confirmed.
6. The Go Agent carries out the task and updates its status, with proof where required.
7. The customer reviews the result and confirms completion.

## Technology

- Next.js App Router and React
- TypeScript
- Supabase: PostgreSQL, Auth, Storage and Realtime
- OpenRouter for configured language-model access
- Leaflet and OpenStreetMap for the map
- OSRM-compatible routing service
- Paystack for customer checkout when enabled
- Vercel deployment

## Run locally

Requirements: Node.js 22 or newer, npm, and a configured Supabase project.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Fill in the required values in `.env.local`. Never commit secrets.

At minimum, configure:
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

For model-powered AI, also configure:
- `AI_PROVIDER=openrouter`
- `OPENROUTER_API_KEY`
- `OPENROUTER_CHAT_MODEL`
- `OPENROUTER_DRAFT_MODEL`

For Paystack checkout, configure `PAYMENT_MODE=paystack`, `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` and `PAYSTACK_SECRET_KEY`. Keep `PAYOUT_MODE=manual` unless Paystack Transfers has been separately enabled and tested.

For road routing, configure `NEXT_PUBLIC_ROUTING_API_URL` if using a non-default OSRM-compatible endpoint.

See `.env.example` for the complete variable list and defaults.

## Database setup

Apply the Supabase migrations in `supabase/migrations` in order using the project's normal migration workflow. In particular, the hackathon branch adds agent reservation and assignment-capacity migrations. Do not assume these functions exist in production until the migrations have been applied and verified in the target database.

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```

Run all three before recording or deploying. A successful local check does not prove that production secrets, Supabase migrations, Paystack callbacks or live GPS are configured correctly.

## AI tools

OpenRouter is the model gateway used by the configured chat and task-drafting services. The application includes deterministic fallback handling so the request flow can remain usable when a model is unavailable. The interface/API expose fallback state; a fallback response must not be described as a successful model inference.

## Repository

This repository contains the Concierge Go web application and its supporting application components.

## License

Copyright © 2026 Kevin Iseh-Ntah. All rights reserved. See [LICENSE](LICENSE).
