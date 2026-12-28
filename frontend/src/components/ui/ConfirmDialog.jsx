import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  requireReason = false,
  showReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter a short reason...',
  isPending = false,
  onConfirm,
  onClose,
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setReasonError('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isPending, onClose]);

  if (!open) return null;

  const confirmClass =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : 'bg-brand-600 hover:bg-brand-700 text-white';

  function handleConfirm() {
    const trimmed = reason.trim();
    if (requireReason && trimmed.length < 3) {
      setReasonError(
        isHi ? 'कृपया कम से कम 3 अक्षर दर्ज करें।' : 'Please enter at least 3 characters.'
      );
      return;
    }
    onConfirm(trimmed || undefined);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-brand-900/45 backdrop-blur-[1px]"
        onClick={() => !isPending && onClose()}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          disabled={isPending}
          aria-label={isHi ? 'संवाद बंद करें' : 'Close dialog'}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-surface-muted hover:text-brand-900"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <h2 className="pr-8 text-lg font-semibold text-brand-900">{title}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-brand-900/70">{description}</p>

        {(showReason || requireReason) && (
          <div className="mt-4">
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/70">
              {reasonLabel} {requireReason ? <span className="text-red-600">*</span> : null}
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError('');
              }}
              placeholder={reasonPlaceholder}
              className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
            {reasonError ? <p className="mt-1 text-xs font-medium text-red-600">{reasonError}</p> : null}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 hover:bg-surface-muted disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isPending}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-60 ${confirmClass}`}
          >
            {isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
