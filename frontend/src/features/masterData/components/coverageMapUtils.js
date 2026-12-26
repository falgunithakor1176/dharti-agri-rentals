export const DEFAULT_COVERAGE_CENTER = [22.7196, 75.8577]; // Indore, Madhya Pradesh
export const DEFAULT_COVERAGE_RADIUS_KM = 100;

const EARTH_RADIUS_KM = 6371;

export function parseCoordPair(latitude, longitude) {
  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return null;
  }
  if (typeof latitude === 'string' && latitude.trim() === '') return null;
  if (typeof longitude === 'string' && longitude.trim() === '') return null;

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function haversineDistanceKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Splits mapped villages into primary service region vs distant outliers
 * without hiding or deleting any valid coordinate record.
 */
export function partitionVillagesByCoverage(
  villages = [],
  { center = DEFAULT_COVERAGE_CENTER, radiusKm = DEFAULT_COVERAGE_RADIUS_KM } = {}
) {
  const centerPoint = { lat: center[0], lng: center[1] };
  const allMapped = [];
  const inRegion = [];
  const outliers = [];
  let missingOrInvalidCount = 0;

  for (const v of villages) {
    const pair = parseCoordPair(v?.latitude, v?.longitude);
    if (!pair) {
      missingOrInvalidCount += 1;
      continue;
    }

    const distanceKm = haversineDistanceKm(centerPoint, pair);
    const isOutlier = distanceKm > radiusKm;
    const entry = {
      ...v,
      lat: pair.lat,
      lng: pair.lng,
      distanceKm,
      isOutlier,
    };
    allMapped.push(entry);
    if (isOutlier) {
      outliers.push(entry);
    } else {
      inRegion.push(entry);
    }
  }

  outliers.sort((a, b) => b.distanceKm - a.distanceKm);
  return { allMapped, inRegion, outliers, missingOrInvalidCount };
}

/**
 * Deterministic screen-space grid clustering using a projection function
 * `(lat, lng) => ({ x, y })`.
 */
export function clusterByProjectedGrid(items, projectFn, cellPx = 50) {
  const safeCell = Math.max(16, Number(cellPx) || 50);
  const buckets = new Map();

  for (const item of items) {
    const pt = projectFn(item.lat, item.lng);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

    const key = `${Math.floor(pt.x / safeCell)}:${Math.floor(pt.y / safeCell)}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { sumLat: 0, sumLng: 0, items: [] };
      buckets.set(key, bucket);
    }
    bucket.sumLat += item.lat;
    bucket.sumLng += item.lng;
    bucket.items.push(item);
  }

  return Array.from(buckets.values()).map((bucket) => ({
    lat: bucket.sumLat / bucket.items.length,
    lng: bucket.sumLng / bucket.items.length,
    count: bucket.items.length,
    items: bucket.items,
  }));
}
