import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Database,
  ExternalLink,
  Filter,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { CanadaMap, type CityStat } from './components/CanadaMap';
import { NonCorroboratedDrawer } from './components/NonCorroboratedDrawer';
import { SourcesDrawer } from './components/SourcesDrawer';
import {
  CRIME_CATEGORIES,
  CRIME_CATEGORY_MAP,
  PROVINCE_NAMES,
  type CityRecord,
  type CrimeCategoryId,
  type DatasetMetadata,
  type IncidentPoint,
  type ProvinceCode,
  type TimeRangeId,
  type UncorroboratedEntry,
} from './types';

const ALL_CRIME_IDS: CrimeCategoryId[] = CRIME_CATEGORIES.map((c) => c.id);
const REFERENCE_DATE_MS = new Date('2026-12-29T00:00:00Z').getTime();

type CityTier = 'all' | '100' | '25';
type CorroborationFilter = 'all' | 'corroborated' | 'uncorroborated';

function isWithinRange(isoDate: string, range: TimeRangeId): boolean {
  if (range === 'ytd') return true;
  const days = range === '7d' ? 7 : 30;
  const ms = new Date(`${isoDate}T00:00:00Z`).getTime();
  return REFERENCE_DATE_MS - ms <= days * 86400000;
}

export function App() {
  const [cities, setCities] = useState<CityRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentPoint[]>([]);
  const [uncorroborated, setUncorroborated] = useState<UncorroboratedEntry[]>([]);
  const [metadata, setMetadata] = useState<DatasetMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [selectedTypes, setSelectedTypes] = useState<Set<CrimeCategoryId>>(
    () => new Set(ALL_CRIME_IDS)
  );
  const [province, setProvince] = useState<'ALL' | ProvinceCode>('ALL');
  const [cityTier, setCityTier] = useState<CityTier>('all');
  const [timeRange, setTimeRange] = useState<TimeRangeId>('30d');
  const [corroborationFilter, setCorroborationFilter] = useState<CorroborationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  // Selection & UI state
  const [selectedCityId, setSelectedCityId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    nonce: number;
  } | null>(null);
  const [ncDrawerOpen, setNcDrawerOpen] = useState(false);
  const [sourcesDrawerOpen, setSourcesDrawerOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showPerCapitaOverlay, setShowPerCapitaOverlay] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/data/cities.json').then((r) => r.json()),
      fetch('/data/incidents.json').then((r) => r.json()),
      fetch('/data/uncorroborated.json').then((r) => r.json()),
      fetch('/data/metadata.json').then((r) => r.json()),
    ])
      .then(([citiesData, incData, ncData, metaData]) => {
        if (!active) return;
        setCities(citiesData as CityRecord[]);
        setIncidents(incData as IncidentPoint[]);
        setUncorroborated(ncData as UncorroboratedEntry[]);
        setMetadata(metaData as DatasetMetadata);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load crime dataset.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cityById = useMemo(() => {
    const m = new Map<string, CityRecord>();
    for (const c of cities) m.set(c.id, c);
    return m;
  }, [cities]);

  // 1. Filter cities by province & size tier
  const filteredCities = useMemo(() => {
    return cities.filter((c) => {
      if (province !== 'ALL' && c.province !== province) return false;
      if (cityTier === '25' && c.rank > 25) return false;
      if (cityTier === '100' && c.rank > 100) return false;
      return true;
    });
  }, [cities, province, cityTier]);

  const filteredCityIds = useMemo(() => new Set(filteredCities.map((c) => c.id)), [filteredCities]);

  // 2. Filter geocoded incidents
  const filteredIncidents = useMemo(() => {
    if (corroborationFilter === 'uncorroborated') return [];
    return incidents.filter((inc) => {
      if (!filteredCityIds.has(inc.cityId)) return false;
      if (!selectedTypes.has(inc.crimeType)) return false;
      if (!isWithinRange(inc.reportedDate, timeRange)) return false;
      return true;
    });
  }, [incidents, filteredCityIds, selectedTypes, timeRange, corroborationFilter]);

  // 3. Filter non-address-corroborated counts
  const filteredUncorroborated = useMemo(() => {
    if (corroborationFilter === 'corroborated') return [];
    return uncorroborated.filter((entry) => {
      if (!filteredCityIds.has(entry.cityId)) return false;
      if (!selectedTypes.has(entry.crimeType)) return false;
      if (entry.period !== timeRange) return false;
      return true;
    });
  }, [uncorroborated, filteredCityIds, selectedTypes, timeRange, corroborationFilter]);

  // 4. Aggregate totals & per-city stats (including rate per 100k residents)
  const { totalCorroborated, totalUncorroborated, cityStats, countsByType } = useMemo(() => {
    const stats = new Map<string, CityStat>();
    const byType = new Map<CrimeCategoryId, number>();
    let corr = 0;
    let uncorr = 0;

    for (const inc of filteredIncidents) {
      corr += 1;
      byType.set(inc.crimeType, (byType.get(inc.crimeType) || 0) + 1);
      const s = stats.get(inc.cityId);
      if (s) {
        s.corroborated += 1;
        s.total += 1;
      } else {
        stats.set(inc.cityId, { corroborated: 1, uncorroborated: 0, total: 1, ratePer100k: 0 });
      }
    }

    for (const e of filteredUncorroborated) {
      uncorr += e.count;
      byType.set(e.crimeType, (byType.get(e.crimeType) || 0) + e.count);
      const s = stats.get(e.cityId);
      if (s) {
        s.uncorroborated += e.count;
        s.total += e.count;
      } else {
        stats.set(e.cityId, { corroborated: 0, uncorroborated: e.count, total: e.count, ratePer100k: 0 });
      }
    }

    for (const [cityId, s] of stats.entries()) {
      const city = cityById.get(cityId);
      s.ratePer100k = city && city.population > 0 ? (s.total / city.population) * 100000 : 0;
    }

    return {
      totalCorroborated: corr,
      totalUncorroborated: uncorr,
      cityStats: stats,
      countsByType: byType,
    };
  }, [filteredIncidents, filteredUncorroborated, cityById]);

  const grandTotal = totalCorroborated + totalUncorroborated;
  const uncorroboratedPct = grandTotal > 0 ? ((totalUncorroborated / grandTotal) * 100).toFixed(1) : '0.0';

  // Search autocomplete matches across all 500 cities
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return cities
      .filter((c) => `${c.name} ${c.province} ${PROVINCE_NAMES[c.province]}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [cities, searchQuery]);

  const handleJumpToCity = useCallback(
    (cityId: string) => {
      const city = cityById.get(cityId);
      if (!city) return;
      setSelectedCityId(cityId);
      setFocusTarget({
        lat: city.lat,
        lng: city.lng,
        zoom: city.hasLivePointFeed ? 11 : 8,
        nonce: Date.now(),
      });
      setSidebarOpen(false);
    },
    [cityById]
  );

  const handleResetView = () => {
    setSelectedCityId(null);
    setFocusTarget({ lat: 54.5, lng: -96.5, zoom: 4, nonce: Date.now() });
  };

  const toggleCrimeType = (id: CrimeCategoryId) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedCity = selectedCityId ? cityById.get(selectedCityId) || null : null;
  const selectedCityBreakdown = useMemo(() => {
    if (!selectedCity) return { corroborated: 0, uncorroborated: 0, rows: [] as { id: CrimeCategoryId; corr: number; uncorr: number }[] };
    const corrMap = new Map<CrimeCategoryId, number>();
    const uncorrMap = new Map<CrimeCategoryId, number>();
    let cSum = 0;
    let uSum = 0;

    for (const inc of filteredIncidents) {
      if (inc.cityId !== selectedCity.id) continue;
      cSum += 1;
      corrMap.set(inc.crimeType, (corrMap.get(inc.crimeType) || 0) + 1);
    }
    for (const e of filteredUncorroborated) {
      if (e.cityId !== selectedCity.id) continue;
      uSum += e.count;
      uncorrMap.set(e.crimeType, (uncorrMap.get(e.crimeType) || 0) + e.count);
    }

    const rows = CRIME_CATEGORIES.map((cat) => ({
      id: cat.id,
      corr: corrMap.get(cat.id) || 0,
      uncorr: uncorrMap.get(cat.id) || 0,
    })).filter((r) => r.corr + r.uncorr > 0);

    return { corroborated: cSum, uncorroborated: uSum, rows };
  }, [selectedCity, filteredIncidents, filteredUncorroborated]);

  if (loading) {
    return (
      <div className="loading-screen">
        <MapIcon size={28} color="#1e293b" />
        <div style={{ fontSize: 14, fontWeight: 500 }}>Loading 500 Canadian municipalities &amp; crime feeds…</div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="loading-screen">
        <AlertTriangle size={28} color="#b91c1c" />
        <div style={{ fontSize: 14, fontWeight: 600 }}>Unable to load dataset</div>
        <div style={{ fontSize: 12.5 }}>{loadError}</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand-group">
          <button
            className="btn btn-sm mobile-filter-toggle"
            onClick={() => setSidebarOpen((o) => !o)}
            aria-label="Toggle filters"
          >
            <Filter size={14} /> Filters
          </button>
          <div className="brand-mark" aria-hidden="true">
            <MapPin size={17} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="brand-title">Canada Violent Crime Map</h1>
            <p className="brand-subtitle">
              Top 500 municipalities · Smallest reporting areas · Weekly sync{' '}
              {metadata ? `(updated ${metadata.generatedAt.slice(0, 10)})` : ''}
            </p>
          </div>
        </div>

        <div className="header-actions">
          <button className="btn" onClick={handleResetView} title="Reset map to Canada view">
            <RotateCcw size={13} /> Reset Map
          </button>
          <button className="btn btn-primary" onClick={() => setSourcesDrawerOpen(true)}>
            <Database size={13} /> Weekly Sync &amp; Sources
          </button>
        </div>
      </header>

      <div className="workspace">
        {/* Sidebar Filters */}
        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Crime and geography filters">
          {/* City Search */}
          <div className="sidebar-section">
            <div className="section-header">
              <h2 className="section-title">Find Municipality (Top 500)</h2>
            </div>
            <div className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                id="city-search-input"
                type="text"
                className="text-input with-icon"
                placeholder="Search Toronto, Regina, Kelowna…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              />
              {searchFocused && searchResults.length > 0 && (
                <div className="search-dropdown">
                  {searchResults.map((c) => (
                    <button
                      key={c.id}
                      className="search-option"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearchQuery(c.name);
                        setSearchFocused(false);
                        handleJumpToCity(c.id);
                      }}
                    >
                      <span>
                        <span className="search-option-name">{c.name}</span>{' '}
                        <span className="search-option-meta">{c.province}</span>
                      </span>
                      <span className="search-option-meta">
                        #{c.rank} · {c.hasLivePointFeed ? 'Points' : 'Agg.'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reporting Window */}
          <div className="sidebar-section">
            <div className="section-header">
              <h2 className="section-title">Reporting Window</h2>
            </div>
            <div className="segmented" role="group" aria-label="Reporting period">
              {([
                ['7d', 'Last 7 days'],
                ['30d', 'Last 30 days'],
                ['ytd', 'Year to date'],
              ] as [TimeRangeId, string][]).map(([id, label]) => (
                <button
                  key={id}
                  className={`seg-btn ${timeRange === id ? 'active' : ''}`}
                  onClick={() => setTimeRange(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Geography Controls */}
          <div className="sidebar-section">
            <div className="section-header">
              <h2 className="section-title">Geography &amp; Precision</h2>
            </div>
            <div className="grid-2" style={{ marginBottom: 10 }}>
              <div>
                <label className="field-label" htmlFor="province-select">
                  Province / Terr.
                </label>
                <select
                  id="province-select"
                  className="select-input"
                  value={province}
                  onChange={(e) => setProvince(e.target.value as 'ALL' | ProvinceCode)}
                >
                  <option value="ALL">All Canada</option>
                  {(Object.keys(PROVINCE_NAMES) as ProvinceCode[]).map((code) => (
                    <option key={code} value={code}>
                      {PROVINCE_NAMES[code]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="tier-select">
                  City Tier
                </label>
                <select
                  id="tier-select"
                  className="select-input"
                  value={cityTier}
                  onChange={(e) => setCityTier(e.target.value as CityTier)}
                >
                  <option value="all">Top 500 Cities</option>
                  <option value="100">Top 100 Cities</option>
                  <option value="25">Top 25 Cities</option>
                </select>
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="precision-select">
                Address Corroboration View
              </label>
              <select
                id="precision-select"
                className="select-input"
                value={corroborationFilter}
                onChange={(e) => setCorroborationFilter(e.target.value as CorroborationFilter)}
              >
                <option value="all">All Reported Violent Crimes</option>
                <option value="corroborated">Address / Point-Corroborated Only</option>
                <option value="uncorroborated">Non-Address-Corroborated Only</option>
              </select>
            </div>
            <label
              htmlFor="per-capita-overlay-checkbox"
              className={`overlay-toggle-card ${showPerCapitaOverlay ? 'active' : ''}`}
            >
              <input
                id="per-capita-overlay-checkbox"
                type="checkbox"
                checked={showPerCapitaOverlay}
                onChange={(e) => setShowPerCapitaOverlay(e.target.checked)}
              />
              <span>
                <strong style={{ display: 'block', lineHeight: 1.25 }}>Per-Capita Rate Overlay</strong>
                <span style={{ fontSize: 11, color: '#64748b' }}>
                  Color subdivisions by violent crime rate per 100k residents
                </span>
              </span>
            </label>
          </div>

          {/* Violent Crime Types */}
          <div className="sidebar-section" style={{ flex: 1 }}>
            <div className="section-header">
              <h2 className="section-title">Violent Crime Types</h2>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="link-btn" onClick={() => setSelectedTypes(new Set(ALL_CRIME_IDS))}>
                  All
                </button>
                <button className="link-btn" onClick={() => setSelectedTypes(new Set())}>
                  Clear
                </button>
              </div>
            </div>

            <div className="crime-list">
              {CRIME_CATEGORIES.map((cat) => {
                const checked = selectedTypes.has(cat.id);
                const count = countsByType.get(cat.id) || 0;
                return (
                  <label
                    key={cat.id}
                    className={`crime-row ${checked ? 'selected' : ''}`}
                    htmlFor={`crime-${cat.id}`}
                  >
                    <input
                      id={`crime-${cat.id}`}
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCrimeType(cat.id)}
                    />
                    <span className="crime-swatch" style={{ background: cat.color }} />
                    <span className="crime-label-wrap">
                      <span className="crime-label">{cat.label}</span>
                      {cat.oftenRedacted && (
                        <span className="crime-sub">Often redacted from point maps</span>
                      )}
                    </span>
                    <span className="crime-count tabular">{count.toLocaleString()}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Map Stage */}
        <main className="map-stage">
          {/* Dynamic KPI & Explicit Non-Corroborated Tally Strip */}
          <section className="summary-strip" aria-label="Filtered violent crime corroboration summary">
            <div className="kpi-block">
              <span className="kpi-label">Filtered Violent Crimes</span>
              <span className="kpi-value tabular">{grandTotal.toLocaleString()}</span>
              <span className="kpi-sub">
                Across {filteredCities.length.toLocaleString()} tracked municipalities
              </span>
            </div>

            <div className="kpi-block">
              <span className="kpi-label">
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#b91c1c', display: 'inline-block' }} />
                Point / Address Corroborated
              </span>
              <span className="kpi-value red tabular">{totalCorroborated.toLocaleString()}</span>
              <span className="kpi-sub">Intersection, block, or centroid</span>
            </div>

            <div className="kpi-block">
              <span className="kpi-label">
                <AlertTriangle size={11} color="#b45309" />
                Non-Address-Corroborated
              </span>
              <span className="kpi-value amber tabular">{totalUncorroborated.toLocaleString()}</span>
              <span className="kpi-sub">{uncorroboratedPct}% lack a point coordinate</span>
            </div>

            <div className="uncorroborated-callout">
              <div style={{ fontSize: 11.5, color: '#92400e', lineHeight: 1.3 }}>
                <strong className="tabular">{totalUncorroborated.toLocaleString()}</strong> unmapped
                <br />
                under current filters
              </div>
              <button className="btn btn-amber btn-sm" onClick={() => setNcDrawerOpen(true)}>
                Inspect Breakdown
              </button>
            </div>
          </section>

          <div className="map-area-wrap">
            <CanadaMap
              cities={filteredCities}
              incidents={filteredIncidents}
              cityStats={cityStats}
              selectedCityId={selectedCityId}
              onSelectCity={(id) => setSelectedCityId(id)}
              focusTarget={focusTarget}
              showPointsAtLowZoom={corroborationFilter === 'corroborated'}
              showPerCapitaOverlay={showPerCapitaOverlay}
              onTogglePerCapitaOverlay={() => setShowPerCapitaOverlay((v) => !v)}
              timeRangeLabel={timeRange === '7d' ? '7d' : timeRange === '30d' ? '30d' : 'YTD'}
            />

            {/* Selected City Inspector */}
            {selectedCity && (
              <aside className="city-inspector" aria-label={`Details for ${selectedCity.name}`}>
                <div className="inspector-header">
                  <div>
                    <h3 className="inspector-city">
                      {selectedCity.name}, {selectedCity.province}
                    </h3>
                    <div className="inspector-meta">
                      Rank #{selectedCity.rank} · Pop. {selectedCity.population.toLocaleString()}
                    </div>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setSelectedCityId(null)}
                    aria-label="Close city panel"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="inspector-body">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <span className={`badge ${selectedCity.hasLivePointFeed ? 'badge-green' : 'badge-amber'}`}>
                      {selectedCity.hasLivePointFeed ? 'Address / Point Feed' : 'Aggregate Only'}
                    </span>
                    <span className="badge badge-slate">{selectedCity.smallestAreaLabel}</span>
                  </div>

                  <div className="inspector-stats">
                    <div className="mini-stat">
                      <div className="mini-stat-label">Point-Corroborated</div>
                      <div className="mini-stat-val tabular" style={{ color: '#b91c1c' }}>
                        {selectedCityBreakdown.corroborated.toLocaleString()}
                      </div>
                    </div>
                    <div className="mini-stat amber">
                      <div className="mini-stat-label">Non-Corroborated</div>
                      <div className="mini-stat-val tabular" style={{ color: '#b45309' }}>
                        {selectedCityBreakdown.uncorroborated.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div
                    className="mini-stat"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                  >
                    <div>
                      <div className="mini-stat-label">Rate per Capita ({timeRange === '7d' ? '7d' : timeRange === '30d' ? '30d' : 'YTD'})</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                        Filtered total ÷ {selectedCity.population.toLocaleString()} residents
                      </div>
                    </div>
                    <div className="mini-stat-val tabular" style={{ color: '#0f172a', marginTop: 0 }}>
                      {(cityStats.get(selectedCity.id)?.ratePer100k ?? 0).toFixed(1)}
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#64748b', marginLeft: 3 }}>/100k</span>
                    </div>
                  </div>

                  <div>
                    <div className="section-title" style={{ marginBottom: 6 }}>
                      Filtered Breakdown by Crime Type
                    </div>
                    <div className="breakdown-list">
                      {selectedCityBreakdown.rows.map((r) => {
                        const meta = CRIME_CATEGORY_MAP[r.id];
                        return (
                          <div key={r.id} className="breakdown-row">
                            <span className="breakdown-left">
                              <span className="crime-swatch" style={{ background: meta.color }} />
                              <span>{meta.shortLabel}</span>
                            </span>
                            <span className="tabular" style={{ fontSize: 11.5 }}>
                              <strong style={{ color: '#b91c1c' }}>{r.corr}</strong> pts ·{' '}
                              <strong style={{ color: '#b45309' }}>{r.uncorr}</strong> unmapped
                            </span>
                          </div>
                        );
                      })}
                      {selectedCityBreakdown.rows.length === 0 && (
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          No crimes match the current filters in {selectedCity.name}.
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: 11.5,
                      color: '#475569',
                      paddingTop: 10,
                      borderTop: '1px solid #e2e8f0',
                      lineHeight: 1.45,
                    }}
                  >
                    <div>
                      <strong>Police Service:</strong> {selectedCity.policeService}
                    </div>
                    <div style={{ marginTop: 4 }}>
                      <strong>Source:</strong>{' '}
                      <a
                        href={selectedCity.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        {selectedCity.sourcePortal} <ExternalLink size={10} />
                      </a>
                    </div>
                  </div>
                </div>
              </aside>
            )}
          </div>
        </main>
      </div>

      <NonCorroboratedDrawer
        open={ncDrawerOpen}
        onClose={() => setNcDrawerOpen(false)}
        entries={filteredUncorroborated}
        cityById={cityById}
        totalUncorroborated={totalUncorroborated}
        totalCorroborated={totalCorroborated}
        onJumpToCity={handleJumpToCity}
      />

      <SourcesDrawer
        open={sourcesDrawerOpen}
        onClose={() => setSourcesDrawerOpen(false)}
        metadata={metadata}
      />
    </div>
  );
}

export default App;
