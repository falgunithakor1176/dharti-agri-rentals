import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  IndianRupee,
  Package,
  Receipt,
  ShieldAlert,
  Tractor,
  XCircle,
} from 'lucide-react';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatDateTimeIST } from '@/lib/dateTime';

export function getBillingUnitLabel(unit, isHi) {
  if (unit === 'HOUR') return isHi ? 'प्रति घंटा' : 'per hour';
  if (unit === 'ACRE') return isHi ? 'प्रति एकड़' : 'per acre';
  if (unit === 'DAY') return isHi ? 'प्रति दिन' : 'per day';
  return unit || '';
}

export function FarmerServiceCard({ service, isHi, onSelect, actionHref = null, actionLabel = null }) {
  const img = service.imagePath || '/images/service-rotavator.jpg';
  const rate = service.rate ?? service.currentRate?.rate;
  const deposit = service.depositAmount ?? service.currentRate?.depositAmount ?? '0';
  const hasRate = rate !== null && rate !== undefined && Number(rate) > 0;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-white shadow-sm transition hover:border-brand-300 hover:shadow-md">
      <div className="relative h-36 w-full overflow-hidden bg-surface-muted sm:h-40">
        <img
          src={img}
          alt={service.name}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute right-2.5 top-2.5">
          <StatusBadge tone={hasRate ? 'green' : 'slate'}>
            {hasRate ? (isHi ? 'उपलब्ध' : 'Available') : isHi ? 'दर लंबित' : 'Rate pending'}
          </StatusBadge>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-sm font-semibold text-brand-900 sm:text-base">{service.name}</h3>
        {service.description ? (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-brand-900/65">
            {service.description}
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-baseline gap-1.5">
          {hasRate ? (
            <>
              <span className="text-lg font-bold text-brand-700">
                ₹{Number(rate).toLocaleString('en-IN')}
              </span>
              <span className="text-xs font-medium text-brand-900/60">
                {getBillingUnitLabel(service.billingUnit, isHi)}
              </span>
            </>
          ) : (
            <span className="text-xs text-slate-500">
              {isHi ? 'दर अभी तय नहीं है' : 'Rate not configured'}
            </span>
          )}
        </div>

        {Number(deposit) > 0 && (
          <p className="mt-1 text-[11px] font-medium text-brand-900/55">
            {isHi ? 'सुरक्षा जमा:' : 'Refundable deposit:'} ₹{Number(deposit).toLocaleString('en-IN')}
          </p>
        )}

        <div className="mt-auto pt-4">
          {onSelect ? (
            <button
              type="button"
              disabled={!hasRate}
              onClick={() => onSelect(service)}
              className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              {actionLabel || (isHi ? 'सेवा बुक करें' : 'Book Service')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : actionHref && hasRate ? (
            <Link
              to={actionHref}
              className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              {actionLabel || (isHi ? 'सेवा बुक करें' : 'Book Service')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <span className="flex min-h-11 w-full items-center justify-center rounded-xl bg-surface-muted px-3 text-xs font-medium text-slate-500">
              {isHi ? 'अभी बुकिंग के लिए उपलब्ध नहीं' : 'Not bookable right now'}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

const EVENT_LABELS = {
  CREATED: { en: 'Booking request submitted', hi: 'बुकिंग अनुरोध दर्ज हुआ' },
  BOOKING_CREATED: { en: 'Booking request submitted', hi: 'बुकिंग अनुरोध दर्ज हुआ' },
  BOOKING_SCHEDULED: { en: 'Scheduled & crew assigned', hi: 'समय व ऑपरेटर तय हुआ' },
  BOOKING_RESCHEDULED: { en: 'Schedule updated', hi: 'समय में बदलाव हुआ' },
  PRIORITY_OVERRIDDEN: { en: 'Priority updated by desk', hi: 'प्राथमिकता अपडेट की गई' },
  JOB_STARTED: { en: 'Field work started', hi: 'खेत कार्य शुरू हुआ' },
  JOB_STARTED_ASSISTED: { en: 'Field work started (assisted)', hi: 'खेत कार्य शुरू हुआ (सहायित)' },
  JOB_COMPLETED: { en: 'Field work completed', hi: 'खेत कार्य पूरा हुआ' },
  JOB_COMPLETED_ASSISTED: { en: 'Field work completed (assisted)', hi: 'खेत कार्य पूरा हुआ (सहायित)' },
  CANCELLATION_REQUESTED: { en: 'Cancellation requested', hi: 'रद्द करने का अनुरोध भेजा' },
  CANCELLATION_APPROVED: { en: 'Booking cancelled (approved)', hi: 'बुकिंग रद्द हुई (स्वीकृत)' },
  CANCELLATION_REJECTED: { en: 'Cancellation request declined', hi: 'रद्द अनुरोध अस्वीकार हुआ' },
  BOOKING_CANCELLED: { en: 'Booking cancelled', hi: 'बुकिंग रद्द की गई' },
};

export function BookingStatusTimeline({ history = [], isHi }) {
  if (!Array.isArray(history) || history.length === 0) {
    return (
      <p className="text-xs text-brand-900/55">
        {isHi ? 'अभी कोई अतिरिक्त स्थिति अपडेट दर्ज नहीं है।' : 'No timeline events recorded yet.'}
      </p>
    );
  }

  return (
    <ol className="relative ml-2 space-y-3 border-l-2 border-brand-100 pl-4">
      {history.map((h, idx) => {
        const meta = EVENT_LABELS[h.eventType] || {
          en: h.eventType?.replace(/_/g, ' ') || h.toStatus,
          hi: h.eventType?.replace(/_/g, ' ') || h.toStatus,
        };
        const isCancel = h.toStatus === 'CANCELLED' || h.eventType?.includes('REJECTED');
        return (
          <li key={`${h.eventType}-${h.createdAt}-${idx}`} className="relative">
            <span
              className={`absolute -left-[22px] top-1 flex h-3 w-3 rounded-full ring-4 ring-white ${
                isCancel ? 'bg-red-500' : idx === history.length - 1 ? 'bg-brand-600' : 'bg-brand-300'
              }`}
              aria-hidden="true"
            />
            <p className="text-xs font-semibold text-brand-900">{isHi ? meta.hi : meta.en}</p>
            <p className="text-[11px] text-brand-900/55">{formatDateTimeIST(h.createdAt)}</p>
            {h.reason ? (
              <p className="mt-0.5 text-[11px] text-brand-900/75">{h.reason}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

const NOTIF_ICONS = {
  BOOKING_SCHEDULED: CalendarClock,
  BOOKING_RESCHEDULED: CalendarClock,
  BOOKING_CANCELLED: XCircle,
  WORK_COMPLETED: Tractor,
  CONFIRMATION_REQUIRED: ClipboardCheck,
  INVOICE_GENERATED: Receipt,
  PAYMENT_RECORDED: CreditCard,
  TOOL_RETURN_DUE: Package,
  REFUND_UPDATED: IndianRupee,
  SUPPORT_UPDATED: ShieldAlert,
  GENERAL: Bell,
};

export function FarmerNotificationList({
  notifications = [],
  isHi,
  onMarkRead,
  pendingId = null,
}) {
  return (
    <div className="divide-y divide-border-subtle">
      {notifications.map((n) => {
        const Icon = NOTIF_ICONS[n.category] || Bell;
        const title = isHi ? n.titleHi : n.titleEn;
        const message = isHi ? n.messageHi : n.messageEn;
        return (
          <div
            key={n.id}
            className={`flex flex-col gap-3 p-4 transition sm:flex-row sm:items-start sm:justify-between ${
              n.isRead ? 'bg-white' : 'bg-brand-50/45'
            }`}
          >
            <div className="flex min-w-0 items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  n.isRead ? 'bg-surface-muted text-slate-500' : 'bg-brand-100 text-brand-700'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={`text-sm ${n.isRead ? 'font-medium text-brand-900/85' : 'font-semibold text-brand-900'}`}>
                    {title}
                  </p>
                  {!n.isRead && (
                    <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {isHi ? 'नया' : 'New'}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-brand-900/70">{message}</p>
                <p className="mt-1 text-[11px] text-brand-900/50">{formatDateTimeIST(n.createdAt)}</p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 pl-12 sm:pl-0">
              {n.linkPath && (
                <Link
                  to={n.linkPath}
                  onClick={() => !n.isRead && onMarkRead?.(n.id)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {isHi ? 'देखें' : 'Open'}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
              {!n.isRead && onMarkRead && (
                <button
                  type="button"
                  disabled={pendingId === n.id}
                  onClick={() => onMarkRead(n.id)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-brand-50 px-3 text-xs font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {isHi ? 'पढ़ा हुआ' : 'Mark read'}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
