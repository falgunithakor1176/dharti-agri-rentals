import { useState } from 'react';
import { Crosshair, Loader2, MapPin, Trash2 } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

export default function LocationPicker({
  latitude,
  longitude,
  locationAccuracyM = '',
  locationSource = '',
  onChange,
  showSource = true,
  errors = {},
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');

  const hasCoords = latitude !== '' || longitude !== '';

  function handleUseCurrentLocation() {
    setGeoMessage('');
    if (!navigator.geolocation) {
      setGeoMessage(
        isHi
          ? 'इस डिवाइस पर ब्राउज़र लोकेशन उपलब्ध नहीं है। मैन्युअल निर्देशांक दर्ज करें या खाली छोड़ दें।'
          : 'Browser geolocation is not supported on this device. Enter coordinates manually or leave blank.'
      );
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
          isHi
            ? `वर्तमान स्थान दर्ज हुआ (±${Math.round(pos.coords.accuracy || 0)}मी)। कृपया जांच लें कि यह वास्तविक खेत से मेल खाता है।`
            : `Captured current device position (±${Math.round(pos.coords.accuracy || 0)}m). Verify it matches the actual field.`
        );
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoMessage(
            isHi
              ? 'लोकेशन अनुमति अस्वीकार की गई। मैन्युअल निर्देशांक दर्ज करें या खाली छोड़ दें।'
              : 'Location permission denied. You can enter coordinates manually or leave blank.'
          );
        } else {
          setGeoMessage(
            isHi
              ? 'डिवाइस स्थान प्राप्त नहीं हो सका। मैन्युअल निर्देशांक दर्ज करें या खाली छोड़ दें।'
              : 'Could not determine device location. Enter coordinates manually or leave blank.'
          );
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
          <span>{isHi ? 'वैकल्पिक GPS स्थान' : 'Optional GPS Location'}</span>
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
            {isHi ? 'वर्तमान स्थान उपयोग करें' : 'Use current location'}
          </button>
          {hasCoords && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {isHi ? 'हटाएं' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-brand-900/60">
        {isHi
          ? 'GPS वैकल्पिक है। खेत या गांव के केंद्र पर होने पर ही डिवाइस GPS लें; अज्ञात होने पर खाली छोड़ दें।'
          : 'GPS is optional. Only capture device GPS when standing at the field or village center; leave blank if unknown.'}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-brand-900/80">
            {isHi ? 'अक्षांश (Latitude)' : 'Latitude'}
          </label>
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
          <label className="mb-1 block text-xs font-medium text-brand-900/80">
            {isHi ? 'देशांतर (Longitude)' : 'Longitude'}
          </label>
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
              {isHi ? 'लोकेशन स्रोत' : 'Location source'}
            </label>
            <select
              value={locationSource}
              onChange={(e) =>
                onChange({ latitude, longitude, locationAccuracyM, locationSource: e.target.value })
              }
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="">{isHi ? 'स्रोत चुनें...' : 'Select source...'}</option>
              <option value="DEVICE_GPS">{isHi ? 'डिवाइस GPS' : 'Device GPS'}</option>
              <option value="MAP_PIN">{isHi ? 'नक्शा पिन' : 'Map Pin'}</option>
              <option value="MANUAL_ENTRY">{isHi ? 'मैन्युअल प्रविष्टि' : 'Manual Entry'}</option>
            </select>
            {errors.locationSource?.message && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {errors.locationSource.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-brand-900/80">
              {isHi ? 'सटीकता (मीटर, वैकल्पिक)' : 'Accuracy (meters, optional)'}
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
