import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

const TONE_STYLES = {
  success: {
    wrap: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-600',
    role: 'status',
  },
  error: {
    wrap: 'border-red-200 bg-red-50 text-red-900',
    Icon: AlertCircle,
    iconColor: 'text-red-600',
    role: 'alert',
  },
  warning: {
    wrap: 'border-amber-200 bg-amber-50 text-amber-950',
    Icon: AlertTriangle,
    iconColor: 'text-amber-700',
    role: 'status',
  },
};

/**
 * Lightweight, accessible inline feedback banner (no external toast dependency).
 * Announces success via role="status" (polite) and errors via role="alert" (assertive).
 */
export default function NoticeBanner({ notice, onDismiss }) {
  const { lang } = useLanguage();
  if (!notice?.message) return null;

  const tone = TONE_STYLES[notice.tone] || TONE_STYLES.success;
  const { Icon } = tone;

  return (
    <div
      role={tone.role}
      aria-live={tone.role === 'alert' ? 'assertive' : 'polite'}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${tone.wrap}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone.iconColor}`} aria-hidden="true" />
        <span className="break-words font-medium">{notice.message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={lang === 'hi' ? 'सूचना बंद करें' : 'Dismiss notification'}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-current/70 transition hover:bg-black/5 hover:text-current"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
