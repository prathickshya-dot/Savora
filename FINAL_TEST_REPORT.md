# Savora — Final QA and Production Readiness Report

## Executive summary

The existing application builds successfully and the tested device-only flows work. This is **not a production-readiness certification**: authenticated Supabase persistence and isolation, live Gemini behavior, broad end-to-end coverage, PWA installation/offline behavior, and deployment settings were not fully verified. Do not deploy until the required configuration and manual checks below are completed.

No Supabase or Gemini configuration was changed, no existing user data was edited, and no deployment was performed. No SQL migration was added for the Smart Meal Planner; its data uses the existing per-user JSON document.

## Test evidence

| Area | Result | Evidence and scope |
|---|---|---|
| ESLint | **PASS** | `npm run lint` completed successfully. |
| TypeScript | **PASS** | `npx tsc --noEmit` completed successfully. |
| Production build | **PASS** | `npm run build` completed successfully. A successful build does not verify external services or runtime behavior. |
| Local app availability | **PASS** | `http://localhost:3000` returned HTTP 200. A separate production preview at `http://localhost:3001` was used for browser checks. |
| PWA asset endpoints | **PASS (HTTP only)** | Manifest, service worker, and app icon returned HTTP 200. Installability and offline behavior were not tested. |
| AI API guards | **PASS (smoke checks)** | Meal-plan invalid input returned 400 and unauthenticated access returned 401. Earlier smoke checks also confirmed unauthenticated rejection for chat, grounded recipe search, and ingredient recognition. Live Gemini responses were not tested. |
| Online recipe provider | **PASS (smoke check)** | A real TheMealDB biryani search returned a titled recipe with ingredients and instructions. Provider quotas, regional search completeness, Spoonacular, and Google Search grounding were not exhaustively tested. |
| Kitchen inventory UI | **PASS (isolated device-only browser)** | Added a temporary batch, confirmed it rendered with quantity/category, confirmed the Dairy filter excluded it, then removed it and confirmed the empty state returned. The temporary record was cleaned up. Edit and consume flows were not successfully verified in this pass. |
| Smart Meal Planner UI | **PASS (limited browser checks)** | Earlier isolated preview checks confirmed the seven-day planner, desktop layout, 390px mobile layout without horizontal overflow, and a temporary meal surviving reload and then being deleted. Authenticated cloud sync, AI generation, preview editing, and all planner actions were not verified. |
| Other core UI flows | **PARTIAL** | Earlier documented checks covered sign-in/create-account entry, device-only entry, empty inventory, grocery add/reload/delete, recipe detail and missing-item list generation, shopping-list deletion, scan navigation, and Open Food Facts lookup for a real barcode. This was not a comprehensive test of every form, filter, modal, or button. |
| Authenticated persistence and RLS | **NOT VERIFIED** | The migration and policies were inspected, but no isolated authenticated account was used to test write/read persistence, logout/login recovery, concurrent updates, or cross-user isolation. |
| Gemini chat, grounded search, recipe generation, photo recognition, meal planning | **NOT VERIFIED LIVE** | Requires valid server-side Gemini credentials, authenticated user context, and consent. No live model response was asserted as a pass. |
| Mobile, tablet, desktop | **PARTIAL** | Planner responsive layout was checked at 390px and desktop. The whole application was not systematically tested at mobile, tablet, and desktop sizes. |
| Camera, PWA install, offline behavior | **NOT VERIFIED** | Permission prompts, physical camera behavior, install prompts, offline launch, and cache privacy were not exercised in a browser/device. |
| Vercel deployment, SMTP/email confirmation | **NOT VERIFIED** | No deployment was performed and provider project settings were not audited at runtime. |

## Implemented feature inventory

The codebase and project documentation describe the following existing functionality:

- Email account flows backed by Supabase when configured, plus a separate device-only mode.
- Kitchen inventory batches, quantities, categories, storage locations, reminder dates, purchase details, search/filter/sort, and editing/removal UI.
- Barcode lookup through Open Food Facts, camera/image decoding, receipt OCR review, and Gemini ingredient-photo recognition with user review.
- Online recipe discovery through TheMealDB, optional Spoonacular, Google Search grounding when supported/configured, and separately labeled AI-generated recipes.
- Text-only recipe cards, saved recipes, favorites, recipe detail, and cooking flows.
- Shopping list and budget/expense views.
- A Smart Meal Planner with week navigation, manual and recipe-backed meals, serving sizes, edit/move/repeat/delete actions, AI plan preview, and shopping-list generation.
- Ask Savora AI and its existing Gemini configuration were left unchanged during this audit.
- PWA manifest, icons, and a service worker are present.

This list reflects code/documentation presence, not a claim that every feature passed end-to-end testing.

## Incomplete or unverified functionality

- **Household sharing/collaboration is not implemented.** The current data model is one private JSON document per user; it has no household membership or invitation model.
- **Leftover Rescue, Waste Diary, Smart Restock, web push notifications, and normalized consumption/waste history are not implemented** according to the existing project documentation.
- Supabase account creation, email confirmation, password reset, authenticated cloud writes, realtime updates, and persistence across logout/login need isolated-account tests.
- No automated browser E2E test suite or dedicated test script is defined in `package.json`.
- AI output, Google Search grounding availability, provider quotas, generated recipe quality, ingredient recognition accuracy, and declared-allergen handling need live testing. AI content must not be treated as verified nutrition or food-safety advice.
- Receipt OCR is candidate-level and is not documented as reliable for every field or duplicate receipt detection.
- Offline mode has not been validated. Cloud mutations are documented as paused offline.
- The database stores inventory and other app state in JSON. The migration enforces ownership and top-level JSON collection types, but does not independently enforce nested inventory quantity rules, data deduplication, or expense-calculation semantics at the database layer.

## Bugs found and fixed during this audit

- The onboarding household selector could show “Just myself” with the default household size of 2. Selecting “Just myself” now sets the size to 1; the review screen was retested and showed “Just myself · 1 person.”
- A browser locator ambiguity interrupted one earlier edit-flow attempt; that was a test interaction issue, not an application defect. No test groceries were added.

## Database and migration requirements

The application expects the existing migration:

- `supabase/migrations/202611270001_savora_user_data.sql`

It creates the profile and per-user data tables, ownership RLS policies, profile/data triggers, revision metadata, and realtime publication membership. Confirm it has been applied to the target Supabase project and run the read-only checks in `supabase/verify_savora_user_data.sql`.

The planner stores meal data/preferences in the existing `savora_user_data.data` JSON record and does not require an additional migration. No migration was applied as part of this audit.

Before release, verify through an isolated test account that user A cannot read or modify user B's profile/data, and verify save/reload/logout/login behavior without using or modifying real user records.

## Security findings and limitations

| Severity | Finding | Status |
|---|---|---|
| Medium | AI request throttling is process-local, not distributed. Limits may be bypassed across multiple server instances or reset during restarts. | Documented production risk; configure a shared/host-level limiter before horizontal scaling or public launch. |
| Low / hardening | Nested inventory values and duplicate/expense invariants are not enforced by the current JSON schema constraints. | Runtime validation and database protections were not exhaustively tested; add server-side validation/constraints before relying on these as integrity guarantees. |
| Informational | The security-review agent reported no vulnerabilities in the changes it reviewed. | This is not a full penetration test or a certification of the entire application. |

Positive design evidence from source inspection: Supabase row-level policies compare row ownership with `auth.uid()`; AI endpoints verify authenticated context; the reviewed AI implementation uses user-scoped access rather than a service-role key; provider credentials are documented as server-only; and the service worker was inspected as caching public app shell assets rather than authenticated records. These observations do not replace runtime or deployment verification.

## Missing configuration and pre-release checks

Required for real accounts and cloud persistence:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the documented legacy anon-key variable)
- Apply the Supabase migration listed above.

Optional integrations:

- `GEMINI_API_KEY` and optionally `GEMINI_MODEL` for Gemini features.
- `SPOONACULAR_API_KEY` for the optional additional recipe provider.
- `THEMEALDB_API_KEY` for a production-eligible TheMealDB key; the documented fallback test key is for development/education, not an app-store release.

Before production, verify secrets exist only in the hosting provider's server environment, not in `NEXT_PUBLIC_*`, browser bundles, logs, or committed files. Review each provider's quotas, pricing, terms, model availability, and data-processing requirements.

## Deployment readiness and exact Vercel checklist

**Status: not cleared for production deployment.** Deployment was intentionally not performed.

1. Apply and verify the Supabase migration in the production Supabase project.
2. In Vercel project settings, add the Supabase public URL/key and only the server-side AI/recipe provider keys that will be used. Do not add a service-role key to the client or any `NEXT_PUBLIC_*` secret.
3. In Supabase Auth URL Configuration, set the production site URL and allow the exact production and preview redirect URLs required by the app. Remove obsolete/untrusted redirect entries.
4. Configure production email SMTP, sender identity, confirmation and password-reset templates, and test delivery/redirects. Supabase default email sending may be unsuitable or rate-limited for production use.
5. Run `npm run lint`, `npx tsc --noEmit`, and `npm run build` against the release commit and Vercel environment.
6. Deploy first to a protected preview. Test account registration/verification, login/logout, password reset, account isolation, cloud persistence after refresh, recipes, AI consent, AI failures/rate limits, and mobile layouts using dedicated test accounts.
7. Verify HTTPS, CSP/security headers as configured, API error behavior, provider quota handling, logs without secrets/PII, and rollback procedure.
8. Promote to production only after the manual checks below pass. No deployment has been triggered by this report.

## Required manual verification before release

- Test Supabase registration, confirmation, login, reset, logout, and data recovery using disposable accounts.
- Test RLS isolation with two users and attempt both reads and writes across user IDs.
- Test concurrent cloud updates and conflict/retry behavior.
- Exercise all app navigation, dialogs, validation/error states, filters, add/edit/delete/consume actions, shopping list, budget/expenses, saved recipes, cooking mode, planner actions, and scan modes.
- Test Gemini chat, recipe generation, grounded recipe lookup, image recognition, and meal-plan generation using actual credentials; inspect failures, consent, user confirmation, rate limits, and sensitive-data handling.
- Test camera access on supported devices, PWA installation, offline launch, offline mutations, and ensure authenticated data is never served from public caches.
- Check the full UI at 390px mobile, tablet, and desktop widths; inspect console/network failures and keyboard/screen-reader basics.
- Verify production email delivery and all Supabase redirect URLs.

## Follow-up: onboarding, profile and settings implementation

The existing application has now been extended with a structured, versioned preference object in the existing `savora_user_data.data` document. No new SQL migration was created. Legacy inventory, recipe, shopping, expenses, budget, household size, dietary preference and allergy keys continue to normalize as before.

### Implemented in this follow-up

- Added the multi-step **Make Savora Yours** survey with goals, household/lifestyle, food style/restrictions/cuisines/dislikes, optional allergy answer and custom allergens, conditional wellness choices, budget range plus exact amount confirmation, cooking/time/equipment, shopping/storage, reminder interests, appearance, supported currencies, and a final review with per-section edit links.
- Persisted incomplete survey answers and current step, and added completed/skipped status checks after account data load. Cloud completion stays pending until the existing cloud save reports success. Device-only preferences remain local and the UI explicitly says they are not cloud-synced.
- Added profile and account pages with the actual Supabase name/email/verification/creation date when authenticated, initials instead of a fictional photo, profile-name editing, secure Supabase email-change requests, current-password reauthentication before password update, optional contact fields, and a JSON data export.
- Added grouped Settings, Help Centre, About, privacy/data and terms-availability pages. Unsupported push delivery, photo upload, permanent account deletion, Tamil language, alternative measurement units, and owner-approved legal documents are visibly unavailable rather than falsely enabled.
- Applied supported saved preferences to a home goal action, default household serving state, saved cuisine filter when a provider supports the selected cuisine, and the separate AI recipe-generation and meal-planning services. Ask Savora chat UI/route/configuration were not changed. AI allergy checks compare ingredient names only and do not establish product or cross-contact safety.
- The header profile menu now links to profile, account details, settings, preferences, recipes, planner, budget and help. Theme and currency selections persist in the existing account/device data. Currency selection changes display formatting only; it performs no exchange conversion.

### Follow-up tests actually run

| Test | Result | Evidence |
|---|---|---|
| ESLint | **PASS** | `npm run lint` passed after implementation. |
| TypeScript | **PASS** | `npx tsc --noEmit` passed after implementation. |
| Production build | **PASS** | `npm run build` passed and included the preferences-aware AI routes. |
| Clean-origin device-only onboarding | **PASS** | On `http://127.0.0.1:3002`, onboarding appeared after entering device-only mode. No cloud account was used in this test. |
| Multi-select and Back | **PASS** | Selected “Reduce food waste”, advanced, went Back, and confirmed the choice remained selected. |
| Draft resume | **PASS** | Household type/size and step were written locally; after reload the survey resumed at the next question. The test inspected the stored local preference record. |
| Optional skips and review | **PASS** | Skipped optional survey steps and observed the review. Unanswered fields showed “Not provided”; entered household and goal selections were shown. |
| Finish and home personalization | **PASS** | Saved on device, returned to the empty home screen, and saw the matching goal-focused Kitchen action. No sample groceries or planned meals were added. |
| 390px responsive check | **PASS (limited)** | Survey and profile view document widths matched viewport width at 390px. Settings full-page layout was not exhaustively audited. |
| Profile/settings menu | **PASS (limited)** | Menu opened with profile/settings/help/account links; profile page displayed device-only state without invented name/email. Settings and Help navigation were exercised. |
| Export and currency | **PARTIAL** | Clicked the JSON export control and saw its success notification; local preference JSON contained the selected USD code. Download-file contents were not independently inspected. Currency conversion is intentionally not performed. |
| Authenticated Supabase onboarding/profile/account changes | **NOT TESTED** | No disposable authenticated test account was available/used. |
| Gemini allergy/preferences behavior | **NOT TESTED LIVE** | Route code includes saved constraints; no live Gemini request was made. Name-based screening cannot resolve hidden/compound product ingredients or cross-contact. |
| Account deletion, push, photo upload, legal/support integrations | **UNAVAILABLE** | These are explicitly disclosed as not configured; no fake or success-shaped operations were added. |
| Existing user's cloud data | **PRESERVED / NOT MUTATED** | Browser tests used a clean `127.0.0.1` origin in device-only mode. The shared `localhost:3000` authenticated account was not edited. |

This follow-up does **not** make the application production-ready. Authenticated persistence and RLS isolation, email verification/password workflows, live AI behavior, broader regression coverage, push/install/offline behavior, account deletion, and deployment settings remain unverified or unavailable as listed above. Apply no migration for this feature; existing accounts will be prompted once their current data record loads if they have no onboarding status.

### Final verification after the last edits

| Test | Result | Evidence |
|---|---|---|
| ESLint | **PASS** | `npm run lint` passed after wiring `otherDietaryPreferences` through persistence and AI recipe/meal-plan preference context and fixing the household-size mismatch. |
| TypeScript | **PASS** | `npx tsc --noEmit` passed after the same final edits. |
| Production build | **PASS** | `npm run build` completed successfully; Next.js generated all listed app and API routes. |
| Production preview | **PASS** | `next start --port 3001` returned HTTP 200 on the isolated `127.0.0.1` origin. |
| Onboarding household value | **PASS** | Selected “Just myself”; the size changed to 1 and final review displayed “Just myself · 1 person.” |
| Onboarding completion | **PASS (device-only)** | Saved the review and returned to the empty home screen. No inventory or meal-plan records were created. |
| Settings at 390px | **PASS (horizontal overflow)** | `document.documentElement.scrollWidth` equaled the 390px viewport width. |
| Currency persistence | **PASS (device-only)** | Selected USD, reloaded Settings, and confirmed USD remained selected. This verifies formatting preference persistence only, not conversion. |
| JSON export | **PARTIAL** | Clicking the export control showed the app's “Your Savora data export was downloaded” notification. The integrated browser did not expose a download event, so the resulting file contents were not independently inspected. |
| Test data cleanup | **PASS** | Cleared local and session storage on the isolated `127.0.0.1:3001` test origin and confirmed it returned to the sign-in/device-only entry screen. No authenticated `localhost:3000` data was touched. |

These are targeted checks, not full end-to-end coverage. Cloud-account persistence/RLS, account email/password operations, live Gemini behavior, PWA installation/offline behavior, and the rest of the app remain unverified as noted above.

## Savora AutoFresh implementation and verification

### Implemented

- Added the bundled USDA FSIS FoodKeeper reference snapshot at `src/data/foodkeeper.json` and a searchable catalogue in the Scan view. The included snapshot metadata reports version 128, modified `09-06-2018`, 128 products, and identifies the USDA FSIS source and CC0 1.0.
- Added regional aliases and normalization for common Indian ingredient names, FoodKeeper category matching, storage suggestions, lower-bound reminder estimates, source/duration/assumption metadata, package-label checks for high-risk or unsupported products, and dated package/storage check reminders when no compatible duration exists. Check reminders are explicitly not expiry predictions.
- Receipt OCR now automatically calls the existing `createInventoryItem` path used by manual inventory and persists the resulting items into the same `AppData.inventory` collection. It preserves unknown quantities/prices as `null`, records a detected receipt total once, and updates the home/Kitchen/recipe inventory state without an extra confirmation. Cloud failures retain OCR rows and expose retry; device-only saves remain separate.
- Receipt fingerprints now include the SHA-256 image digest and receipt details. A save lock prevents repeated callbacks, and the cloud RPC ledger makes cross-request imports idempotent. Optional consented Gemini extraction can select only an existing FoodKeeper ID; its selected duration is always read from the bundled dataset, never generated by Gemini.
- Added a receipt-scoped Undo Import operation that removes only inventory batches and expense tied to that fingerprint. `supabase/migrations/202612020002_savora_undo_receipt.sql` adds the revision-checked authenticated cloud RPC; receipt ledger entries remain to block accidental re-import after undo.
- Corrected storage defaults so an available freezer duration is not treated as the default for refrigerated products, and reject matching dry mung beans to the FoodKeeper mung bean sprouts entry.
- Kept a read-only receipt review after automatic import, with View Kitchen, Review Imported Items, Undo Import, and a retry path when cloud save fails. Uncertain date/source entries are listed under Needs attention without blocking other valid items.
- Extended the separate signed-in Gemini receipt-extraction endpoint to classify against the existing FoodKeeper ID list when the user explicitly consents. It uses existing Gemini server configuration, validates the selected ID against the bundled catalogue, and does not permit model-generated durations. Ask Savora chat and its route/configuration were not changed.
- Added further legitimate FoodKeeper aliases for supported cheese, oils, nuts, condiments, spices, produce and grains. No shelf-life duration was added outside the source dataset.
- Added Open Food Facts receipt lookup only when a valid barcode appears in both OCR text and the extracted source line. Matches are review hints and do not replace the receipt name or expiry data.
- Added a Supabase migration for a per-user receipt fingerprint ledger and atomic receipt import RPC with expected-revision checking. This migration is required for cloud receipt imports.
- Added the missing Room temperature choice to manual inventory editing and filtering.
- Updated README and setup documentation with data provenance, migration instructions, consent/data handling, and known limitations.

### AutoFresh tests actually run

| Test | Result | Evidence |
|---|---|---|
| ESLint | **PASS** | `npm run lint` completed successfully after automatic import, date reminder and undo changes. |
| TypeScript | **PASS** | `npx tsc --noEmit` completed successfully after automatic import, date reminder and undo changes. |
| Production build | **PASS** | `npm run build` completed successfully; the receipt extraction route remains present. |
| FoodKeeper/receipt helper checks | **PASS (isolated)** | Verified 128 snapshot entries; 20 English/Tamil/Hindi alias cases; Indian date parsing and invalid-date rejection; multi-item receipt line parsing with quantity, package size and price; tax/total exclusion; total parsing; egg 3–5 week fridge reference; milk with no compatible DOP duration; check reminders on purchase-date +1 day / +3 days and scan-date fallback; UHT mismatch rejection; no dry mung bean → sprouts mismatch; and image-hash fingerprint repeat protection. |
| 30-term normalization/reference exercise | **PASS (exploratory, not a quality guarantee)** | For `Milk, Toned MLK 500GM, Paal, Eggs, Anda, Muttai, Rice, Basmati, Tomato, TOM 500GM, Thakkali, Potato, Aloo, Onion, Vengayam, Apple, Orange, Banana, Brinjal, Okra, Ginger, Garlic, Coriander leaves, Curd, Paneer, Atta, Rava, Moong dal, Jeera, Cumin powder`, 22 terms matched a catalogue record, 14 had compatible FoodKeeper duration ranges and generated reference-based reminders, 10 had package-check dates, 6 had storage-check dates, and all 30 received a calendar date. Terms repeat some ingredients; this is not unique product coverage. Confirmed printed package dates in this exercise: 0. |
| Previous/current coverage comparison | **NOT CERTIFIED** | An earlier exploration recorded 16 record matches and 8 estimates, but its exact input/packaging flags were not preserved as a reproducible baseline. Current results above are explicit and repeatable; do not claim a precise coverage increase against the earlier run. |
| Production preview availability | **PASS** | Built app returned HTTP 200 at `http://127.0.0.1:3005/`. |
| Scan view browser check | **PASS (limited)** | On a clean isolated device-only preview, Scan/AutoFresh loaded, displayed the automatic-import notice, and FoodKeeper search for “eggs” showed “Eggs · in shell” and 3–5 week fridge guidance. The preview contained no test grocery records. |
| Mobile overflow | **PASS (limited)** | At 390px on Scan view, document width was 390px. |
| Final production preview | **PASS (limited)** | A fresh preview at `http://127.0.0.1:3006/` returned HTTP 200. Its isolated Scan view showed the automatic-import notice; at a 390px viewport, document width was 390px. Local and session storage were cleared afterward; no groceries were imported. Temporary preview processes were stopped. |
| Automatic import UI execution | **NOT TESTED WITH A RECEIPT** | The browser confirmed the automatic-import copy and scan control, but no receipt image was uploaded. No receipt was supplied in this turn, so the import callback was not exercised end-to-end. |
| Real receipt accuracy | **NOT TESTED** | Receipt OCR, item grouping, actual quantities/prices, printed date association and real receipt total accuracy require an actual receipt image. |
| Live Gemini extraction/classification | **NOT TESTED** | No consented authenticated live request was made. Gemini output quality, reference selection and API/rate-limit behavior are not verified. |
| Open Food Facts receipt barcode lookup | **NOT TESTED** | No receipt with a clearly OCR-readable barcode was available. Existing direct barcode lookup and the new conditional receipt path were not live-tested here. |
| Supabase persistence, duplicate race, undo RPC and RLS isolation | **NOT TESTED** | Migrations were inspected but not applied to an isolated Supabase project. Device-only behavior does not prove cloud persistence, atomicity or user isolation. |
| Scheduled reminders or push delivery | **UNAVAILABLE** | The app stores reminder metadata and displays it in inventory/Use Me First; it has no configured scheduler or web-push delivery. |

### Bugs and limitations recorded

- Initial helper checks exposed that single-token regional aliases (including “anda”) did not match FoodKeeper records, and the Protein/Dairy category mismatch prevented eggs from resolving. Alias boundaries and egg-category matching were corrected and retested.
- Initial catalogue search included results merely because a broad category contained the query (for example “Butter” for “eggs”) and included “Pasta without eggs.” Search was narrowed to product names/subtitles and excludes negative subtitle matches; the final browser/helper check showed only the relevant egg reference.
- A targeted match check found that dry mung dal could resolve to the FoodKeeper record for mung bean sprouts because its display name is shared. Matching now requires an explicit sprouts term for that reference; dry dal returns no FoodKeeper match or date estimate.
- Receipt batches with unknown quantities or line prices are no longer rejected or converted into invented values; unknowns remain unknown in storage. The UI can show package/storage check due dates even without a verified shelf-life range; these are housekeeping reminders only, not durations or safety guidance.
- FoodKeeper data is a historical snapshot, not live manufacturer data. The official download endpoint returned HTTP 403 while the dataset was assembled; the included file uses a public mirror that attributes the source and CC0 1.0. No automatic refresh or complete international synonym catalogue is implemented.
- Conservative estimates use the lower end of FoodKeeper's date-of-purchase range and explicitly assume unopened, correctly stored food. The feature does not know actual opening/handling history. These dates are not manufacturer expiry dates, food-safety guarantees, or proof that food is safe/unsafe.
- Receipt OCR/model extraction can omit or misread receipt rows; import review and correction remain available. Exact duplicate image uploads are fingerprinted, but differently photographed copies or receipts without unique printed identifiers can evade detection or collide in edge cases.
- No migration was executed. Apply `supabase/migrations/202612020001_savora_autofresh_receipts.sql` after `supabase/migrations/202611270001_savora_user_data.sql`, then apply `supabase/migrations/202612020002_savora_undo_receipt.sql` to enable cloud undo.
- Root cause of the earlier missing inventory import: receipt OCR wrote candidates only into the transient `receiptRows` review state; inventory creation and persistence were invoked only by the manual “Confirm & Add All” button. The OCR completion callback now invokes the shared inventory creation and persistence flow directly.
- Root cause of sparse shelf-life dates: the bundled catalogue is a historical 128-record subset; exact/alias matching did not cover many regional or variant names, and a missing compatible FoodKeeper duration previously returned a blank date. Matching now includes additional source-backed aliases and Gemini may choose only a validated ID from that existing catalogue after explicit consent. Unsupported durations are not invented; a separate dated package/storage check policy is used instead.
- Data source limitation: the current implementation still integrates only the bundled USDA FSIS FoodKeeper snapshot for durations. FoodSafety.gov charts and manufacturer-specific catalogues have not been integrated, and Google Search grounding is not used for storage guidance. The image/receipt helper counts measure deterministic matching, not full worldwide coverage.
- Receipt cloud-sync fix (2026-12-03): the reported “latest cloud changes must sync” error was thrown by a frontend preflight condition before the receipt RPC request. That condition treated pending debounced saves or stale sync-block flags as a hard failure. Receipt import now waits for an in-flight save, reads the authenticated user's current row, reconciles when cloud data already matches, and conditionally flushes local pending data only when its revision is unchanged. Revision conflicts are surfaced without overwriting newer cloud data, and receipt rows remain available for retry. Lint, TypeScript, and production build pass; an authenticated import, database response, and persistence cycle were not verified in this environment.
- Universal scanner follow-up (2026-12-03): `src/lib/receipt-image.ts` now applies browser image-orientation metadata, bounded upscaling/downscaling, grayscale and conservative contrast enhancement for local Tesseract OCR; original image bytes remain the source for consented Gemini processing and receipt fingerprints. Tesseract line confidence and deterministic row/math checks identify low-confidence lines for review rather than automatically importing them. The parser now handles common weighted and quantity/rate/amount rows, keeps unit price separate from line amount, filters common receipt metadata, preserves product descriptions containing billing words, reports line-total reconciliation without changing prices, and rejects ambiguous non-Indian numeric dates. Gemini's receipt-only structured schema now separates receipt metadata from item fields and enforces arithmetic mismatch review; the existing chatbot and credentials were not changed.
- Scanner validation: two synthetic parser/reconciliation fixtures passed (weighted quantity/rate/amount; quantity/rate/amount plus billing-word product name) and four date ambiguity/expiry-label cases passed. The isolated production preview returned HTTP 200 and the Scan page had no horizontal overflow at 390px. These are unit/smoke checks, not scans of actual receipts. No authorized real receipt, authenticated Supabase import, live Gemini extraction, or accuracy dataset was available; actual product counts and extraction accuracy are therefore unmeasured.
- Reference-catalogue limitation: the bundled FoodKeeper snapshot remains 128 records modified `09-06-2018`. The official USDA JSON URL returned HTTP 403 in this environment, and FoodSafety.gov's cold-storage page also returned HTTP 403. No replacement data was added and no storage durations were invented. Complete current-data coverage, supplementary sources, regional-name coverage, and reusable verified mapping caches remain incomplete.

### Security and deployment readiness

The receipt endpoint checks explicit receipt consent, authentication, rate limiting, MIME type and payload size, and does not store receipt images. Open Food Facts requests use only a barcode that is visible in both the scanned OCR and matching extracted source line. The SQL RPC derives ownership from `auth.uid()`, uses a restricted search path, checks the per-user fingerprint and expected revision, and rolls back the ledger write if the user-data write fails. The migration and end-to-end authorization were not run against Supabase, so these controls are code-reviewed rather than live-verified. Existing AI throttling is process-local, not distributed.

**Deployment readiness: NOT CERTIFIED.** Build success and limited UI checks are insufficient for production readiness. Before public release, apply and inspect the migration in a disposable Supabase project; test two-user isolation, persistence after refresh/logout/login, duplicate and concurrent receipt submissions, and accurate expense totals; test representative Indian and international receipts; exercise Gemini consent/errors and Open Food Facts matching; verify mobile camera permission, PWA installation/offline cache privacy, and production auth/email/SMTP settings. Do not claim receipt scanning, cloud persistence, reminders delivery, or production readiness as fully tested until those checks pass.
