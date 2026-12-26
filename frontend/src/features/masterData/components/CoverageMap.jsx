import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Layers } from 'lucide-react';

const INDORE_CENTER = [22.7196, 75.8577];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeCountIcon(count, label) {
  return L.divIcon({
    className: 'dharti-map-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#245943;color:#ffffff;font-weight:700;font-size:11px;border:1.5px solid #ffffff;box-shadow:0 3px 8px rgba(23,43,33,0.28);" title="${escapeHtml(label)}">${Number(count) || 0}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function makeClusterIcon(count) {
  return L.divIcon({
    className: 'dharti-field-cluster',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#d97706;color:#ffffff;font-weight:700;font-size:11px;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${count}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

/**
 * Lightweight lazy-loaded Leaflet coverage map for Owner & Manager.
 * Uses pure Leaflet (zero React 19 peer conflicts), grid-clusters dense field pins
 * when zoomed out, includes OSM attribution, and gracefully falls back if tiles fail.
 */
export default function CoverageMap({
  villages = [],
  fieldPins = [],
  stats = null,
  showFieldPinsToggle = true,
  heightClass = 'h-[360px]',
  onVillageSelect = null,
  onFallbackToTable = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const [tileErrors, setTileErrors] = useState(0);
  const [showFields, setShowFields] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: INDORE_CENTER,
      zoom: 10,
      scrollWheelZoom: false,
    });

    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    });

    let errCount = 0;
    tiles.on('tileerror', () => {
      errCount += 1;
      if (errCount >= 3) {
        setTileErrors(errCount);
      }
    });
    tiles.addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    const renderMarkers = () => {
      group.clearLayers();
      const bounds = [];

      for (const v of villages) {
        const lat = Number(v.latitude);
        const lng = Number(v.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        bounds.push([lat, lng]);

        const marker = L.marker([lat, lng], {
          icon: makeCountIcon(v.farmerCount, v.name),
        });

        const popupHtml = `
          <div style="font-family:Inter,system-ui,sans-serif;min-width:160px;color:#172b21;">
            <div style="font-weight:700;font-size:13px;">${escapeHtml(v.name)}</div>
            <div style="font-size:11px;color:#4a5d52;margin-bottom:6px;">${escapeHtml(v.blockName || v.district || '')}</div>
            <div style="font-size:12px;line-height:1.5;">
              <div>Farmers: <strong>${Number(v.farmerCount) || 0}</strong></div>
              <div>Active fields: <strong>${Number(v.activeFieldCount) || 0}</strong></div>
              <div>GPS-mapped fields: <strong>${Number(v.mappedFieldCount) || 0}</strong></div>
              <div>Bigha factor: <strong>${v.acrePerBigha ? `${escapeHtml(v.acrePerBigha)} ac` : 'Not set'}</strong></div>
            </div>
          </div>
        `;
        marker.bindPopup(popupHtml);
        if (onVillageSelect) {
          marker.on('click', () => onVillageSelect(v));
        }
        marker.addTo(group);
      }

      if (showFields && fieldPins.length > 0) {
        const zoom = map.getZoom();
        if (zoom >= 13) {
          for (const pin of fieldPins) {
            const lat = Number(pin.latitude);
            const lng = Number(pin.longitude);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            L.circleMarker([lat, lng], {
              radius: 5,
              color: '#ffffff',
              weight: 1.5,
              fillColor: '#d97706',
              fillOpacity: 0.9,
            })
              .bindPopup(
                `<div style="font-family:Inter,system-ui,sans-serif;font-size:12px;color:#172b21;">
                   <div style="font-weight:700;">${escapeHtml(pin.fieldName)}</div>
                   <div>${escapeHtml(pin.farmerName)} · ${escapeHtml(pin.villageName)}</div>
                   <div>${escapeHtml(pin.areaValue)} ${escapeHtml(pin.areaUnit)} (${escapeHtml(pin.areaAcres)} ac)</div>
                 </div>`
              )
              .addTo(group);
          }
        } else {
          // Simple deterministic grid clustering for zoomed-out view
          const cellSize = zoom <= 9 ? 0.08 : zoom <= 11 ? 0.04 : 0.02;
          const buckets = new Map();
          for (const pin of fieldPins) {
            const lat = Number(pin.latitude);
            const lng = Number(pin.longitude);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            const key = `${Math.floor(lat / cellSize)}:${Math.floor(lng / cellSize)}`;
            const entry = buckets.get(key) || { sumLat: 0, sumLng: 0, count: 0 };
            entry.sumLat += lat;
            entry.sumLng += lng;
            entry.count += 1;
            buckets.set(key, entry);
          }
          for (const entry of buckets.values()) {
            const cLat = entry.sumLat / entry.count;
            const cLng = entry.sumLng / entry.count;
            L.marker([cLat, cLng], { icon: makeClusterIcon(entry.count) })
              .bindPopup(`<div style="font-size:12px;"><strong>${entry.count}</strong> mapped fields (zoom in to inspect)</div>`)
              .on('click', () => map.setView([cLat, cLng], Math.min(15, zoom + 2)))
              .addTo(group);
          }
        }
      }

      if (bounds.length > 0 && !map._dhartiFitted) {
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 10 });
        map._dhartiFitted = true;
      }
    };

    renderMarkers();
    map.on('zoomend', renderMarkers);
    return () => {
      map.off('zoomend', renderMarkers);
    };
  }, [villages, fieldPins, showFields, onVillageSelect]);

  return (
    <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 text-xs text-brand-900/75">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-brand-900">Village Coverage Map</span>
          {stats && (
            <span>
              <strong className="text-brand-900">{stats.mappedVillages}</strong> mapped ·{' '}
              <strong className="text-brand-900">{stats.unmappedVillages}</strong> unmapped villages
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {showFieldPinsToggle && fieldPins.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFields((prev) => !prev)}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
                showFields
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-border-subtle bg-white text-brand-900 hover:bg-surface-muted'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              {showFields ? 'Hide field pins' : `Show field pins (${fieldPins.length})`}
            </button>
          )}
        </div>
      </div>

      {tileErrors >= 3 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
            Map tiles could not load (slow/offline network). Village counts are still shown on
            markers.
          </span>
          {onFallbackToTable && (
            <button
              type="button"
              onClick={onFallbackToTable}
              className="font-semibold text-brand-700 underline"
            >
              Switch to Table View
            </button>
          )}
        </div>
      )}

      <div ref={containerRef} className={`relative z-0 w-full ${heightClass}`} />
    </div>
  );
}
