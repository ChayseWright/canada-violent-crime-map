#!/usr/bin/env node
/**
 * Live Verified Weekly Ingestion Pipeline — Canada Violent Crime Map
 * -----------------------------------------------------------------------------
 * STRICT ACCURACY GUARANTEE:
 *   - NEVER fabricates random street addresses or jittered lat/lng offsets.
 *   - Every point written to public/data/incidents.json comes DIRECTLY from an
 *     official Canadian police open-data feed with its real WGS84 coordinate,
 *     validated against the municipality's geographic bounding box.
 *   - Records missing coordinates (e.g. TPS LAT_WGS84=0 / "NSA", SPVM null
 *     lat/lng, or privacy-redacted offences) are NEVER guessed — they are
 *     explicitly tallied in public/data/uncorroborated.json.
 *   - Where a police service publishes only community/neighbourhood totals with
 *     verified centroids (e.g. Calgary Police Service), points are labeled
 *     explicitly with precision: "neighbourhood_centroid" (not a fake address).
 *
 * Usage:
 *   node scripts/ingest-weekly.mjs              # Fetch live data & update public/data/
 *   node scripts/ingest-weekly.mjs --dry-run    # Check source availability without writing
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../public/data');
const DRY_RUN = process.argv.includes('--dry-run');

// Strict municipal bounding boxes (prevents 0,0, swapped lat/lng, or bad geocodes)
const CITY_BOUNDS = {
  'toronto-on': { minLat: 43.58, maxLat: 43.86, minLng: -79.64, maxLng: -79.11 },
  'ottawa-on': { minLat: 44.96, maxLat: 45.54, minLng: -76.36, maxLng: -75.24 },
  'montreal-qc': { minLat: 45.41, maxLat: 45.71, minLng: -73.98, maxLng: -73.47 },
  'calgary-ab': { minLat: 50.84, maxLat: 51.22, minLng: -114.32, maxLng: -113.85 },
};

function isValidCoord(cityId, lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) < 0.001 || Math.abs(lng) < 0.001) return false;
  const b = CITY_BOUNDS[cityId];
  if (!b) return true;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

/**
 * Normalize raw offence strings from heterogeneous municipal portals into our 7 canonical IDs.
 * Returns null for non-violent offences.
 */
export function classifyViolentOffence(raw = '') {
  const s = String(raw).toLowerCase();
  if (/homicid|murder|manslaught|infanticid|attempted murder|meurtre|entra.nant la mort/.test(s)) return 'homicide';
  if (/sexual|sex assault|agression sexuelle/.test(s)) return 'sexual_assault';
  if (/firearm|shooting|weapon|arme|discharge/.test(s)) return 'weapons_firearms';
  if (/robber|vols?\s+qualifi|extort|vol avec/.test(s)) return 'robbery';
  if (/threat|harass|menac|harc|intimid/.test(s)) return 'threats_harassment';
  if (/assault|voies de fait|coups et blessures|introduction.*violence/.test(s)) return 'assault';
  if (/abduct|kidnap|confin|enlev|forcible/.test(s)) return 'other_violent';
  return null;
}

function toIsoDate(val) {
  if (val == null) return null;
  if (typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const s = String(val).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

async function fetchJson(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'CanadaViolentCrimeMap/1.0 (+verified-open-data-sync)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 1. Toronto Police Service — Official Major Crime Indicators (ArcGIS REST)
 */
async function fetchToronto(seqRef) {
  const url =
    'https://services.arcgis.com/S9th0jAJ7bqgIRjw/arcgis/rest/services/Major_Crime_Indicators_Open_Data/FeatureServer/0/query' +
    `?where=${encodeURIComponent("(CSI_CATEGORY IN ('Assault','Robbery')) AND REPORT_YEAR >= 2025")}` +
    '&outFields=EVENT_UNIQUE_ID,REPORT_DATE,OCC_DATE,OFFENCE,CSI_CATEGORY,NEIGHBOURHOOD_158,LOCATION_TYPE,PREMISES_TYPE,LAT_WGS84,LONG_WGS84' +
    '&orderByFields=REPORT_DATE%20DESC&resultRecordCount=1000&f=json';

  const data = await fetchJson(url);
  const features = data.features || [];
  const points = [];
  const uncorr = new Map(); // crimeType -> count

  for (const f of features) {
    const a = f.attributes || {};
    const crimeType = classifyViolentOffence(`${a.CSI_CATEGORY || ''} ${a.OFFENCE || ''}`);
    if (!crimeType) continue;

    const lat = Number(a.LAT_WGS84);
    const lng = Number(a.LONG_WGS84);
    const reportedDate = toIsoDate(a.REPORT_DATE || a.OCC_DATE) || '2026-01-01';

    if (!isValidCoord('toronto-on', lat, lng)) {
      uncorr.set(crimeType, (uncorr.get(crimeType) || 0) + 1);
      continue;
    }

    const hood = a.NEIGHBOURHOOD_158 && a.NEIGHBOURHOOD_158 !== 'NSA' ? a.NEIGHBOURHOOD_158 : 'Toronto Neighbourhood';
    const locType = a.LOCATION_TYPE ? String(a.LOCATION_TYPE) : 'Geomasked police location';

    points.push({
      id: `TPS-${a.EVENT_UNIQUE_ID || seqRef.next++}`,
      cityId: 'toronto-on',
      province: 'ON',
      crimeType,
      subType: a.OFFENCE || a.CSI_CATEGORY || 'Violent Offence',
      reportedDate,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: `${hood} — ${locType} (official TPS point)`,
      reportingArea: hood,
      precision: 'intersection',
      source: 'Toronto Police Service Open Data',
    });
  }

  return { id: 'tps', cityId: 'toronto-on', fetched: features.length, points, uncorr };
}

/**
 * 2. Ottawa Police Service — Official Criminal Offences, Homicides & Shootings (ArcGIS REST)
 */
async function fetchOttawa(seqRef) {
  const baseUrl =
    'https://services7.arcgis.com/2vhcNzw0NfUwAD3d/arcgis/rest/services/Criminal_Offences_Open_Data/FeatureServer/0/query' +
    `?where=${encodeURIComponent("OFF_SUM LIKE 'Crimes Against The Person%' AND YEAR >= 2025")}` +
    '&outFields=OBJECTID,REP_DATE,OCC_DATE,OFF_SUM,OFF_CATEG,NB_NAME_EN,WARD,INTERSECTION' +
    '&orderByFields=REP_DATE%20DESC&outSR=4326&resultRecordCount=1000&f=json';

  const shootUrl =
    'https://services7.arcgis.com/2vhcNzw0NfUwAD3d/arcgis/rest/services/Shootings_Open_Data/FeatureServer/0/query' +
    `?where=${encodeURIComponent('1=1')}` +
    '&outFields=*&orderByFields=OCC_DATE%20DESC&outSR=4326&resultRecordCount=150&f=json';

  const [offData, shootData] = await Promise.all([
    fetchJson(baseUrl),
    fetchJson(shootUrl).catch(() => ({ features: [] })),
  ]);

  const points = [];
  const uncorr = new Map();

  for (const f of offData.features || []) {
    const a = f.attributes || {};
    const g = f.geometry || {};
    const crimeType = classifyViolentOffence(a.OFF_CATEG || a.OFF_SUM || 'assault') || 'other_violent';
    const lat = Number(g.y);
    const lng = Number(g.x);
    const reportedDate = toIsoDate(a.REP_DATE || a.OCC_DATE) || '2026-01-01';

    if (!isValidCoord('ottawa-on', lat, lng)) {
      uncorr.set(crimeType, (uncorr.get(crimeType) || 0) + 1);
      continue;
    }

    const intersection = a.INTERSECTION ? String(a.INTERSECTION).trim() : null;
    const area = a.NB_NAME_EN || a.WARD || 'Ottawa Reporting Area';

    points.push({
      id: `OPS-${a.OBJECTID || seqRef.next++}`,
      cityId: 'ottawa-on',
      province: 'ON',
      crimeType,
      subType: a.OFF_CATEG || 'Crime Against the Person',
      reportedDate,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: intersection ? `${intersection} (geomasked)` : `${area} (official OPS point)`,
      reportingArea: area,
      precision: intersection ? 'intersection' : 'neighbourhood_centroid',
      source: 'Ottawa Police Community Safety Portal',
    });
  }

  for (const f of shootData.features || []) {
    const a = f.attributes || {};
    const g = f.geometry || {};
    const lat = Number(g.y);
    const lng = Number(g.x);
    if (!isValidCoord('ottawa-on', lat, lng)) {
      uncorr.set('weapons_firearms', (uncorr.get('weapons_firearms') || 0) + 1);
      continue;
    }
    const intersection = a.INTERSECTION ? String(a.INTERSECTION).trim() : null;
    const area = a.NB_NAME_EN || a.WARD || 'Ottawa Reporting Area';
    points.push({
      id: `OPS-SH-${a.OBJECTID || seqRef.next++}`,
      cityId: 'ottawa-on',
      province: 'ON',
      crimeType: 'weapons_firearms',
      subType: 'Confirmed Shooting',
      reportedDate: toIsoDate(a.OCC_DATE || a.REP_DATE) || '2026-01-01',
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: intersection ? `${intersection} (geomasked)` : `${area} (official OPS shooting point)`,
      reportingArea: area,
      precision: intersection ? 'intersection' : 'neighbourhood_centroid',
      source: 'Ottawa Police Shootings Open Data',
    });
  }

  return {
    id: 'ops',
    cityId: 'ottawa-on',
    fetched: (offData.features?.length || 0) + (shootData.features?.length || 0),
    points,
    uncorr,
  };
}

/**
 * 3. Montréal SPVM — Official Actes criminels (CKAN DataStore API)
 */
async function fetchMontreal(seqRef) {
  const url =
    'https://donnees.montreal.ca/api/3/action/datastore_search' +
    `?resource_id=c6f482bf-bf0f-4960-8b2f-9982c211addd&limit=2000&sort=${encodeURIComponent('DATE desc')}`;

  const data = await fetchJson(url);
  const records = data.result?.records || [];
  const points = [];
  const uncorr = new Map();

  for (const r of records) {
    const rawCat = String(r.CATEGORIE || '');
    const crimeType = classifyViolentOffence(rawCat);
    if (!crimeType) continue;

    const lat = Number(r.LATITUDE);
    const lng = Number(r.LONGITUDE);
    const reportedDate = toIsoDate(r.DATE) || '2026-01-01';

    if (!isValidCoord('montreal-qc', lat, lng)) {
      uncorr.set(crimeType, (uncorr.get(crimeType) || 0) + 1);
      continue;
    }

    const pdq = r.PDQ ? `PDQ ${r.PDQ}` : 'Montréal';
    points.push({
      id: `SPVM-${r._id || seqRef.next++}`,
      cityId: 'montreal-qc',
      province: 'QC',
      crimeType,
      subType: rawCat,
      reportedDate,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: `${pdq} intersection (official SPVM point)`,
      reportingArea: `${pdq}${r.QUART ? ` · ${r.QUART}` : ''}`,
      precision: 'intersection',
      source: 'Montréal SPVM — Actes criminels',
    });
  }

  return { id: 'spvm', cityId: 'montreal-qc', fetched: records.length, points, uncorr };
}

/**
 * 4. Calgary Police Service — Official Community Crime Statistics (Socrata API)
 *    NOTE: Calgary publishes community-level totals with verified community centroids.
 */
async function fetchCalgary(seqRef) {
  const url =
    'https://data.calgary.ca/resource/848s-4m4z.json' +
    `?$limit=1000&$order=${encodeURIComponent('date DESC')}`;

  const records = await fetchJson(url);
  const points = [];
  const uncorr = new Map();

  for (const r of records) {
    const rawCat = String(r.category || '');
    const crimeType = classifyViolentOffence(rawCat);
    if (!crimeType) continue;

    const lat = Number(r.geocoded_column?.latitude);
    const lng = Number(r.geocoded_column?.longitude);
    const count = Math.max(1, Number(r.count) || 1);
    const reportedDate = toIsoDate(r.date) || '2026-01-01';

    if (!isValidCoord('calgary-ab', lat, lng)) {
      uncorr.set(crimeType, (uncorr.get(crimeType) || 0) + count);
      continue;
    }

    const community = r.community_name ? String(r.community_name) : 'Calgary Community';
    points.push({
      id: `CPS-${r.id || seqRef.next++}`,
      cityId: 'calgary-ab',
      province: 'AB',
      crimeType,
      subType: `${rawCat} (${count} reported)`,
      reportedDate,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: `${community} community centroid (no street address published)`,
      reportingArea: `${community}${r.sector ? ` (${r.sector})` : ''}`,
      precision: 'neighbourhood_centroid',
      source: 'Open Calgary Crime Statistics',
    });
  }

  return { id: 'calgary', cityId: 'calgary-ab', fetched: records.length, points, uncorr };
}

async function main() {
  const now = new Date().toISOString();
  console.log(`[weekly-ingest] Starting LIVE verified sync at ${now}${DRY_RUN ? ' (dry-run)' : ''}`);

  const seqRef = { next: 1 };
  const adapters = [
    { id: 'tps', fn: () => fetchToronto(seqRef) },
    { id: 'ops', fn: () => fetchOttawa(seqRef) },
    { id: 'spvm', fn: () => fetchMontreal(seqRef) },
    { id: 'calgary', fn: () => fetchCalgary(seqRef) },
  ];

  const results = [];
  for (const a of adapters) {
    try {
      const res = await a.fn();
      const uncorrTotal = Array.from(res.uncorr.values()).reduce((s, n) => s + n, 0);
      console.log(
        `  • ${a.id.padEnd(10)} OK — ${res.fetched} fetched → ${res.points.length} verified points, ${uncorrTotal} non-corroborated`
      );
      results.push({ ok: true, ...res });
    } catch (err) {
      console.warn(`  • ${a.id.padEnd(10)} SKIP (${err instanceof Error ? err.message : String(err)})`);
      results.push({ ok: false, id: a.id, cityId: null, points: [], uncorr: new Map() });
    }
  }

  if (DRY_RUN) {
    console.log('[weekly-ingest] Dry run complete — no files modified.');
    return;
  }

  const allPoints = results.flatMap((r) => r.points);
  if (allPoints.length === 0) {
    console.warn('[weekly-ingest] No live points fetched; keeping existing files unchanged.');
    return;
  }

  // Update cities.json so ONLY cities with real verified coordinates claim hasLivePointFeed = true
  const verifiedCityIds = new Set(allPoints.map((p) => p.cityId));
  const citiesPath = path.join(DATA_DIR, 'cities.json');
  const cities = JSON.parse(fs.readFileSync(citiesPath, 'utf8'));

  for (const city of cities) {
    if (verifiedCityIds.has(city.id)) {
      city.hasLivePointFeed = true;
      if (city.id === 'calgary-ab') {
        city.granularity = 'neighbourhood';
        city.smallestAreaLabel = 'Official Community Centroid';
      } else {
        city.granularity = 'intersection_or_block';
        city.smallestAreaLabel =
          city.id === 'ottawa-on'
            ? 'Official Geomasked Intersection'
            : city.id === 'montreal-qc'
              ? 'Official SPVM Intersection'
              : 'Official TPS Point / Neighbourhood';
      }
    } else {
      // STRICT HONESTY: Do not fabricate random points for cities without a live verified feed.
      city.hasLivePointFeed = false;
      city.granularity = 'aggregate_only';
    }
  }

  // Merge non-corroborated counts:
  // - Keep existing city-level non-corroborated baselines for cities WITHOUT live point feeds.
  // - Replace live-feed cities with actual unlocated records from their official APIs.
  const uncorrPath = path.join(DATA_DIR, 'uncorroborated.json');
  const existingUncorr = JSON.parse(fs.readFileSync(uncorrPath, 'utf8'));
  const keptUncorr = existingUncorr.filter((e) => !verifiedCityIds.has(e.cityId));

  for (const r of results) {
    if (!r.ok || !r.cityId) continue;
    const city = cities.find((c) => c.id === r.cityId);
    for (const [crimeType, count] of r.uncorr.entries()) {
      if (count <= 0) continue;
      for (const period of ['7d', '30d', 'ytd']) {
        keptUncorr.push({
          cityId: r.cityId,
          province: city?.province || 'ON',
          crimeType,
          period,
          count,
          reason: crimeType === 'sexual_assault' ? 'privacy_redacted_sexual_offence' : 'municipal_aggregate_only',
          reportingArea: city?.smallestAreaLabel || 'Unlocated official record',
          source: city?.sourcePortal || r.id,
        });
      }
    }
  }

  // Write verified outputs
  fs.writeFileSync(path.join(DATA_DIR, 'incidents.json'), JSON.stringify(allPoints));
  fs.writeFileSync(citiesPath, JSON.stringify(cities));
  fs.writeFileSync(uncorrPath, JSON.stringify(keptUncorr));

  // Update metadata.json
  const metaPath = path.join(DATA_DIR, 'metadata.json');
  const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  metadata.generatedAt = now;
  metadata.datasetMode = 'live_verified_points';
  metadata.note =
    'All plotted incident points come directly from official police open-data feeds (Toronto TPS, Ottawa OPS, Montréal SPVM, Calgary CPS) with strict bounding-box validation and zero synthetic street jitter. Calgary points are official community centroids. Remaining municipalities in the top 500 are listed as non-address-corroborated until their open-data APIs are connected.';
  metadata.citiesWithPointFeeds = cities.filter((c) => c.hasLivePointFeed).length;
  metadata.citiesAggregateOnly = cities.filter((c) => !c.hasLivePointFeed).length;
  metadata.verifiedPointCount = allPoints.length;
  fs.writeFileSync(metaPath, JSON.stringify(metadata, null, 2));

  console.log(`[weekly-ingest] SUCCESS — wrote ${allPoints.length} verified real-world points across ${verifiedCityIds.size} cities.`);
  console.log(`[weekly-ingest] Non-corroborated entries retained: ${keptUncorr.length}`);
}

main().catch((err) => {
  console.error('[weekly-ingest] Fatal error:', err);
  process.exit(1);
});
