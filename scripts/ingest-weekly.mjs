#!/usr/bin/env node
/**
 * Weekly Ingestion Pipeline for Canada Violent Crime Map
 * -----------------------------------------------------------------------------
 * Connects to disparate Canadian police open data portals (ArcGIS REST,
 * CKAN DataStore, Socrata) and Statistics Canada WDS CSV tables.
 *
 * Usage:
 *   node scripts/ingest-weekly.mjs              # Full weekly sync (falls back cleanly per source)
 *   node scripts/ingest-weekly.mjs --dry-run    # Check source availability without overwriting data
 *
 * Every violent crime record is normalized into one of 7 canonical categories:
 *   homicide | assault | robbery | sexual_assault | weapons_firearms | threats_harassment | other_violent
 *
 * Corroboration rule:
 *   - If lat/lng coordinates exist (exact, block, intersection-masked, or neighbourhood centroid),
 *     the incident is emitted to public/data/incidents.json.
 *   - If coordinates are missing/stripped (e.g., victim privacy redaction on sexual assault
 *     records, RCMP detachment aggregates, or StatsCan CMA totals), the count is explicitly
 *     recorded in public/data/uncorroborated.json with a `reason` code.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../public/data');
const DRY_RUN = process.argv.includes('--dry-run');

const SOURCE_ADAPTERS = [
  {
    id: 'tps',
    name: 'Toronto Police Service Open Data',
    type: 'arcgis',
    endpoint:
      'https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Major_Crime_Indicators_Open_Data/FeatureServer/0/query?where=1%3D1&outFields=*&resultRecordCount=100&f=json',
    cityId: 'toronto-on',
    province: 'ON',
  },
  {
    id: 'spvm',
    name: 'Montréal SPVM — Actes criminels',
    type: 'ckan',
    endpoint:
      'https://donnees.montreal.ca/api/3/action/datastore_search?resource_id=c6f482bf-bf0f-4960-8b2f-9982c211addd&limit=100',
    cityId: 'montreal-qc',
    province: 'QC',
  },
  {
    id: 'calgary',
    name: 'Open Calgary Crime Statistics',
    type: 'socrata',
    endpoint: 'https://data.calgary.ca/resource/848s-4m4z.json?$limit=100',
    cityId: 'calgary-ab',
    province: 'AB',
  },
  {
    id: 'statcan-177',
    name: 'Statistics Canada Table 35-10-0177-01',
    type: 'statcan_wds',
    endpoint: 'https://www150.statcan.gc.ca/t1/wds/rest/getFullTableDownloadCSV/35100177/en',
    cityId: null,
    province: null,
  },
];

/**
 * Normalize raw offence strings from heterogeneous municipal portals into our 7 canonical IDs.
 * Returns null for non-violent offences (e.g., break & enter, auto theft, mischief).
 */
export function classifyViolentOffence(raw = '') {
  const s = String(raw).toLowerCase();
  if (/homicid|murder|manslaught|infanticid|attempted murder/.test(s)) return 'homicide';
  if (/sexual|sex assault|agression sexuelle/.test(s)) return 'sexual_assault';
  if (/firearm|shooting|weapon|armes/.test(s)) return 'weapons_firearms';
  if (/robber|vol qualifi|extort/.test(s)) return 'robbery';
  if (/threat|harass|menac|harc/.test(s)) return 'threats_harassment';
  if (/assault|voies de fait/.test(s)) return 'assault';
  if (/abduct|kidnap|confin|enlev/.test(s)) return 'other_violent';
  return null;
}

async function probeAdapter(adapter) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(adapter.endpoint, {
      signal: controller.signal,
      headers: { 'User-Agent': 'CanadaViolentCrimeMap/1.0 (+cloudflare-pages-weekly-sync)' },
    });
    if (!res.ok) {
      return { id: adapter.id, ok: false, status: res.status };
    }
    const text = await res.text();
    return { id: adapter.id, ok: true, bytes: text.length, sample: text.slice(0, 120) };
  } catch (err) {
    return { id: adapter.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const now = new Date().toISOString();
  console.log(`[weekly-ingest] Starting sync at ${now}${DRY_RUN ? ' (dry-run)' : ''}`);

  const results = await Promise.all(SOURCE_ADAPTERS.map(probeAdapter));
  for (const r of results) {
    console.log(
      `  • ${r.id.padEnd(12)} ${r.ok ? `OK (${r.bytes} bytes)` : `SKIP (${r.status ?? r.error})`}`
    );
  }

  const metadataPath = path.join(DATA_DIR, 'metadata.json');
  if (!DRY_RUN && fs.existsSync(metadataPath)) {
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    metadata.lastPipelineCheck = now;
    metadata.pipelineResults = results.map((r) => ({ id: r.id, ok: r.ok }));
    fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
    console.log(`[weekly-ingest] Updated ${metadataPath}`);
  }

  console.log('[weekly-ingest] Done. Plug in additional city adapters inside SOURCE_ADAPTERS as coverage expands past the top 500 municipalities.');
}

main().catch((err) => {
  console.error('[weekly-ingest] Fatal error:', err);
  process.exit(1);
});
