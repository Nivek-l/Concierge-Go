# Concierge Go — Calabar Build with AI Hackathon 2026

**You ask. We handle it.**

Concierge Go is a Calabar-first digital concierge that helps people delegate everyday real-world tasks to local Go Agents. It is designed for more than parcel delivery: customers can request errands, document collection and submission, shopping, property checks and other on-the-ground services through one organised workflow.

**Live application:** https://conciergego.vercel.app

## The problem

Everyday tasks often require someone to physically visit an office, shop, institution or property. When people are busy, live outside the city, or simply cannot be present, they rely on scattered calls, personal contacts and WhatsApp messages. It can be difficult to understand the cost, coordinate a reliable person and follow what is happening.

Concierge Go brings task requests, operations review, quotations, agent coordination and task progress into one digital experience.

## What to explore in the hackathon build

- **AI-assisted task intake:** customers can describe an errand conversationally. The configured OpenRouter integration helps turn the conversation into a structured task draft for the customer to review.
- **Structured task requests:** AI-assisted and manual requests use the task form, where customers can review the task details, location, timing and instructions before submission.
- **Operations-reviewed quotations:** administrators review requests and provide a transparent quote breakdown. Quotes are reviewed by operations; this build does not claim autonomous AI pricing.
- **Customer, Go Agent and admin experiences:** separate workflows support requesting, coordinating and carrying out tasks.
- **Task progress and live location:** the task experience includes a progress stepper and a live map showing the Go Agent and task location, with destination and opt-in customer location context where available.
- **Road routing:** the current map uses Leaflet, OpenStreetMap tiles and an OSRM-compatible routing service.
- **Agent reservation and assignment logic:** the codebase includes server-side agent reservation and capacity-aware assignment logic. End-to-end payment-confirmed assignment depends on the target Supabase migrations and payment configuration being applied and tested.
- **Installable web app:** the application is designed as a mobile-first progressive web app.

## How the workflow works

1. A customer describes an errand using the AI assistant or opens the manual request form.
2. The customer reviews and submits the structured request.
3. Operations reviews the request and sends a quote.
4. The customer reviews the quote and proceeds to checkout when payment is enabled.
5. The system reserves an eligible agent and confirms assignment after successful server-side payment verification, when the relevant database migrations and payment configuration are active.
6. The Go Agent carries out the task and updates progress.
7. The customer reviews the completion evidence and confirms the result.

## Technology

- Next.js App Router and React
- TypeScript
- Supabase: PostgreSQL, Auth, Storage and Realtime
- OpenRouter for configured AI model access
- Leaflet and OpenStreetMap for maps
- OSRM-compatible routing
- Paystack for customer checkout when enabled
- Vercel

## AI implementation

OpenRouter is used as the model gateway for AI chat and task drafting. The assistant helps interpret a natural-language errand and prepare a structured draft. The customer remains responsible for reviewing and confirming the details before submitting a task.

The application also includes fallback handling for situations where the model provider is unavailable. A fallback response is not a successful model-generated response and should not be presented as one.

## Run locally

Requirements: Node.js 22+ and npm, plus a configured Supabase project.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Populate `.env.local` with the required project credentials. Never commit secrets. See `.env.example` for the environment variable names and defaults.

Common configuration includes:
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `AI_PROVIDER`, `OPENROUTER_API_KEY` and model settings for model-powered AI
- Paystack keys and `PAYMENT_MODE` when checkout is enabled
- `NEXT_PUBLIC_ROUTING_API_URL` when using a custom OSRM-compatible routing service

Apply the Supabase migrations in `supabase/migrations` to the target project before testing database-dependent features. In particular, agent reservation and assignment depend on the corresponding migrations being present in that database.

## Checks before running a demo

```bash
npm run typecheck
npm test
npm run build
```

A successful build does not by itself verify production environment variables, Supabase migrations, payment callbacks, AI provider access or live GPS. Those must be tested in the actual demo environment.

## Demo limitations to keep in mind

- AI model responses require a valid OpenRouter configuration. Fallback responses should not be described as model-generated.
- Quotations are operations-reviewed, not autonomous AI prices.
- Payment-confirmed agent assignment requires the relevant Supabase migrations and a working payment verification flow.
- Live tracking requires agent location permission, active task tracking, Supabase Realtime and working map/routing services.
- The current map is Leaflet/OpenStreetMap with OSRM-compatible routing, not Google Maps.
- Public map tiles and public routing endpoints are not guaranteed high-volume production infrastructure.

## Repository

This repository contains the Concierge Go application and the implementation submitted for the Calabar Build with AI Hackathon 2026.
