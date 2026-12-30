# Stock-only storefront — December 30, 2026
Approved: river medium 120, large 185; Shay 14/18 cm 78/88, exceptional 20 cm 98; Omer unchanged; Mika 175; Ella 165 (33×14); Gaddy 140. The shop groups river medium/large as distinct products and hides sold-out items, including Gaddy and large river. No delivery or Mix & Match in the public shop. Historic catalog IDs remain in the studio for old orders.

## Stock reconciliation
The inventory manifest and the associated photos are kept outside the repository pending approval. Place the manifest at `sagoliani_stock_2026-12-30.json` and its photo files at the paths it specifies before running reconciliation. Photo associations require physical verification. No stock is automatically marked available.

1. Review the existing studio inventory/allocations, match every physical piece and measure it. Never import an existing unit again.
2. Apply migration 0010 to the intended database, seed/update catalog as needed. Do not rerun the historical November import.
3. Run `node scripts/reconcile_stock.mjs` to see the manifest, then prepare a reconciliation JSON (one row per reviewed physical piece). Example: `{"ref":"stock-2026-12-30:shay-20","unit_id":"<existing UUID or new>","approved":true,"confirmed_exact_photo":true,"confirmed_qc":true,"photo_index":0}`. Only use new after verifying no existing record. Uncertain size/material must be explicitly supplied. Dry-run with the mapping path; apply only after review with explicitly configured Supabase endpoint/service key.
4. Artists can publish an existing ready/pass unit by attaching its exact photo in /admin/inventory; the public view excludes all unavailable units. To unpublish, use the corresponding action. Do not use artwork previews as product photographs.
5. Migration 0010 leaves the old checkout live, preserves old prices, and keeps the new public stock view empty. Only after reconciling the open requests and approving physical stock, run a controlled cutover migration updating catalog prices and enabling stock_internal.stock_storefront_config, coupled with frontend deployment. Do not enable prematurely. A missing Supabase service fails closed (no order bypass). Verify order capture, simultaneous reservation, retries, confirmation, cancellation and completion on staging before release.

## Verification
Run the isolated migration smoke test with `npm install --no-save @electric-sql/pglite@0.3.15` followed by `node scripts/test_stock_migration.mjs`. It builds a fresh schema, creates legacy orders before applying 0010, validates checkout compatibility with activation disabled, verifies isolation from legacy allocation and tests new stock capture, idempotency, duplicate prevention, confirmation, cancellation and delivery. Production execution requires separate approval; do not enable the flag until photos are uploaded and cutover reviewed.

Against the local stack (`supabase start`, `npm run reset:dev`, `npm run dev`): `npm run test:integration` (46 RPC checks; legacy checkout stays live with the flag off), `npm run test:visual` (stock storefront regression with mocked stock data), and `npm run test:studio-admin` (full e2e — stock capture from the real storefront, admin confirmation with the exact photograph, no-replace/no-reallocate, legacy production legs, and cancel-releases-back-to-shop; requires `psql` on PATH to toggle the stock flag in `stock_internal`).

## Cutover runbook (approved December 30, 2026)
Execute in order, verifying each stage before the next. The stock flag lives in `stock_internal`, which PostgREST does not expose; flip it with SQL against the production database.

1. Apply migration `0011_catalog_prices.sql` to production and record it in `supabase_migrations.schema_migrations` (version `0011`, name `catalog_prices`). The live legacy storefront keeps working; requests captured in the transition window use the approved prices.
2. Merge the stock storefront PR to `main`; Render deploys the stock-only frontend. Until the flag is enabled the public shop shows its "collection updating" state — no orders can be placed and no errors are shown.
3. Enable the stock-only checkout:
   `update stock_internal.stock_storefront_config set enabled = true where singleton;`
4. Verify: `storefront_stock` (anon) returns exactly the published pieces, the live shop lists them with their photographs, and a full reservation round-trip works (capture, confirm, cancel releases the unit back to the shop).

Rollback for the checkout switch: set `enabled = false` and redeploy the previous frontend build — the deployed stock-only frontend cannot submit legacy payloads, and the legacy capture RPC rejects stock payloads while the flag is off (fail closed in both directions).

## Future
Future products and manufacturing decisions are out of scope for this rollout.
