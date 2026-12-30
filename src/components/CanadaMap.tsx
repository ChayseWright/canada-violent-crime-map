import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CityRecord, IncidentPoint } from '../types';
import { CRIME_CATEGORY_MAP } from '../types';

export interface CityStat {
  corroborated: number;
  uncorroborated: number;
  total: number;
}

interface CanadaMapProps {
  cities: CityRecord[];
  incidents: IncidentPoint[];
  cityStats: Map<string, CityStat>;
  selectedCityId: string | null;
  onSelectCity: (cityId: string) => void;
  focusTarget: { lat: number; lng: number; zoom: number; nonce: number } | null;
  showPointsAtLowZoom: boolean;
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
}: CanadaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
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

    cityLayerRef.current = L.layerGroup().addTo(map);
    pointLayerRef.current = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setZoom(map.getZoom());
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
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

  // Render city markers & incident points adaptively based on zoom
  useEffect(() => {
    const cityLayer = cityLayerRef.current;
    const pointLayer = pointLayerRef.current;
    if (!cityLayer || !pointLayer) return;

    cityLayer.clearLayers();
    pointLayer.clearLayers();

    const showIndividualPoints = zoom >= POINT_ZOOM_THRESHOLD || showPointsAtLowZoom;

    // 1. Always show city summary circles at national/regional zoom; fade them subtly when zoomed into street points
    for (const city of cities) {
      const stat = cityStats.get(city.id) || { corroborated: 0, uncorroborated: 0, total: 0 };
      if (stat.total === 0 && city.id !== selectedCityId) continue;

      const isSelected = city.id === selectedCityId;
      const hasPoints = stat.corroborated > 0;
      const radiusBase = Math.max(5, Math.min(24, Math.sqrt(stat.total) * 1.15));
      const radius = isSelected ? radiusBase + 3 : radiusBase;

      const fillOpacity = showIndividualPoints ? (hasPoints ? 0.08 : 0.16) : hasPoints ? 0.56 : 0.22;
      const weight = isSelected ? 2.8 : hasPoints ? 1.5 : 1.5;

      const marker = L.circleMarker([city.lat, city.lng], {
        radius: showIndividualPoints && hasPoints ? 14 : radius,
        color: hasPoints ? (isSelected ? '#0f172a' : '#7f1d1d') : isSelected ? '#0f172a' : '#b45309',
        fillColor: hasPoints ? '#dc2626' : '#f59e0b',
        fillOpacity,
        weight,
        dashArray: hasPoints ? undefined : '4 3',
      });

      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.35">
          <strong>${escapeHtml(city.name)}, ${city.province}</strong><br/>
          <span style="color:#b91c1c">${stat.corroborated.toLocaleString()}</span> point-corroborated &middot;
          <span style="color:#b45309">${stat.uncorroborated.toLocaleString()}</span> non-corroborated<br/>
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
            ? 'Geomasked Intersection'
            : inc.precision === 'block'
              ? '100-Block Estimate'
              : 'Neighbourhood Centroid';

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
  }, [cities, incidents, cityStats, selectedCityId, zoom, showPointsAtLowZoom, onSelectCity]);

  const showingPoints = zoom >= POINT_ZOOM_THRESHOLD || showPointsAtLowZoom;

  return (
    <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
      <div ref={containerRef} className="map-container" aria-label="Interactive map of violent crimes in Canada" />

      <div className="map-zoom-badge">
        <span className="tabular">Zoom {zoom}</span>
        <span style={{ color: '#cbd5e1' }}>|</span>
        <span>
          {showingPoints
            ? `Showing ${incidents.length.toLocaleString()} corroborated points`
            : 'City totals view — zoom in to inspect street/intersection points'}
        </span>
      </div>

      <div className="map-floating-legend">
        <div className="legend-title">Map Legend</div>
        <div className="legend-row">
          <span className="legend-dot corroborated" />
          <span>Point / intersection-corroborated crime</span>
        </div>
        <div className="legend-row">
          <span className="legend-dot aggregate" />
          <span>Aggregate-only city (non-corroborated)</span>
        </div>
      </div>
    </div>
  );
}
