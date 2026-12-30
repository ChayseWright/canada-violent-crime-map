# Canada Violent Crime Map

An interactive, Cloudflare-Pages-ready web app mapping reported violent crimes across the **500 largest Canadian municipalities** at the smallest available reporting area — while explicitly tracking **address/point-corroborated** incidents separately from **non-address-corroborated** counts under every active filter.

## Key Features

- **Top 500 Canadian municipalities** across all 13 provinces and territories, with zoom-adaptive Leaflet cartography:
  - National/regional zoom: proportional city markers distinguishing point-feed cities (solid crimson) from aggregate-only cities (dashed amber).
  - City/neighbourhood zoom (`zoom >= 9`): individual intersection/block/centroid points color-coded by violent crime category.
- **Violent crime type filters**: Homicide & Attempted Murder, Assault (Levels 1–3), Robbery & Extortion, Sexual Assault & Violations (with privacy-redaction indicator), Firearms & Weapons Offences, Uttering Threats & Harassment, and Other Violent Violations.
- **Explicit non-address-corroborated accounting**: Always displays the exact count and percentage of unmapped violent crimes matching the active filters, with a modal breakdown by cause (`privacy_redacted_sexual_offence`, `municipal_aggregate_only`, `rcmp_detachment_summary`, `statcan_cma_unmatched`) and city.
- **Weekly automated ingestion pipeline**: `scripts/ingest-weekly.mjs` + `.github/workflows/weekly-update.yml` (runs Sundays at 04:00 UTC) targeting disparate Canadian open-data portals (Toronto TPS ArcGIS, Ottawa OPS ArcGIS, Montréal SPVM CKAN, Calgary Socrata, Edmonton, Vancouver, and Statistics Canada Tables `35-10-0177-01` & `35-10-0180-01`).

## Local Development

```bash
npm install
npm run dev
```

To regenerate the deterministic baseline snapshot:

```bash
node scripts/build-baseline-data.mjs
```

To test the weekly ingestion pipeline without overwriting local data:

```bash
node scripts/ingest-weekly.mjs --dry-run
```

## Deploy to Cloudflare Pages

This project includes `wrangler.jsonc`, `public/_headers`, and `public/_redirects`.

### Option A: Cloudflare Pages Git Integration (recommended)
1. Push this repository to GitHub.
2. In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Set build command to `npm run build` and output directory to `dist`.
4. Every Sunday, `.github/workflows/weekly-update.yml` updates `public/data/*.json` and pushes to trigger an automatic Cloudflare Pages rebuild.

### Option B: Wrangler CLI
```bash
npm run build
npx wrangler pages deploy dist --project-name=canada-violent-crime-map
```
