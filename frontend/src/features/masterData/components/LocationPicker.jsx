import { useState } from 'react';
import { Crosshair, Loader2, MapPin, Trash2 } from 'lucide-react';

export default function LocationPicker({
  latitude,
  longitude,
  locationAccuracyM = '',
  locationSource = '',
  onChange,
  showSource = true,
  errors = {},
}) {
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');

  const hasCoords = latitude !== '' || longitude !== '';

  function handleUseCurrentLocation() {
    setGeoMessage('');
    if (!navigator.geolocation) {
      setGeoMessage('Browser geolocation is not supported on this device. Enter coordinates manually or leave blank.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
          locationAccuracyM:
            typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy.toFixed(2) : '',
          locationSource: 'DEVICE_GPS',
        });
        setGeoMessage(
          `Captured current device position (±${Math.round(pos.coords.accuracy || 0)}m). Verify it matches the actual field.`
        );
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoMessage('Location permission denied. You can enter coordinates manually or leave blank.');
        } else {
          setGeoMessage('Could not determine device location. Enter coordinates manually or leave blank.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  function handleClear() {
    setGeoMessage('');
    onChange({
      latitude: '',
      longitude: '',
      locationAccuracyM: '',
      locationSource: '',
    });
  }

  return (
    <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-muted/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand-900/75">
          <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          <span>Optional GPS Location</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={locating}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Use current location
          </button>
          {hasCoords && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-brand-900/60">
        GPS is optional. Only capture device GPS when standing at the field or village center; leave
        blank if unknown.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-brand-900/80">Latitude</label>
          <input
            type="text"
            inputMode="decimal"
            value={latitude}
            onChange={(e) => {
              const nextLat = e.target.value;
              onChange({
                latitude: nextLat,
                longitude,
                locationAccuracyM,
                locationSource:
                  nextLat.trim() !== '' && !locationSource ? 'MANUAL_ENTRY' : locationSource,
              });
            }}
            placeholder="e.g. 22.976200"
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
          {errors.latitude?.message && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.latitude.message}</p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-brand-900/80">Longitude</label>
          <input
            type="text"
            inputMode="decimal"
            value={longitude}
            onChange={(e) => {
              const nextLng = e.target.value;
              onChange({
                latitude,
                longitude: nextLng,
                locationAccuracyM,
                locationSource:
                  nextLng.trim() !== '' && !locationSource ? 'MANUAL_ENTRY' : locationSource,
              });
            }}
            placeholder="e.g. 75.833600"
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
          {errors.longitude?.message && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.longitude.message}</p>
          )}
        </div>
      </div>

      {showSource && hasCoords && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-brand-900/80">
              Location source
            </label>
            <select
              value={locationSource}
              onChange={(e) =>
                onChange({ latitude, longitude, locationAccuracyM, locationSource: e.target.value })
              }
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="">Select source...</option>
              <option value="DEVICE_GPS">Device GPS</option>
              <option value="MAP_PIN">Map Pin</option>
              <option value="MANUAL_ENTRY">Manual Entry</option>
            </select>
            {errors.locationSource?.message && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {errors.locationSource.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-brand-900/80">
              Accuracy (meters, optional)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={locationAccuracyM}
              onChange={(e) =>
                onChange({ latitude, longitude, locationAccuracyM: e.target.value, locationSource })
              }
              placeholder="e.g. 12.5"
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none"
            />
          </div>
        </div>
      )}

      {geoMessage && <p className="text-xs font-medium text-brand-800">{geoMessage}</p>}
    </div>
  );
}
