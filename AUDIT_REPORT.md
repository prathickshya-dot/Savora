# Savora application audit

## Follow-up: Smart Meal Planner

Implemented a persistent weekly planner using the existing per-user `savora_user_data.data` document. It adds a Monday–Sunday calendar, previous/next week navigation, manual/personal and saved/current-online recipe selection, edit/move/repeat/delete actions, serving and cooking-time fields, a reviewable AI preview, declared-allergen checks, and a confirmed shopping-list action. No SQL migration was added and no existing records are deleted. Ask Savora AI, authentication, and Gemini/Supabase configuration were not changed.

Verification for this follow-up: `npm run lint` and `npm run build` passed. A fresh production build was opened at `localhost:3001`; the planner rendered seven day cards with two-column desktop layout and a single-column 390px mobile layout, with no horizontal overflow. In a separate device-only browser origin, a temporary meal was created, survived reload, was deleted, and was confirmed absent from local storage after cleanup. The existing `localhost:3000` account was only viewed/navigated; no cloud records were changed. Live Gemini generation, Supabase cloud persistence and AI preview editing were not live-tested and still need authenticated isolated-account verification.

Audit scope: the existing Next.js project in this workspace, the running `http://localhost:3000` application, supplied frontend source, package/configuration files and available interactions. Supabase credentials are configured locally; the app's Supabase public endpoints were reachable, but authenticated write flows were not performed as part of this recipe work.

## Findings and implementation status

| Severity | Finding and root cause | Status |
|---|---|---|
| Critical | No database schema or persistence service existed. Inventory, list, expenses and budget were browser localStorage only, including for signed-in accounts. | Added Supabase per-user document table, RLS, revision checked writes, realtime subscription and sync-state UI. Requires developer credentials and migration application; cloud behavior cannot be validated against an unconfigured project. |
| High | Supabase sign-in/sign-up existed only as an optional client integration. No profile trigger, confirmation-password control, actual name display, or user-facing account-service fallback. | Added profile trigger/RLS migration, full name and confirm-password validation, show/hide password, reset-password update route, metadata-based name display, generic unavailable state. Requires a configured Supabase project to test authentication end-to-end. |
| High | Recipe discovery had one provider and no personalized assistant or recipe fallback. | Added optional Spoonacular search, provider-aware de-duplication and source attribution; Google Search-grounded published recipe discovery; structured AI recipe generation; and My Recipes persistence, including restoration of legacy TheMealDB favorites stored only as IDs. |
| High | AI features lacked recipe-card, meal-plan and image-recognition workflows, and did not connect dietary preferences. | Added authenticated Gemini recipe cards in chat with Save/Start Cooking actions, a persistent Smart Meal Planner with review/confirm before applying generated plans, dietary/allergy preferences, reviewed ingredient-photo candidates, and confirmation before AI-suggested records are changed. Versioned consent discloses kitchen context, Google Search grounding and chosen ingredient images. |
| High | The Scan tab only routed to a basic screen; there was no central action sheet, barcode image upload, or PWA shell. | Added a scan action sheet, ZXing camera and image decode, Open Food Facts lookup, receipt image OCR review, Gemini ingredient-photo review, manifest, icons and service worker. Receipt OCR extraction is candidate-level and does not reliably recover every requested field or detect duplicate receipts. |
| Medium | Navigation changed React state only, so browser history did not follow page navigation. | Added query-backed history and popstate handling. |
| Medium | The earlier home screen showed a fictional person and prefilled grocery/budget/meal information. Recipe cards could imply food photography belonged to individual recipes. | Removed sample personal records, fictional greeting and recipe-card photographs; empty accounts remain empty. Recipe discovery uses text-only cards. |
| Medium | Grocery rows had no correction/edit flow, consumption records, waste ledger, categories, or full purchase metadata. | **Partially fixed.** Add/edit/delete, batch storage, category, purchase date/cost, reminder date, shelf-life note, notes, search, category/location filtering and reminder/name sorting are available. Consumption history and waste records remain unimplemented. |
| Medium | No install manifest, app icons, service worker, offline indication, or safe-area navigation handling existed. | Added these. Offline cache includes public shell assets only; authenticated cloud mutations pause offline. |
| Medium | No documented setup or app-specific audit report existed. | Added `SETUP.md` and this report. |

## Files changed or added

- `src/app/page.tsx` — auth UX, cloud persistence/realtime, sync states, browser navigation, scan actions and integrations.
- `src/app/globals.css` — account, sync, scan-sheet, PWA/mobile styles.
- `src/app/layout.tsx` — PWA metadata.
- `src/lib/recipes.ts` — removed unrelated recipe photo assignments.
- `src/lib/recipes/types.ts`, `src/lib/recipes/providers/themealdb.ts` — normalized online recipe model and provider adapter.
- `src/app/api/recipes/search/route.ts` — validated, server-side TheMealDB search endpoint.
- `src/lib/recipes/providers/spoonacular.ts` — optional server-side Spoonacular search adapter.
- `src/lib/ai/server.ts`, `src/app/api/ai/chat/route.ts`, `src/app/api/ai/recipes/route.ts` — authenticated Gemini service and APIs.
- `src/app/api/ai/meal-plan/route.ts`, `src/app/api/ai/recognize-ingredients/route.ts`, `src/app/api/recipes/grounded/route.ts` — meal planning, reviewed photo recognition and source-verified grounded recipes.
- `src/app/api/recipes/photos/route.ts`, `src/app/api/recipes/lookup/route.ts` — provider-photo matching and restoration of legacy TheMealDB/Spoonacular favorites (Spoonacular requires its API key).
- `supabase/verify_savora_user_data.sql` — read-only database verification checks.
- `supabase/migrations/202611270001_savora_user_data.sql` — profiles/data tables, constraints, triggers, RLS and realtime.
- `.env.example` — Supabase public configuration names and empty server-only provider credential placeholders.
- `public/manifest.webmanifest`, `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `public/sw.js` — PWA files.
- `README.md`, `SETUP.md`, `AUDIT_REPORT.md` — project and setup documentation.

## Validation performed

- `npm run lint` — passed.
- `npm run build` — passed.
- Local browser interaction — searched TheMealDB for Arrabiata and verified a real published result displayed its source, ingredient quantities and instructions; checked the explicit empty My Recipes state.
- AI endpoint authorization smoke checks — chat, meal planning, grounded search and photo recognition all rejected unauthenticated requests.
- Local browser interaction — checked sign-in/create-account entry, device-only entry, empty inventory, grocery add and persistence after reload, grocery deletion, recipe detail and missing-item list generation, shopping-list deletion, scan navigation and Open Food Facts lookup using a real barcode.
- Barcode external service smoke check — Open Food Facts returned product details for the tested barcode.
- Gemini Search grounding, image recognition, chat, meal planning and generated recipe responses were not live-tested in this change. A new consent version requires the user to review and accept the expanded disclosure before those requests run. Spoonacular remains optional and was not live-tested.

## Not verified / remaining work

- Supabase account registration, email verification, password reset, profile trigger, data RLS, realtime and revision conflicts: **not tested**, no project URL/key configured.
- Gemini response quality/availability and Google Search grounding: **not live-tested** in this change; the expanded disclosure must first be accepted by the user. AI endpoints require a valid Supabase access token.
- Ingredient-photo recognition and seven-day plan generation: **not live-tested** against Gemini; both require authenticated user data and current consent. Image candidates and generated plan records require user review/confirmation.
- Spoonacular results/quota/terms: **not tested**; configure its optional server-side API key to enable and test it.
- Receipt OCR against a supplied receipt: **not tested**; OCR heuristics need field-level and duplicate-import improvements.
- Live camera scanning and permission-denied/device compatibility: **not tested** in the browser session.
- Dedicated automated unit/E2E tests, household isolation/roles, normalized financial and waste ledgers, shopping checkout, account deletion/export and push notifications remain outstanding. AI rate limiting is process-local and must be replaced with a shared limiter before horizontal scaling/public launch.
- Storage policies are not created because private receipt/photo uploads are not persisted by this build.

TheMealDB's documented development key is used by default. A publicly released app requires its supporter key. Gemini and Spoonacular credentials are server-side deployment configuration and are not included here. Do not commit `.env.local`; the Supabase public configuration is local developer setup, not an administrative credential.

## Follow-up: personalized onboarding and account settings

Added a multi-step, optional **Make Savora Yours** survey for authenticated and device-only sessions. It collects goals, household details, dietary preferences, allergies (kept distinct from dislikes), optional wellness preferences, budget confirmation, cooking preferences/equipment, shopping/storage preferences, reminder interests and supported appearance/currency choices. A review step offers per-section editing. Incomplete answers and the active step are persisted under the existing per-user JSON record or device-only local data. Cloud onboarding remains on the review screen until the existing revision-checked save reports success. Completed and skipped onboarding statuses prevent repeated prompts; existing users with no status are offered onboarding only after their data loads.

Added profile, account details, Settings, Help, About, privacy/data and terms-availability pages. Profile name changes use Auth metadata and the existing owner profile row; email changes use Supabase's verification flow; password changes reauthenticate; data export downloads the current account and app-data JSON. The home screen can surface one real goal-relevant action, and a matching selected cuisine is applied as a provider filter when that exact cuisine is supported. Existing Ask Savora chat UI/route/configuration were not changed; saved constraints are now supplied to the separate recipe-generation and meal-plan endpoints, with simple generated-recipe ingredient name checks against declared allergens.

No SQL migration was created. Preferences use the existing private `savora_user_data.data` document and preserve unrelated collections. Push reminders, photo uploads, account deletion, Tamil translations, non-metric units, a feedback service, and owner-approved legal documents remain unavailable and are explicitly disclosed. Currency selection changes display labels only and does not convert historical amounts.

Validation for this follow-up: lint, standalone TypeScript check, and production build passed. On a clean isolated `127.0.0.1:3002` origin in device-only mode, browser checks confirmed the survey appears, multi-selection and Back preserve an answer, the active step and answers survive reload, optional steps can be skipped, the review reflects actual entered preferences, saving returns to an empty home, and a goal-based home action appears. At 390px, the survey and profile pages had no horizontal overflow. Settings/profile menu navigation, a JSON export, and currency preference persistence were exercised in device-only mode. Authenticated Supabase onboarding writes, email/password changes, live Gemini personalization, and account isolation remain unverified; no existing cloud user's records were edited.
