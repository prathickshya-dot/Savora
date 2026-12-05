# SAVORA developer setup

## What this build needs

Required to run the frontend and local device mode:

- Node.js compatible with the project's Next.js version.
- npm.

Required for real email accounts and cross-device cloud data:

- A Supabase project.
- Project URL and public anon/publishable key in local environment variables.
- The SQL migration in `supabase/migrations/`.

The Supabase values are developer deployment configuration. They are never requested from app users. The browser may contain only the public anon key; never put service-role keys, database passwords or private credentials in `NEXT_PUBLIC_*`.

## Install and run

```sh
npm install
npm run dev
```

Open http://localhost:3000. Without Supabase, sign-in and account creation report that account service is unavailable. Device-only mode remains usable and stores that browser's data locally. It is not a cloud account and does not sync to another device.

## Configure Supabase (accounts and cloud app data)

1. Create a Supabase project at https://supabase.com/dashboard.
2. In **Project Settings → API**, copy the project URL and public anon/publishable key.
3. Copy `.env.example` to `.env.local` and set:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```

   The app also accepts the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` variable name.
4. Apply `supabase/migrations/202611270001_savora_user_data.sql` in the Supabase SQL Editor (or apply it through your chosen Supabase CLI migration workflow). It is safe to rerun: the migration replaces only its named policies and triggers in a transaction, and checks whether realtime publication membership already exists.
5. Run the read-only checks in `supabase/verify_savora_user_data.sql` to confirm the expected tables, columns, RLS policies, constraints, triggers, index and realtime publication membership.
6. In **Authentication → URL Configuration**, set the local URL to `http://localhost:3000/` and add the production URL after deployment. Add both to the allowed redirect URLs.
7. Enable email/password authentication and set email confirmation policy/templates in Supabase Auth.
8. Restart the Next.js server after changing `.env.local`.

The migration creates profiles on auth user creation and a private user data row table. Row-level policies restrict each profile and data row to `auth.uid()`. It enables realtime for the single user data table. The app uses revision-checked updates; if a concurrent update or network failure is detected, it stops further cloud writes and displays **Unable to sync** with a retry action rather than claiming success.

The current cloud record contains the user's inventory, shopping list, expense ledger and budget. It is a single revisioned JSON document per user, not a normalized household database. Household collaboration, invitations, private file storage and shared data are not implemented. Do not enable sharing or claim household isolation features from this schema.

### Personalization, profile and settings

The optional **Make Savora Yours** survey appears after the authenticated user's data record is loaded if that record has no onboarding status. A user can skip it; completed or skipped users are not prompted on later visits. Incomplete answers and the active survey step are retained in the same revisioned `savora_user_data.data` document. Device-only answers remain under `savora-data-local` in that browser and are never described as cloud-synced. Existing records normalize missing preference fields to safe defaults. This feature adds no migration or separate profile table.

The structured `preferences` object includes onboarding version/status, goals, household details, dietary choices, dislikes, declared allergy answers, cuisine, cooking/equipment, shopping/storage preferences, reminder interests, appearance, language, currency, and measurement units. Existing `dietaryPreferences`, `allergies`, `householdSize`, and `budget` keys remain for backward compatibility. Writes preserve other JSON collections through the current whole-record revision-checked save flow.

Profile name updates use Supabase Auth metadata and the user's existing `profiles` row. Email changes use `supabase.auth.updateUser` and depend on the project's email verification settings. Password changes reauthenticate with the current password before calling Supabase Auth. Account creation date and email verification are read from the authenticated Supabase user. Contact phone/country values, when entered, are stored in the user's private app-data JSON record.

The account page uses initials; profile-photo upload is not configured. Reminder preferences record interests only: there is no configured reminder delivery or web-push subscription service, and the app does not request browser notification permission. Language is English-only and measurements are metric-only until genuine alternatives are implemented. Currency selection changes displayed currency labels; it does not convert or revalue prior budgets/expenses.

Users can download the currently loaded account and app-data JSON. This export includes private details, including any declared allergy preferences; store it securely. Permanent account deletion is deliberately unavailable because this project has no protected server-side Supabase Auth deletion service or retention workflow. Add one before offering deletion. Project-owner-approved Terms of Use and Privacy Policy, a support inbox, and legal contact information must be supplied before public release; the app does not invent these details.

### Online recipe discovery

The Recipes page searches TheMealDB for recipe names, ingredients, cuisines and categories. The documented test key `1` is used when `THEMEALDB_API_KEY` is unset, which is suitable for development/education. Public app-store releases require a supporter key; see [TheMealDB API terms and key guidance](https://www.themealdb.com/api.php). Configure an eligible key server-side.

Optionally set `SPOONACULAR_API_KEY` for an additional source. The app combines and de-duplicates TheMealDB and Spoonacular results, attributes each result to its provider, and reports provider/quota failures instead of presenting them as empty searches. Spoonacular access is subject to your account plan, quota and API terms; review those before enabling it in a public release. Keep all provider keys server-side, never in `NEXT_PUBLIC_*`.

Search results use text-based recipe cards with provider-supplied names, ingredients, instructions, source links and, when available, cooking times and servings. Recipe photographs are not required or displayed on cards. Provider gaps are not filled with invented data.

The Recipes page can search Google Search-grounded sources when Gemini is configured and the user has accepted the current AI data-use notice. Only recipes with source URLs present in Gemini's grounding metadata are displayed as published; results without a verified source are omitted. Grounded results do not receive fabricated photographs. My Recipes stores complete recipe details with their source/type and can restore legacy TheMealDB and Spoonacular favorites that were previously stored only as IDs; restoring Spoonacular favorites requires its API key.

### Savora AI (optional)

Set `GEMINI_API_KEY` to a key from [Google AI Studio](https://aistudio.google.com/) to enable Savora AI chat, structured recipe generation, Google Search-grounded recipe discovery, ingredient-photo recognition and AI meal-plan previews. Google Search grounding availability depends on the selected Gemini model and API support. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`; use a model available to your API key and review Google's pricing, quota and current model lifecycle before deployment. Both settings are server-only. Never prefix the key with `NEXT_PUBLIC_`.

Add optional keys to `.env.local` (never commit that file):

```dotenv
SPOONACULAR_API_KEY=your_spoonacular_key
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Savora AI requires a signed-in Supabase cloud account; device-only mode is not sent to the AI. The server verifies the user's Supabase access token and reads the user's data under existing row-level security; it does not use a service-role key. The versioned in-app data-use notice must be accepted before requests can send recent chat messages, inventory, expiry reminders, shopping list, current-month spend, budget or saved dietary preferences to Google Gemini. Meal-plan requests also include the selected dates/categories, household size and declared allergy/preferences fields. For ingredient recognition, the image explicitly chosen by the user is also sent to Gemini for that request and is not stored by Savora. Grounded search sends the search query and relevant kitchen context to Gemini with Google Search grounding enabled. Chat history is stored only in that browser's local storage, not synchronized to Supabase, and can be cleared from the chat panel.

Chat answers, generated recipes and meal plans are AI output, may be inaccurate and are not verified recipes or food-safety advice. AI-generated content is labeled as such. Photo-recognition results are reviewable candidates; users must select and confirm inventory additions. AI meal plans remain previews until the user confirms adding them to the calendar; declared allergens are checked against ingredient names, but this does not guarantee ingredient or cross-contact safety. Planner meals, allergies, household size and preferences are saved in the existing `savora_user_data.data` JSON document, so the planner requires no additional SQL migration. Existing accounts without these JSON keys load with empty meal plans and safe defaults. The planner only adds recipe ingredient names that are not found in current inventory or the unchecked shopping list; it does not convert stock units, deduct inventory or estimate prices. Saving an AI recipe and adding AI-suggested shopping ingredients also require a separate user action. The current rate limit is per server process, not a distributed production limiter; configure a host-level or shared rate limit before horizontal scaling or public launch. API credentials are not included in this repository.

## Authentication behavior

- Email registration records the full name in Supabase user metadata; the SQL trigger creates the corresponding profile row.
- Email verification is governed by Supabase Auth's project settings.
- Password reset returns to the app root; add the root URL to Supabase's allowed redirect URLs.
- Google sign-in is intentionally not shown because no OAuth provider is configured.
- The app does not fake sign-in when credentials are missing.

## Available integrations

- Barcode lookup: Open Food Facts public product API; no Savora API secret is required. Product data can be incomplete. A barcode does not identify a batch date.
- Barcode camera/image decoding: ZXing in the browser. Camera access requires browser permission and HTTPS, except localhost.
- Receipt OCR: Tesseract.js in the browser. Receipt candidates are not trusted automatically and require review.
- Savora AI chat, recipe generation, grounded recipe search, ingredient-photo recognition and AI meal-plan generation require server-side Gemini configuration and explicit user consent. Manual meal planning works without Gemini. Spoonacular search is optional and requires its own key. Web push is not implemented.

### Savora AutoFresh

AutoFresh uses the FoodKeeper JSON reference catalogue bundled at `src/data/foodkeeper.json`. Its metadata identifies USDA FSIS FoodKeeper data, source URL `https://fsis.usda.gov/shared/data/EN/foodkeeper.json`, version 128, modified `09-06-2018`, and CC0 1.0. The official dataset is also listed in the [Data.gov FoodKeeper catalogue](https://catalog.data.gov/dataset/fsis-foodkeeper-data). The USDA download endpoint returned HTTP 403 while the snapshot was assembled, so the bundled copy came from a public mirror that attributes the source and license. This is a fixed historical snapshot, not an automatically refreshed or complete worldwide product catalogue. Regional aliases help match common Indian ingredient names; unmatched foods receive no invented reference duration.

Receipt OCR runs on-device. Optional Gemini extraction is a separate endpoint, requires a signed-in Supabase user and a receipt-specific checkbox, and uses the existing server-side `GEMINI_API_KEY`/`GEMINI_MODEL` configuration. The receipt image and OCR text are sent only after that consent; Savora does not store the image. A printed barcode is looked up in Open Food Facts only if the digits appear in both the scanned OCR and the extracted source line. That catalogue match is a review hint, not proof of package identity. No barcode can provide a manufacturer's batch expiry.

After on-device OCR, named receipt items are automatically added to the same inventory used by Add Groceries. Unknown quantity and price stay unknown; invalid lines are excluded without blocking other valid items. A detected receipt total is recorded once as an expense. The upload uses an image-and-receipt fingerprint to make retries and repeated scans idempotent. Optional, receipt-consented Gemini extraction can update the same imported batches rather than appending duplicates. Imported items remain editable from My Kitchen, and Undo Import removes only batches and the expense linked to that receipt. The Undo button requires the follow-up migration below.

An explicit printed package date remains distinct from an estimated freshness reminder. A reference estimate uses the lower end of a matched FoodKeeper date-of-purchase range and assumes unopened, correctly stored food; it is not a manufacturer expiry date or a safety guarantee. When there is no compatible reference, Savora schedules a clearly labeled package check for the next day or storage check for three days later, anchored to the recorded purchase date or scan date. These are check reminders only, not shelf-life estimates. The FoodKeeper snapshot is version 128, modified `09-06-2018`, and does not include suitable durations for every Indian grocery, processing form, or product variant. AutoFresh has no configured background scheduler or web-push delivery.

For authenticated cloud imports, apply `supabase/migrations/202612020001_savora_autofresh_receipts.sql` after `202611270001_savora_user_data.sql`. Then apply `supabase/migrations/202612020002_savora_undo_receipt.sql` to enable the atomic, revision-checked Undo Import action. The first migration creates the per-user receipt fingerprint ledger and atomic revisioned import RPC; the second adds a user-scoped compare-and-swap undo RPC. These migrations are not applied automatically and have not been live-tested against a Supabase project. Cloud save failures retain the extracted rows and expose Retry Import; device-only mode stores imported data locally.

## Checks

```sh
npm run lint
npm run build
```

## Mobile testing and PWA installation

The web manifest, Savora icons and service worker are included. Run a production server over HTTPS for service-worker installation on real devices:

```sh
npm run build
npm run start
```

For local network testing, expose the app through a trusted HTTPS development tunnel, then open that URL on Android or iOS. Android browsers can offer **Install app**. On iOS, use Safari's **Share → Add to Home Screen**. Offline mode caches the public app shell only; it does not cache private Supabase responses or uploads. Authenticated mutations are paused while offline.

## Deployment

Deploy this Next.js app to a Node-compatible host. Configure the Supabase public environment values and only the optional provider keys you have provisioned in the host's environment settings, apply the database migration once, and configure the production auth redirect URL. Serve over HTTPS. Do not deploy `.env.local`.

## Not included yet

This is not yet a complete production release. Live Gemini model behavior, Google Search grounding availability and photo recognition should be exercised with the configured project after accepting the latest data-use notice; Spoonacular also requires a developer key. There is no normalized purchase/consumption/waste history, household sharing, account deletion/data export, notification scheduler, push subscription, distributed AI rate limiter or broad automated end-to-end suite. The PWA shell is installable but offline cloud writes are read-only. See `AUDIT_REPORT.md` for current validation and known gaps.
