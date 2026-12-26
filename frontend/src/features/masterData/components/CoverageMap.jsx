import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Crosshair, Layers, Maximize2, MapPin } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  DEFAULT_COVERAGE_CENTER,
  DEFAULT_COVERAGE_RADIUS_KM,
  clusterByProjectedGrid,
  parseCoordPair,
  partitionVillagesByCoverage,
} from './coverageMapUtils';

const VILLAGE_CLUSTER_MAX_ZOOM = 11;
const VILLAGE_CLUSTER_CELL_PX = 52;
const FIELD_CLUSTER_MAX_ZOOM = 12;
const FIELD_CLUSTER_CELL_PX = 46;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeVillageIcon(farmerCount, label, isOutlier = false) {
  const bg = isOutlier ? '#be123c' : '#245943';
  const ring = isOutlier ? 'rgba(190,18,60,0.22)' : 'rgba(36,89,67,0.20)';
  return L.divIcon({
    className: 'dharti-map-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bg};color:#ffffff;font-weight:700;font-size:11px;border:2px solid #ffffff;box-shadow:0 0 0 3px ${ring},0 3px 8px rgba(23,43,33,0.26);" title="${escapeHtml(label)}">${Number(farmerCount) || 0}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function makeVillageClusterIcon(villageCount, label, hasOutlier = false) {
  const size = villageCount >= 10 ? 40 : 36;
  const half = size / 2;
  const bg = hasOutlier ? '#9f1239' : '#172b21';
  const halo = hasOutlier ? 'rgba(159,18,57,0.22)' : 'rgba(36,89,67,0.28)';
  return L.divIcon({
    className: 'dharti-village-cluster',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#ffffff;font-weight:800;font-size:12px;border:2.5px solid #ffffff;box-shadow:0 0 0 5px ${halo},0 4px 10px rgba(23,43,33,0.32);" title="${escapeHtml(label)}">${villageCount}</div>`,
    iconSize: [size, size],
    iconAnchor: [half, half],
  });
}

function makeFieldClusterIcon(count) {
  return L.divIcon({
    className: 'dharti-field-cluster',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#d97706;color:#ffffff;font-weight:700;font-size:11px;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${count}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function formatCoords(lat, lng) {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/**
 * Lightweight lazy-loaded Leaflet coverage map for Owner & Manager.
 * Uses pure Leaflet (zero extra dependencies), screen-space grid clustering for
 * both village markers and dense field pins, primary-region default framing with
 * explicit "Fit all" and outlier quick-jump controls, clear bilingual legend,
 * OSM attribution, and graceful fallback when map tiles fail.
 */
export default function CoverageMap({
  villages = [],
  fieldPins = [],
  stats = null,
  showFieldPinsToggle = true,
  heightClass = 'h-[360px]',
  regionCenter = DEFAULT_COVERAGE_CENTER,
  regionRadiusKm = DEFAULT_COVERAGE_RADIUS_KM,
  regionLabel = null,
  onVillageSelect = null,
  onFallbackToTable = null,
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const markerByVillageIdRef = useRef(new Map());
  const pendingPopupIdRef = useRef(null);
  const fittedRef = useRef(false);
  const onVillageSelectRef = useRef(onVillageSelect);

  const [tileErrors, setTileErrors] = useState(0);
  const [showFields, setShowFields] = useState(false);

  useEffect(() => {
    onVillageSelectRef.current = onVillageSelect;
  }, [onVillageSelect]);

  const resolvedRegionLabel = regionLabel || (isHi ? 'इंदौर क्षेत्र' : 'Indore region');

  const { allMapped, inRegion, outliers } = useMemo(
    () =>
      partitionVillagesByCoverage(villages, {
        center: regionCenter,
        radiusKm: regionRadiusKm,
      }),
    [villages, regionCenter, regionRadiusKm]
  );

  const validFieldPins = useMemo(() => {
    const out = [];
    for (const pin of fieldPins) {
      const pair = parseCoordPair(pin?.latitude, pin?.longitude);
      if (pair) out.push({ ...pin, lat: pair.lat, lng: pair.lng });
    }
    return out;
  }, [fieldPins]);

  const fitPrimaryCoverage = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const primary = inRegion.length > 0 ? inRegion : allMapped;
    if (primary.length === 1) {
      map.setView([primary[0].lat, primary[0].lng], 11);
    } else if (primary.length > 1) {
      map.fitBounds(
        primary.map((v) => [v.lat, v.lng]),
        { padding: [36, 36], maxZoom: 11 }
      );
    } else {
      map.setView(regionCenter, 10);
    }
  }, [inRegion, allMapped, regionCenter]);

  const fitAllMapped = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (allMapped.length === 1) {
      map.setView([allMapped[0].lat, allMapped[0].lng], 11);
    } else if (allMapped.length > 1) {
      map.fitBounds(
        allMapped.map((v) => [v.lat, v.lng]),
        { padding: [36, 36], maxZoom: 11 }
      );
    } else {
      map.setView(regionCenter, 10);
    }
  }, [allMapped, regionCenter]);

  const focusVillage = useCallback((village) => {
    const map = mapRef.current;
    if (!map || !village) return;
    pendingPopupIdRef.current = String(village.id);
    const targetZoom = Math.max(VILLAGE_CLUSTER_MAX_ZOOM + 1, 12);
    map.setView([village.lat, village.lng], targetZoom);
    // If zoom didn't change (already >= targetZoom), zoomend won't fire, so open directly
    const existing = markerByVillageIdRef.current.get(String(village.id));
    if (existing) {
      pendingPopupIdRef.current = null;
      existing.openPopup();
    }
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: regionCenter,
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
      fittedRef.current = false;
    };
  }, [regionCenter]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    // Fit once when data first arrives, focusing on the primary coverage region
    if (!fittedRef.current && allMapped.length > 0) {
      fitPrimaryCoverage();
      fittedRef.current = true;
    }

    const renderMarkers = () => {
      group.clearLayers();
      const markerMap = new Map();
      const zoom = map.getZoom();

      const buildVillagePopupHtml = (v) => {
        const distRounded = Math.round(v.distanceKm);
        const outsideTag = v.isOutlier
          ? `<div style="display:inline-block;margin:2px 0 6px;padding:2px 6px;border-radius:9999px;background:#ffe4e6;color:#9f1239;font-size:10px;font-weight:700;">${
              isHi
                ? `${escapeHtml(resolvedRegionLabel)} से बाहर (${distRounded} कि.मी.)`
                : `Outside ${escapeHtml(resolvedRegionLabel)} (${distRounded} km)`
            }</div>`
          : '';
        const bighaText = v.acrePerBigha
          ? `${escapeHtml(v.acrePerBigha)} ${isHi ? 'एकड़' : 'ac'}`
          : isHi
            ? 'सेट नहीं'
            : 'Not set';
        return `
          <div style="font-family:Inter,system-ui,sans-serif;min-width:175px;color:#172b21;">
            <div style="font-weight:700;font-size:13px;">${escapeHtml(v.name)}</div>
            <div style="font-size:11px;color:#4a5d52;margin-bottom:${v.isOutlier ? '2px' : '6px'};">${escapeHtml(v.blockName || v.district || '')}</div>
            ${outsideTag}
            <div style="font-size:12px;line-height:1.55;">
              <div>${isHi ? 'किसान' : 'Farmers'}: <strong>${Number(v.farmerCount) || 0}</strong></div>
              <div>${isHi ? 'सक्रिय खेत' : 'Active fields'}: <strong>${Number(v.activeFieldCount) || 0}</strong></div>
              <div>${isHi ? 'GPS चिह्नित खेत' : 'GPS-mapped fields'}: <strong>${Number(v.mappedFieldCount) || 0}</strong></div>
              <div>${isHi ? 'बीघा गुणक' : 'Bigha factor'}: <strong>${bighaText}</strong></div>
              <div style="margin-top:4px;font-size:10.5px;color:#5a6b61;">GPS: ${escapeHtml(formatCoords(v.lat, v.lng))}</div>
            </div>
          </div>
        `;
      };

      const addSingleVillage = (v) => {
        const tooltipLabel = isHi
          ? `${v.name}: ${Number(v.farmerCount) || 0} किसान`
          : `${v.name}: ${Number(v.farmerCount) || 0} farmers`;
        const marker = L.marker([v.lat, v.lng], {
          icon: makeVillageIcon(v.farmerCount, tooltipLabel, v.isOutlier),
        });
        marker.bindTooltip(tooltipLabel, { direction: 'top', offset: [0, -14] });
        marker.bindPopup(buildVillagePopupHtml(v));
        if (onVillageSelectRef.current) {
          marker.on('click', () => onVillageSelectRef.current?.(v));
        }
        marker.addTo(group);
        markerMap.set(String(v.id), marker);
      };

      if (zoom <= VILLAGE_CLUSTER_MAX_ZOOM && allMapped.length > 1) {
        const clusters = clusterByProjectedGrid(
          allMapped,
          (lat, lng) => map.project([lat, lng], zoom),
          VILLAGE_CLUSTER_CELL_PX
        );

        for (const cluster of clusters) {
          if (cluster.count === 1) {
            addSingleVillage(cluster.items[0]);
            continue;
          }

          const totalFarmers = cluster.items.reduce(
            (sum, v) => sum + (Number(v.farmerCount) || 0),
            0
          );
          const totalFields = cluster.items.reduce(
            (sum, v) => sum + (Number(v.activeFieldCount) || 0),
            0
          );
          const hasOutlier = cluster.items.some((v) => v.isOutlier);
          const sortedNames = cluster.items
            .slice()
            .sort((a, b) => (Number(b.farmerCount) || 0) - (Number(a.farmerCount) || 0));
          const previewList = sortedNames
            .slice(0, 6)
            .map(
              (v) =>
                `<li>${escapeHtml(v.name)} <span style="color:#4a5d52;">(${Number(v.farmerCount) || 0})</span></li>`
            )
            .join('');
          const remaining = sortedNames.length - 6;
          const moreLine =
            remaining > 0
              ? `<div style="font-size:11px;color:#4a5d52;margin-top:2px;">${
                  isHi ? `+ ${remaining} और गांव` : `+ ${remaining} more village(s)`
                }</div>`
              : '';

          const label = isHi
            ? `${cluster.count} गांव · ${totalFarmers} किसान (ज़ूम करने के लिए क्लिक करें)`
            : `${cluster.count} villages · ${totalFarmers} farmers (click to zoom in)`;

          const clusterMarker = L.marker([cluster.lat, cluster.lng], {
            icon: makeVillageClusterIcon(cluster.count, label, hasOutlier),
          });
          clusterMarker.bindTooltip(label, { direction: 'top', offset: [0, -18] });
          clusterMarker.bindPopup(`
            <div style="font-family:Inter,system-ui,sans-serif;min-width:180px;color:#172b21;">
              <div style="font-weight:700;font-size:13px;">${
                isHi ? `${cluster.count} गांव (समूह)` : `${cluster.count} villages`
              }</div>
              <div style="font-size:12px;margin:2px 0 6px;color:#34473c;">
                <strong>${totalFarmers}</strong> ${isHi ? 'किसान' : 'farmers'} · <strong>${totalFields}</strong> ${isHi ? 'खेत' : 'fields'}
              </div>
              <ul style="margin:0;padding-left:16px;font-size:11.5px;line-height:1.45;">${previewList}</ul>
              ${moreLine}
              <div style="margin-top:6px;font-size:10.5px;color:#245943;font-weight:600;">${
                isHi ? 'अलग करने के लिए ज़ूम इन करें' : 'Click marker to zoom in & separate'
              }</div>
            </div>
          `);
          clusterMarker.on('click', () => {
            const clusterBounds = L.latLngBounds(cluster.items.map((v) => [v.lat, v.lng]));
            if (clusterBounds.isValid()) {
              const nextZoom = Math.min(14, Math.max(zoom + 2, VILLAGE_CLUSTER_MAX_ZOOM + 1));
              map.fitBounds(clusterBounds, { padding: [48, 48], maxZoom: nextZoom });
            } else {
              map.setView([cluster.lat, cluster.lng], Math.min(14, zoom + 2));
            }
          });
          clusterMarker.addTo(group);
        }
      } else {
        for (const v of allMapped) {
          addSingleVillage(v);
        }
      }

      if (showFields && validFieldPins.length > 0) {
        if (zoom > FIELD_CLUSTER_MAX_ZOOM) {
          for (const pin of validFieldPins) {
            L.circleMarker([pin.lat, pin.lng], {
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
                   <div>${escapeHtml(pin.areaValue)} ${escapeHtml(pin.areaUnit)} (${escapeHtml(pin.areaAcres)} ${isHi ? 'एकड़' : 'ac'})</div>
                 </div>`
              )
              .addTo(group);
          }
        } else {
          const pinClusters = clusterByProjectedGrid(
            validFieldPins,
            (lat, lng) => map.project([lat, lng], zoom),
            FIELD_CLUSTER_CELL_PX
          );
          for (const entry of pinClusters) {
            const pinLabel = isHi
              ? `${entry.count} चिह्नित खेत (ज़ूम इन करें)`
              : `${entry.count} mapped fields (zoom in to inspect)`;
            L.marker([entry.lat, entry.lng], { icon: makeFieldClusterIcon(entry.count) })
              .bindTooltip(pinLabel, { direction: 'top', offset: [0, -14] })
              .bindPopup(`<div style="font-size:12px;"><strong>${entry.count}</strong> ${isHi ? 'चिह्नित खेत (देखने के लिए ज़ूम इन करें)' : 'mapped fields (zoom in to inspect)'}</div>`)
              .on('click', () => map.setView([entry.lat, entry.lng], Math.min(15, zoom + 2)))
              .addTo(group);
          }
        }
      }

      markerByVillageIdRef.current = markerMap;
      if (pendingPopupIdRef.current && markerMap.has(pendingPopupIdRef.current)) {
        const target = markerMap.get(pendingPopupIdRef.current);
        pendingPopupIdRef.current = null;
        target.openPopup();
      }
    };

    renderMarkers();
    map.on('zoomend', renderMarkers);
    return () => {
      map.off('zoomend', renderMarkers);
    };
  }, [allMapped, validFieldPins, showFields, isHi, resolvedRegionLabel, fitPrimaryCoverage]);

  return (
    <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 text-xs text-brand-900/75">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-brand-900">
            {isHi ? 'गांव कवरेज मानचित्र' : 'Village Coverage Map'}
          </span>
          {stats && (
            <span>
              <strong className="text-brand-900">{stats.mappedVillages}</strong>{' '}
              {isHi ? 'चिह्नित' : 'mapped'} ·{' '}
              <strong className="text-brand-900">{stats.unmappedVillages}</strong>{' '}
              {isHi ? 'बिना GPS गांव' : 'unmapped villages'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {allMapped.length > 0 && (
            <>
              <button
                type="button"
                onClick={fitPrimaryCoverage}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 transition hover:bg-surface-muted"
                title={isHi ? `${resolvedRegionLabel} पर ज़ूम करें` : `Focus on ${resolvedRegionLabel}`}
              >
                <Crosshair className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                {resolvedRegionLabel}
              </button>
              {outliers.length > 0 && (
                <button
                  type="button"
                  onClick={fitAllMapped}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 transition hover:bg-surface-muted"
                  title={isHi ? 'सभी चिह्नित गांव दिखाएं' : 'Fit all mapped villages'}
                >
                  <Maximize2 className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                  {isHi ? `सभी (${allMapped.length})` : `Fit all (${allMapped.length})`}
                </button>
              )}
            </>
          )}
          {showFieldPinsToggle && validFieldPins.length > 0 && (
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
              {showFields
                ? isHi
                  ? 'खेत पिन छिपाएं'
                  : 'Hide field pins'
                : isHi
                  ? `खेत पिन (${validFieldPins.length})`
                  : `Show field pins (${validFieldPins.length})`}
            </button>
          )}
        </div>
      </div>

      {outliers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-rose-200 bg-rose-50/80 px-4 py-2 text-xs text-rose-900">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-rose-700" aria-hidden="true" />
          <span>
            {isHi
              ? `${outliers.length} गांव ${resolvedRegionLabel} (${regionRadiusKm} कि.मी.) से बाहर:`
              : `${outliers.length} village${outliers.length > 1 ? 's' : ''} outside ${resolvedRegionLabel} (>${regionRadiusKm} km):`}
          </span>
          {outliers.slice(0, 3).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => focusVillage(v)}
              className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 transition hover:bg-rose-100"
            >
              {v.name} ({Math.round(v.distanceKm)} {isHi ? 'कि.मी.' : 'km'})
            </button>
          ))}
          {outliers.length > 3 && (
            <button
              type="button"
              onClick={fitAllMapped}
              className="font-semibold text-rose-800 underline"
            >
              {isHi ? `+ ${outliers.length - 3} और` : `+ ${outliers.length - 3} more`}
            </button>
          )}
        </div>
      )}

      {tileErrors >= 3 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            {isHi
              ? 'मैप टाइल्स लोड नहीं हो सकीं (धीमा/ऑफ़लाइन नेटवर्क)। मार्करों पर गांवों के आँकड़े उपलब्ध हैं।'
              : 'Map tiles could not load (slow/offline network). Village counts are still shown on markers.'}
          </span>
          {onFallbackToTable && (
            <button
              type="button"
              onClick={onFallbackToTable}
              className="font-semibold text-brand-700 underline"
            >
              {isHi ? 'तालिका दृश्य पर जाएं' : 'Switch to Table View'}
            </button>
          )}
        </div>
      )}

      <div ref={containerRef} className={`relative z-0 w-full ${heightClass}`} />

      {/* Explicit marker legend so counts are unambiguous */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-subtle bg-surface-muted/40 px-4 py-2 text-[11px] text-brand-900/80">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#172b21] text-[9px] font-bold text-white ring-2 ring-[#245943]/25"
            aria-hidden="true"
          >
            4
          </span>
          {isHi ? 'समूह संख्या = गांव (ज़ूम करें)' : 'Cluster = villages (click to zoom)'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#245943] text-[9px] font-bold text-white"
            aria-hidden="true"
          >
            9
          </span>
          {isHi ? 'गांव मार्कर संख्या = किसान' : 'Village pin = farmers'}
        </span>
        {outliers.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded-full border border-white bg-[#be123c] ring-2 ring-rose-600/20"
              aria-hidden="true"
            />
            {isHi ? `क्षेत्र से बाहर (>${regionRadiusKm} कि.मी.)` : `Outside region (>${regionRadiusKm} km)`}
          </span>
        )}
        {showFields && validFieldPins.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded-full border border-white bg-amber-600"
              aria-hidden="true"
            />
            {isHi ? 'खेत पिन / समूह = चिह्नित खेत' : 'Field pin / cluster = mapped fields'}
          </span>
        )}
      </div>
    </div>
  );
}
