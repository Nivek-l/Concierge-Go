# Concierge Go: AI and deployment configuration

This branch adds configurable OpenRouter model fallback for the existing chat, task-draft, and task-interpretation flows. It does not require a new Supabase table or a new Supabase Edge Function.

## 1. OpenRouter

1. Create or use an OpenRouter account and generate an API key.
2. In Vercel, open the Concierge Go project, then Settings -> Environment Variables.
3. Add the variables below to Preview first. Add them to Production only after the preview deployment has been tested.

```env
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your_openrouter_key
OPENROUTER_CHAT_MODEL=openrouter/free
OPENROUTER_DRAFT_MODEL=nex-agie/nex-n2.5-pro:free
OPENROUTER_CHAT_FALLBACK_MODELS=nex-agie/nex-n2.5-pro:free
OPENROUTER_TASK_FALLBACK_MODELS=openrouter/free
```

The model IDs above reflect the project's current defaults and should be checked against the models available to your OpenRouter account. You can replace them with other model IDs available to your account. Keep the fallback variables comma-separated if you want more than one fallback.

Do not put OPENROUTER_API_KEY in a NEXT_PUBLIC_ variable, browser code, GitHub, or Supabase client settings. It is a server-side secret and belongs in Vercel environment variables (and .env.local only for local development).

## 2. Existing Supabase settings

No new Supabase secret or schema change is required for this model-fallback update. Keep the existing Supabase project URL, anon key, and service-role key exactly where the application already expects them. Never expose SUPABASE_SERVICE_ROLE_KEY in client-side code or a NEXT_PUBLIC_ variable.

## 3. Keep payments unchanged

Do not change PAYMENT_MODE, PAYSTACK_SECRET_KEY, NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY, or PAYOUT_MODE as part of this AI update. Keep the existing Paystack setup and current manual/automatic payout choice unchanged.

## 4. Deploy and verify

1. Set the variables in Vercel Preview.
2. Redeploy the preview deployment so the new environment variables are loaded.
3. Test a normal assistant conversation, generate a task draft, and test task interpretation.
4. If a model fails, check Vercel Function Logs for events named concierge_ai_model_attempt. Logs include operation, model, outcome, and duration; they intentionally exclude customer prompts and API keys.
5. Once preview works, copy the same AI variables to Production and redeploy Production.

A fallback is attempted when a configured model errors, times out, returns a non-JSON response, or returns no assistant content. Free model availability and rate limits are controlled by the provider; this code cannot guarantee unlimited free requests.

## 5. What this update does not change

This update does not implement agent matching, automatic payouts, new pricing rules, or changes to task/payment records. Those should be built and tested as separate features against the existing database schema and business rules.
