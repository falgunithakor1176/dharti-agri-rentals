import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import StatusBadge from '@/components/ui/StatusBadge';
import { useLanguage } from '@/i18n/LanguageContext';

export default function DuplicateWarningPanel({
  matches = [],
  acknowledged = false,
  onAcknowledgeChange,
  onOpenMatch = null,
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';

  if (!matches || matches.length === 0) return null;

  return (
    <div
      role="alert"
      className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div>
          <p className="font-semibold">
            {isHi ? 'संभावित डुप्लीकेट किसान रिकॉर्ड मिला' : 'Potential duplicate farmer found'}
          </p>
          <p className="mt-0.5 text-xs text-amber-900/80">
            {isHi
              ? 'नया रिकॉर्ड बनाने से पहले नीचे दिए गए रिकॉर्ड जांचें। पुष्टि होने पर साझा पारिवारिक मोबाइल नंबर की अनुमति है।'
              : 'Review existing records below before creating a separate profile. Shared family mobile numbers are allowed if explicitly confirmed.'}
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {matches.map((m) => (
          <li
            key={m.id}
            className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-brand-900">{m.fullName}</span>
                <span className="text-xs text-brand-900/65">{m.phone}</span>
                {(m.matchReasons || []).map((r) => (
                  <StatusBadge key={r} tone="amber">
                    {r === 'PHONE'
                      ? isHi ? 'समान मोबाइल' : 'Same phone'
                      : isHi ? 'मिलता-जुलता नाम' : 'Similar name'}
                  </StatusBadge>
                ))}
                {!m.isActive && <StatusBadge tone="slate">{isHi ? 'निष्क्रिय' : 'Inactive'}</StatusBadge>}
              </div>
              <p className="mt-0.5 text-xs text-brand-900/65">
                {m.villageName}
                {m.phoneOwnerNote ? ` · ${isHi ? 'नोट:' : 'Note:'} ${m.phoneOwnerNote}` : ''}
              </p>
            </div>
            {onOpenMatch ? (
              <button
                type="button"
                onClick={() => onOpenMatch(m)}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                {isHi ? 'रिकॉर्ड खोलें' : 'Open record'}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <Link
                to={`/farmers/${m.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                {isHi ? 'रिकॉर्ड खोलें' : 'Open record'}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ul>

      <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs font-medium text-amber-950">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => onAcknowledgeChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-amber-400 text-brand-600 focus:ring-brand-600"
        />
        <span>
          {isHi
            ? 'मैंने पुष्टि कर ली है कि यह एक अलग किसान है (जैसे एक ही मोबाइल साझा करने वाला परिवार का सदस्य) और मैं अलग रिकॉर्ड सहेजना चाहता हूँ।'
            : 'I verified this is a different farmer (for example, a family member sharing the same phone number) and want to save a separate record.'}
        </span>
      </label>
    </div>
  );
}
