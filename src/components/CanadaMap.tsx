import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CityRecord, IncidentPoint } from '../types';
import { CRIME_CATEGORY_MAP } from '../types';

export interface CityStat {
  corroborated: number;
  uncorroborated: number;
  total: number;
  ratePer100k: number;
}

interface CanadaMapProps {
  cities: CityRecord[];
  incidents: IncidentPoint[];
  cityStats: Map<string, CityStat>;
  selectedCityId: string | null;
  onSelectCity: (cityId: string) => void;
  focusTarget: { lat: number; lng: number; zoom: number; nonce: number } | null;
  showPointsAtLowZoom: boolean;
  showPerCapitaOverlay: boolean;
  onTogglePerCapitaOverlay: () => void;
  timeRangeLabel: string;
}

function getRateColor(rate: number, maxRate: number): string {
  const ratio = maxRate > 0 ? Math.min(1, rate / maxRate) : 0;
  if (ratio < 0.15) return '#fef08a'; // low — soft yellow
  if (ratio < 0.35) return '#fdba74'; // moderate-low — warm peach
  if (ratio < 0.55) return '#f97316'; // moderate — orange
  if (ratio < 0.78) return '#dc2626'; // elevated — red
  return '#7f1d1d'; // high — deep crimson
}

function getRateBorderColor(rate: number, maxRate: number): string {
  const ratio = maxRate > 0 ? Math.min(1, rate / maxRate) : 0;
  if (ratio < 0.15) return '#a16207';
  if (ratio < 0.35) return '#c2410c';
  if (ratio < 0.55) return '#9a3412';
  if (ratio < 0.78) return '#991b1b';
  return '#450a0a';
}

const CANADA_CENTER: [number, number] = [54.5, -96.5];
const CANADA_ZOOM = 4;
const POINT_ZOOM_THRESHOLD = 9;

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function CanadaMap({
  cities,
  incidents,
  cityStats,
  selectedCityId,
  onSelectCity,
  focusTarget,
  showPointsAtLowZoom,
  showPerCapitaOverlay,
  onTogglePerCapitaOverlay,
  timeRangeLabel,
}: CanadaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const cityLayerRef = useRef<L.LayerGroup | null>(null);
  const pointLayerRef = useRef<L.LayerGroup | null>(null);
  const [zoom, setZoom] = useState(CANADA_ZOOM);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: CANADA_CENTER,
      zoom: CANADA_ZOOM,
      minZoom: 3,
      maxZoom: 17,
      preferCanvas: true,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    overlayLayerRef.current = L.layerGroup().addTo(map);
    cityLayerRef.current = L.layerGroup().addTo(map);
    pointLayerRef.current = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setZoom(map.getZoom());
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayLayerRef.current = null;
      cityLayerRef.current = null;
      pointLayerRef.current = null;
    };
  }, []);

  // Respond to programmatic focus requests (city search / drawer click / reset)
  useEffect(() => {
    if (!mapRef.current || !focusTarget) return;
    mapRef.current.flyTo([focusTarget.lat, focusTarget.lng], focusTarget.zoom, {
      duration: 0.75,
    });
  }, [focusTarget]);

  // Compute 95th-percentile per-capita rate for stable choropleth color scaling
  const rates = Array.from(cityStats.values())
    .map((s) => s.ratePer100k)
    .filter((r) => r > 0)
    .sort((a, b) => a - b);
  const p95Rate = rates.length > 0 ? rates[Math.min(rates.length - 1, Math.floor(rates.length * 0.95))] : 100;
  const maxLegendRate = Math.max(10, Math.round(p95Rate));

  // Render per-capita overlay, city markers & incident points adaptively based on zoom
  useEffect(() => {
    const overlayLayer = overlayLayerRef.current;
    const cityLayer = cityLayerRef.current;
    const pointLayer = pointLayerRef.current;
    if (!overlayLayer || !cityLayer || !pointLayer) return;

    overlayLayer.clearLayers();
    cityLayer.clearLayers();
    pointLayer.clearLayers();

    const showIndividualPoints = zoom >= POINT_ZOOM_THRESHOLD || showPointsAtLowZoom;

    // 0. Optional Per-Capita Crime Rate Overlay (subdivision-level choropleth bubbles)
    if (showPerCapitaOverlay) {
      for (const city of cities) {
        const stat = cityStats.get(city.id);
        if (!stat || stat.total === 0) continue;

        const isSelected = city.id === selectedCityId;
        const fillColor = getRateColor(stat.ratePer100k, maxLegendRate);
        const borderColor = getRateBorderColor(stat.ratePer100k, maxLegendRate);
        // Geographic radius proportional to city tier so larger subdivisions cover wider area
        const metersRadius =
          city.rank <= 5 ? 18000 :
          city.rank <= 20 ? 13000 :
          city.rank <= 80 ? 10500 :
          8500;

        // When zoomed far out, use pixel circleMarker so subdivisions remain crisp & legible across Canada
        if (zoom < 8) {
          const pxRadius = Math.max(6, Math.min(20, 6 + (stat.ratePer100k / maxLegendRate) * 14));
          const overlayMarker = L.circleMarker([city.lat, city.lng], {
            radius: isSelected ? pxRadius + 3 : pxRadius,
            color: isSelected ? '#0f172a' : borderColor,
            fillColor,
            fillOpacity: 0.72,
            weight: isSelected ? 2.5 : 1.2,
          });
          overlayMarker.bindTooltip(
            `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.38">
              <strong>${escapeHtml(city.name)}, ${city.province}</strong><br/>
              <span style="font-weight:700;color:${borderColor}">${stat.ratePer100k.toFixed(1)}</span> per 100k (${escapeHtml(timeRangeLabel)})<br/>
              <span style="color:#475569">${stat.total.toLocaleString()} total · Pop. ${city.population.toLocaleString()}</span><br/>
              <span style="color:#64748b;font-size:10.5px">${escapeHtml(city.smallestAreaLabel)}</span>
            </div>`,
            { direction: 'top', offset: [0, -6] }
          );
          overlayMarker.on('click', () => {
            onSelectCity(city.id);
            if (mapRef.current && mapRef.current.getZoom() < 10 && city.hasLivePointFeed) {
              mapRef.current.flyTo([city.lat, city.lng], 11, { duration: 0.65 });
            }
          });
          overlayMarker.addTo(overlayLayer);
        } else {
          // Geographic radius circle when zoomed into a metro/subdivision
          const geoCircle = L.circle([city.lat, city.lng], {
            radius: metersRadius,
            color: isSelected ? '#0f172a' : borderColor,
            fillColor,
            fillOpacity: 0.24,
            weight: isSelected ? 2.2 : 1.2,
            dashArray: '5 4',
          });
          geoCircle.bindTooltip(
            `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.38">
              <strong>${escapeHtml(city.name)} subdivision</strong><br/>
              <span style="font-weight:700;color:${borderColor}">${stat.ratePer100k.toFixed(1)}</span> per 100k (${escapeHtml(timeRangeLabel)})<br/>
              <span style="color:#475569">Pop. ${city.population.toLocaleString()}</span>
            </div>`,
            { sticky: true }
          );
          geoCircle.addTo(overlayLayer);
        }
      }
    }

    // 1. Show city summary circles (muted when per-capita overlay is active at low zoom)
    if (!showPerCapitaOverlay || zoom >= 8) {
      for (const city of cities) {
        const stat = cityStats.get(city.id) || {
          corroborated: 0,
          uncorroborated: 0,
          total: 0,
          ratePer100k: 0,
        };
        if (stat.total === 0 && city.id !== selectedCityId) continue;

        const isSelected = city.id === selectedCityId;
        const hasPoints = stat.corroborated > 0;
        const radiusBase = Math.max(5, Math.min(24, Math.sqrt(stat.total) * 1.15));
        const radius = isSelected ? radiusBase + 3 : radiusBase;

        const fillOpacity = showIndividualPoints ? (hasPoints ? 0.08 : 0.16) : hasPoints ? 0.56 : 0.22;
        const weight = isSelected ? 2.8 : 1.5;

        const marker = L.circleMarker([city.lat, city.lng], {
          radius: showIndividualPoints && hasPoints ? 14 : radius,
          color: hasPoints ? (isSelected ? '#0f172a' : '#7f1d1d') : isSelected ? '#0f172a' : '#b45309',
          fillColor: hasPoints ? '#dc2626' : '#f59e0b',
          fillOpacity,
          weight,
          dashArray: hasPoints ? undefined : '4 3',
        });

        marker.bindTooltip(
          `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.38">
            <strong>${escapeHtml(city.name)}, ${city.province}</strong><br/>
            <span style="color:#b91c1c">${stat.corroborated.toLocaleString()}</span> point-corroborated &middot;
            <span style="color:#b45309">${stat.uncorroborated.toLocaleString()}</span> non-corroborated<br/>
            <span style="color:#0f172a;font-weight:600">${stat.ratePer100k.toFixed(1)}</span> per 100k residents<br/>
            <span style="color:#64748b;font-size:10.5px">${escapeHtml(city.smallestAreaLabel)}</span>
          </div>`,
          { direction: 'top', offset: [0, -6] }
        );

        marker.on('click', () => {
          onSelectCity(city.id);
          if (mapRef.current && mapRef.current.getZoom() < 10 && city.hasLivePointFeed) {
            mapRef.current.flyTo([city.lat, city.lng], 11, { duration: 0.65 });
          }
        });

        marker.addTo(cityLayer);
      }
    }

    // 2. Render individual address / intersection-corroborated crime points when zoomed in
    if (showIndividualPoints) {
      for (const inc of incidents) {
        const meta = CRIME_CATEGORY_MAP[inc.crimeType];
        const pt = L.circleMarker([inc.lat, inc.lng], {
          radius: zoom >= 12 ? 6.5 : 5,
          color: '#ffffff',
          weight: 1.2,
          fillColor: meta.color,
          fillOpacity: 0.88,
        });

        const precisionText =
          inc.precision === 'intersection'
            ? 'Official Geomasked Intersection'
            : inc.precision === 'block'
              ? 'Official 100-Block Location'
              : 'Verified Community Centroid';

        pt.bindPopup(
          `<div class="popup-card">
            <div class="popup-cat" style="color:${meta.color}">
              <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${meta.color}"></span>
              ${escapeHtml(meta.shortLabel)}
            </div>
            <p class="popup-title">${escapeHtml(inc.subType)}</p>
            <p class="popup-meta">
              <strong>Location:</strong> ${escapeHtml(inc.addressLabel)}<br/>
              <strong>Area:</strong> ${escapeHtml(inc.reportingArea)}<br/>
              <strong>Reported:</strong> ${escapeHtml(inc.reportedDate)}<br/>
              <strong>Precision:</strong> ${precisionText}
            </p>
            <div class="popup-source">Source: ${escapeHtml(inc.source)}</div>
          </div>`
        );

        pt.addTo(pointLayer);
      }
    }
  }, [
    cities,
    incidents,
    cityStats,
    selectedCityId,
    zoom,
    showPointsAtLowZoom,
    showPerCapitaOverlay,
    maxLegendRate,
    timeRangeLabel,
    onSelectCity,
  ]);

  const showingPoints = zoom >= POINT_ZOOM_THRESHOLD || showPointsAtLowZoom;

  return (
    <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
      <div ref={containerRef} className="map-container" aria-label="Interactive map of violent crimes in Canada" />

      <div className="map-zoom-badge">
        <span className="tabular">Zoom {zoom}</span>
        <span style={{ color: '#cbd5e1' }}>|</span>
        <span>
          {showPerCapitaOverlay
            ? `Per-capita overlay (${timeRangeLabel}) · rate per 100k`
            : showingPoints
              ? `Showing ${incidents.length.toLocaleString()} corroborated points`
              : 'City totals view — zoom in to inspect street/intersection points'}
        </span>
        <span style={{ color: '#cbd5e1' }}>|</span>
        <button
          id="map-overlay-toggle"
          type="button"
          className={`overlay-pill-btn ${showPerCapitaOverlay ? 'active' : ''}`}
          onClick={onTogglePerCapitaOverlay}
          aria-pressed={showPerCapitaOverlay}
        >
          {showPerCapitaOverlay ? 'Per-Capita Overlay: ON' : 'Per-Capita Overlay'}
        </button>
      </div>

      <div className="map-floating-legend">
        {showPerCapitaOverlay ? (
          <>
            <div className="legend-title">Rate per 100k Residents ({timeRangeLabel})</div>
            <div className="rate-ramp">
              <span style={{ background: '#fef08a', border: '1px solid #a16207' }} />
              <span style={{ background: '#fdba74', border: '1px solid #c2410c' }} />
              <span style={{ background: '#f97316', border: '1px solid #9a3412' }} />
              <span style={{ background: '#dc2626', border: '1px solid #991b1b' }} />
              <span style={{ background: '#7f1d1d', border: '1px solid #450a0a' }} />
            </div>
            <div className="rate-ramp-labels tabular">
              <span>0</span>
              <span>{Math.round(maxLegendRate * 0.5).toLocaleString()}</span>
              <span>{maxLegendRate.toLocaleString()}+</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: '#64748b' }}>
              Subdivision total ÷ population × 100,000 (active filters).
            </div>
          </>
        ) : (
          <>
            <div className="legend-title">Map Legend</div>
            <div className="legend-row">
              <span className="legend-dot corroborated" />
              <span>Point / intersection-corroborated crime</span>
            </div>
            <div className="legend-row">
              <span className="legend-dot aggregate" />
              <span>Aggregate-only city (non-corroborated)</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
