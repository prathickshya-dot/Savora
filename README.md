# SAVORA

Waste less. Save more. Make every ingredient count.

Savora is a mobile-first kitchen and grocery app. It starts with an empty inventory and contains no default user or personal demo records.

## Run locally

```sh
npm install
npm run dev
```

Open http://localhost:3000. Device-only mode saves to this browser and does not sync. To use real accounts and cloud data, configure Supabase by following [SETUP.md](./SETUP.md) and apply the SQL migration in `supabase/migrations/`.

The current cloud schema stores a private, revisioned data record per user. Do not treat this build as household-sharing capable. Offline caching is limited to the public application shell; cloud mutations are paused offline.

First-time authenticated and device-only users can complete the optional **Make Savora Yours** survey. Versioned preferences and incomplete survey answers are stored in the existing user-data record (or this device's local data in device-only mode); no migration is required. Users can review preferences, account details, settings, help, and a JSON data export from the profile menu. Web push, profile-photo upload, and secure account deletion are not configured and are not represented as available.

Available integrations include Open Food Facts barcode lookup, ZXing camera/image scanning, Tesseract.js receipt OCR with user review, and TheMealDB recipe discovery. Recipe search can also use optional Spoonacular and consent-gated Google Search grounding, with a separate AI-generated recipe option when providers have no match. The Smart Meal Planner supports a Monday–Sunday calendar, manual meals from personal/saved/current online recipes, edits and moves, repeat/delete actions, confirmed AI plan previews, and a reviewed shopping-list generator. Planner records and preferences are stored in the user's existing Savora data record; no schema migration is required. AI meal suggestions are not verified recipes or allergy-safety advice. Declared allergens are checked against generated ingredient names, but users must review ingredients and labels and account for cross-contact. The planner does not automatically deduct inventory or invent prices. Ask Savora AI and its Gemini configuration remain unchanged. Other AI suggestions are clearly labeled and record changes require user action. A versioned notice is shown before Gemini receives messages, relevant kitchen data, grounded-search context or a chosen ingredient image. Chat history stays in the browser. Household sharing, web push and normalized purchase/waste history are not implemented. See [SETUP.md](./SETUP.md) for provider setup and data-handling details.

Savora AutoFresh imports valid receipt items into the existing My Kitchen inventory immediately after on-device OCR, records an actual detected receipt total once, supports idempotent retries and receipt-scoped undo, and offers consent-gated Gemini extraction to update the same batches. FoodKeeper reference-based estimates are distinguished from package/storage check reminders; the version 128 snapshot (modified `09-06-2018`) is not manufacturer expiry data or a food-safety guarantee. Cloud imports require `supabase/migrations/202612020001_savora_autofresh_receipts.sql`; cloud Undo Import additionally requires `supabase/migrations/202612020002_savora_undo_receipt.sql`. AutoFresh stores reminders in the app but does not provide background notifications or web push. See [SETUP.md](./SETUP.md) and [FINAL_TEST_REPORT.md](./FINAL_TEST_REPORT.md) for limitations and test evidence.

See [AUDIT_REPORT.md](./AUDIT_REPORT.md) for what was inspected, verified and left for future work.
