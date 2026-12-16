# Concierge Go — Hackathon Demo Runbook

This runbook is designed for a 3–5 minute recording. It is deliberately based on features visible in the current hackathon branch. Do not record a screen or describe a capability unless it has passed the pre-demo check below in the environment you are recording.

## The story to tell

Concierge Go is not simply a delivery app. It helps people delegate real-world tasks that require someone to show up, make enquiries, collect or submit something, shop, inspect or otherwise get work done locally. The product brings the request, quote, agent coordination, progress and proof into one workflow.

## Before recording: make the demo real

Use separate test accounts and test data. Do not use a real customer's personal information.

### Required environment checks

- Open the deployed app in a fresh browser session and sign in as a test customer.
- Confirm the test admin account can see the same customer's submitted task.
- Confirm a verified, available test Go Agent exists and is eligible for the task's city.
- Confirm the Supabase migrations in this branch have been applied to the database used by the demo. In particular, check that the agent reservation functions and reservation table exist.
- Confirm OpenRouter is configured. Send a chat message and build a draft. The interface must not show the basic/deterministic fallback warning if you intend to claim model-powered AI in the recording.
- Confirm Paystack test checkout and the payment callback/webhook work in the demo environment. Never use a live payment just to make a video.
- Confirm the agent app can start location sharing during an active task and that the customer task page receives location changes.
- Confirm the map loads tiles and a road route. The current implementation is Leaflet + OpenStreetMap + OSRM-compatible routing, not Google Maps.
- Run `npm run typecheck`, `npm test` and `npm run build` against the exact branch revision being submitted.

If any of the checks above cannot be completed, remove that part from the demo and say it is still being configured. Do not stage fake tracking, invent a successful payment, or call a deterministic fallback an AI result.

## Recommended 4-minute screen recording

### 0:00–0:30 — Problem

**Show:** Start on the live Concierge Go landing/dashboard screen. Keep the screen moving; do not use a slide deck.

**Say:**
“Everyday tasks can become surprisingly difficult when you cannot be physically present. Maybe you need a document collected, something bought, an office visited or a property checked. Today, these requests often happen through scattered calls and messages, with little visibility into cost or progress. Concierge Go is built to organise that work.”

### 0:30–1:35 — AI-assisted request

**Show:** Sign in as the test customer. Open New Task → Describe it to Concierge AI. Enter a realistic, specific request, for example: “I need someone to visit the University of Calabar, collect my completed document from the relevant office and bring it to an address in Marian. Please confirm the office has released it before leaving.”

**Say:**
“Instead of forcing every customer to understand a long form, they can describe the task naturally. Concierge Go uses the configured language model to help turn that conversation into a structured request. I can then build the draft, inspect the summary and missing information, and continue to the normal form. The customer remains in control: the details are reviewed and corrected before submission.”

**Show:** Click Build request from chat → show the request preview → Review & continue → show the prefilled form. Point out that the pickup address, destination, timing and other required details still need review. Do not submit if the generated details are inaccurate.

### 1:35–2:25 — Request review and transparent quote

**Show:** Submit a prepared test request, then switch to the admin account and open that same task. Show the request details and the quote form. If a quote already exists, use a separate fresh test task rather than editing a paid task.

**Say:**
“Once submitted, the request enters the operations workflow. The team reviews the actual scope and sends a transparent quote. The customer sees the service, transportation and applicable fees separately, rather than receiving an unexplained total. This is an operations-reviewed quote; we are not presenting it as an autonomous AI pricing decision.”

**Show:** If time permits, switch back to the customer and show the quote breakdown and accept/decline controls. Do not proceed to payment unless the payment test environment has been verified.

### 2:25–3:25 — Assignment and live execution

**Show:** If the reservation/payment flow is fully configured, show the customer checkout using test mode, then show the task assigned to the eligible test agent. Switch to the agent view and show the task instructions/status controls. Start tracking from the agent device and return to the customer task page.

**Say:**
“The platform separates the customer, agent and operations experiences. In the configured checkout flow, an eligible verified agent is reserved before payment, and the server confirms the assignment after payment verification. During execution, the agent updates the task and shares location for the active job.”

**Show:** Show the customer progress stepper, agent card and live map. Point out the agent marker, task location, destination if applicable, road route and ETA/distance. If live GPS is not working, do not use a prerecorded or manually moved marker; omit this section and use the remaining time to show the agent task workflow and proof controls.

### 3:25–4:00 — Proof, stack and close

**Show:** Show the proof-of-completion/customer review area if a real test task has reached that stage. Then show the public repository README briefly.

**Say:**
“Concierge Go is built with Next.js and TypeScript, with Supabase handling the database, authentication, file storage and realtime task updates. OpenRouter powers the configured AI request experience, while the map uses Leaflet, OpenStreetMap and OSRM-compatible routing. Our next focus is hardening the live operations workflow, improving reliability and expanding the service coverage. Concierge Go is about one simple idea: you should not have to be physically present for every task to get done.”

## Shorter safe version if live payment or GPS is not ready

Show AI task drafting, the prefilled request form, admin review and the transparent quote. Then show the agent task interface and the tracking map only if a real location update is arriving. Close by explaining that payment-confirmed assignment and live execution are the next operational checks. A smaller demo that works is stronger than a longer demo built on claims that cannot be verified.

## Recording checklist

- Record between 3:00 and 5:00. Aim for about 4:00.
- Show the real product in a browser or phone. No slides in place of the working product.
- Use clean test accounts, close unrelated tabs and hide personal notifications.
- Keep the cursor deliberate and pause briefly after each important action.
- Test the final video link in an incognito/private window.
- Publish the video publicly on an accepted social platform, tag Calabar Tech Community and include `#CTCHackathon2026 #TechConferenceCalabar`.
- Keep the post public and do not delete/re-upload it before the stated Saturday, 19 December deadline.
- Submit the public repository link and make sure this README and the demo runbook are visible.

## Claims you should not make unless separately verified

- “AI automatically sets the price.” Quotes are operations-reviewed in this build.
- “We use Google Maps.” The current map is Leaflet/OpenStreetMap with OSRM-compatible routing.
- “Every payment automatically assigns an agent.” This depends on the migrations, Paystack configuration and verified callback flow being live.
- “The system guarantees an agent.” Agent eligibility and capacity are checked, but availability is operational and can change.
- “Live tracking always works.” It requires agent location permission, active tracking, Supabase Realtime and working map/routing services.
