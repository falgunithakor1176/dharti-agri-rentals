import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Globe,
  Loader2,
  Printer,
  Tractor,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { getPaymentRequest } from './opsApi';

function formatMoney(value) {
  const num = Number(value ?? 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(value, isHi) {
  if (!value) return '—';
  return new Date(value).toLocaleString(isHi ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function getKindMeta(kind, isHi) {
  if (kind === 'DEPOSIT_RECEIVED') {
    return {
      title: isHi ? 'वापसी योग्य जमा रसीद' : 'REFUNDABLE DEPOSIT RECEIPT',
      badge: isHi ? 'जमा राशि प्राप्त (राजस्व से अलग)' : 'Deposit received (separate from revenue)',
      amountLabel: isHi ? 'प्राप्त जमा राशि' : 'Deposit amount received',
      badgeCls: 'bg-blue-100 text-blue-800',
      boxCls: 'border-blue-200 bg-blue-50/70 text-blue-900',
    };
  }
  if (kind === 'DEPOSIT_REFUND') {
    return {
      title: isHi ? 'जमा वापसी रसीद' : 'DEPOSIT REFUND RECEIPT',
      badge: isHi ? 'किसान को जमा वापस किया गया' : 'Deposit refunded to farmer',
      amountLabel: isHi ? 'वापस की गई राशि' : 'Amount refunded',
      badgeCls: 'bg-amber-100 text-amber-900',
      boxCls: 'border-amber-200 bg-amber-50/70 text-amber-900',
    };
  }
  return {
    title: isHi ? 'भुगतान रसीद' : 'PAYMENT RECEIPT',
    badge: isHi ? 'भुगतान दर्ज किया गया' : 'Payment recorded',
    amountLabel: isHi ? 'प्राप्त राशि' : 'Amount received',
    badgeCls: 'bg-emerald-100 text-emerald-800',
    boxCls: 'border-brand-200 bg-brand-50/70 text-brand-700',
  };
}

export default function ReceiptDocumentPage() {
  const { id } = useParams();
  const { lang, setLang } = useLanguage();
  const isHi = lang === 'hi';
  const [pdfHint, setPdfHint] = useState(false);

  const query = useQuery({
    queryKey: ['billing', 'receipt-doc', id],
    queryFn: ({ signal }) => getPaymentRequest(id, { signal }),
    staleTime: 0,
  });

  const receipt = query.data?.payment;

  useEffect(() => {
    if (!receipt) return;
    const prev = document.title;
    document.title = `Dharti-Receipt-${receipt.receiptNo}`;
    return () => {
      document.title = prev;
    };
  }, [receipt]);

  const handlePrint = () => {
    setPdfHint(false);
    window.print();
  };

  const handleDownloadPdf = () => {
    setPdfHint(true);
    window.print();
  };

  if (query.isLoading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center gap-2 text-sm text-brand-900/65">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
        {isHi ? 'रसीद लोड हो रही है...' : 'Loading receipt document...'}
      </div>
    );
  }

  if (query.isError || !receipt) {
    const status = query.error?.status;
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          to="/billing"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {isHi ? 'बिलिंग पर वापस जाएं' : 'Back to Billing'}
        </Link>
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {status === 403
                ? isHi
                  ? 'इस रसीद तक पहुंच की अनुमति नहीं है।'
                  : 'You do not have permission to view this receipt.'
                : status === 404
                  ? isHi
                    ? 'रसीद नहीं मिली।'
                    : 'Payment receipt not found.'
                  : isHi
                    ? 'रसीद लोड नहीं की जा सकी।'
                    : 'Could not load receipt document.'}
            </p>
            <p className="mt-1 text-xs text-red-800/80">{query.error?.message}</p>
          </div>
        </div>
      </div>
    );
  }

  const business = receipt.business || { name: 'Dharti Agri Rentals', phone: null, address: null };
  const kindMeta = getKindMeta(receipt.paymentKind, isHi);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Toolbar — hidden when printing */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-card p-3 shadow-sm">
        <Link
          to="/billing"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {isHi ? 'बिलिंग पर वापस' : 'Back to Billing'}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(isHi ? 'en' : 'hi')}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
          >
            <Globe className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
            {isHi ? 'English' : 'हिन्दी'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-600 bg-white px-3.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            {isHi ? 'प्रिंट करें' : 'Print Receipt'}
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {isHi ? 'PDF डाउनलोड करें' : 'Download PDF'}
          </button>
        </div>
      </div>

      {pdfHint && (
        <div className="no-print rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-xs text-brand-900">
          {isHi
            ? 'प्रिंट विंडो में गंतव्य (Destination) के रूप में "Save as PDF" चुनें ताकि हिंदी और अंग्रेज़ी दोनों फ़ॉन्ट सही रूप से सेव हों।'
            : 'In the print dialog, choose "Save as PDF" as the destination to save a crisp A4 PDF with proper English & Hindi fonts.'}
        </div>
      )}

      {/* A4 Printable Receipt Sheet */}
      <article className="print-sheet overflow-hidden rounded-2xl border border-border-subtle bg-white p-6 shadow-sm sm:p-10">
        <header className="border-b border-border-subtle pb-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Tractor className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-2 text-xl font-bold text-brand-900">{business.name}</h1>
          {(business.address || business.phone) && (
            <p className="mt-0.5 text-xs text-brand-900/65">
              {[business.address, business.phone].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="mt-3 text-xs font-bold uppercase tracking-widest text-brand-900">
            {kindMeta.title}
          </p>
        </header>

        <section className="mt-6 grid gap-4 border-b border-border-subtle pb-5 sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-medium text-brand-900/60">
              {isHi ? 'रसीद संख्या' : 'Receipt number'}
            </p>
            <p className="text-sm font-bold text-brand-900">{receipt.receiptNo}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] font-medium text-brand-900/60">
              {isHi ? 'भुगतान दिनांक व समय' : 'Payment timestamp'}
            </p>
            <p className="text-sm font-semibold text-brand-900">
              {formatDateTime(receipt.paidAt, isHi)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-brand-900/60">
              {receipt.paymentKind === 'DEPOSIT_REFUND'
                ? isHi
                  ? 'वापसी प्राप्तकर्ता (किसान)'
                  : 'Refunded to'
                : isHi
                  ? 'प्राप्तकर्ता से (किसान)'
                  : 'Received from'}
            </p>
            <p className="text-base font-bold text-brand-900">{receipt.farmerName}</p>
            <p className="text-xs text-brand-900/70">
              {receipt.farmerPhone} · {receipt.villageName}
            </p>
          </div>
          <div className="sm:flex sm:items-center sm:justify-end">
            <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${kindMeta.badgeCls}`}>
              {kindMeta.badge}
            </span>
          </div>
        </section>

        <section className="mt-5 space-y-2.5 text-sm">
          {receipt.invoiceNo && (
            <div className="flex justify-between gap-4">
              <span className="text-brand-900/65">{isHi ? 'बिल संदर्भ' : 'Invoice reference'}</span>
              <span className="font-semibold text-brand-900">
                <Link
                  to={`/billing/invoices/${receipt.invoiceId}`}
                  className="text-brand-700 hover:underline print:text-brand-900 print:no-underline"
                >
                  {receipt.invoiceNo}
                </Link>
              </span>
            </div>
          )}

          {receipt.bookingNo && (
            <div className="flex justify-between gap-4">
              <span className="text-brand-900/65">{isHi ? 'बुकिंग संदर्भ' : 'Booking reference'}</span>
              <span className="font-semibold text-brand-900">{receipt.bookingNo}</span>
            </div>
          )}

          {receipt.serviceName && (
            <div className="flex justify-between gap-4">
              <span className="text-brand-900/65">{isHi ? 'सेवा' : 'Service'}</span>
              <span className="font-semibold text-brand-900">{receipt.serviceName}</span>
            </div>
          )}

          <div className="flex justify-between gap-4">
            <span className="text-brand-900/65">{isHi ? 'भुगतान प्रकार' : 'Payment kind'}</span>
            <span className="font-medium text-brand-900">{receipt.paymentKind}</span>
          </div>

          <div className="flex justify-between gap-4">
            <span className="text-brand-900/65">{isHi ? 'भुगतान माध्यम' : 'Payment method'}</span>
            <span className="font-semibold text-brand-900">
              {receipt.method}
              {receipt.method === 'UPI' && (
                <span className="ml-1.5 text-xs font-normal text-brand-900/60">
                  ({isHi ? 'मैनुअल प्रविष्टि — गेटवे सत्यापित नहीं' : 'manual entry — not gateway-verified'})
                </span>
              )}
            </span>
          </div>

          <div className="flex justify-between gap-4">
            <span className="text-brand-900/65">
              {receipt.method === 'UPI'
                ? isHi
                  ? 'UPI संदर्भ / UTR'
                  : 'UPI Reference / UTR'
                : isHi
                  ? 'लेन-देन संदर्भ'
                  : 'Transaction reference'}
            </span>
            <span className="font-medium text-brand-900">
              {receipt.referenceNo || (isHi ? 'दर्ज नहीं किया गया' : 'Not provided')}
            </span>
          </div>

          {receipt.invoiceTotal !== null && (
            <div className="flex justify-between gap-4">
              <span className="text-brand-900/65">{isHi ? 'कुल बिल राशि' : 'Invoice total'}</span>
              <span className="font-semibold tabular-nums text-brand-900">
                {formatMoney(receipt.invoiceTotal)}
              </span>
            </div>
          )}

          {receipt.recordedByName && (
            <div className="flex justify-between gap-4">
              <span className="text-brand-900/65">{isHi ? 'दर्जकर्ता (स्टाफ / ओनर)' : 'Recorded by'}</span>
              <span className="font-medium text-brand-900">{receipt.recordedByName}</span>
            </div>
          )}
        </section>

        {/* Highlighted Amount */}
        <section className={`mt-6 rounded-xl border p-5 text-center ${kindMeta.boxCls}`}>
          <p className="text-xs font-semibold uppercase tracking-wide opacity-80">
            {kindMeta.amountLabel}
          </p>
          <p className="mt-1 text-3xl font-extrabold tabular-nums">
            {formatMoney(receipt.amount)}
          </p>
        </section>

        {/* Clearly labeled CURRENT live balance (never invents historical balance snapshots) */}
        {receipt.paymentKind === 'INVOICE_PAYMENT' && receipt.currentBalanceDue !== null && (
          <section className="mt-5 rounded-xl border border-border-subtle bg-surface-muted/30 p-4 text-sm">
            <div className="flex justify-between gap-4">
              <span className="font-semibold text-brand-900">
                {isHi ? 'वर्तमान बकाया राशि (अभी तक)' : 'Current outstanding balance'}
              </span>
              <span className="font-bold tabular-nums text-brand-900">
                {formatMoney(receipt.currentBalanceDue)}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-brand-900/60">
              {isHi
                ? 'यह अभी की लाइव बकाया राशि है। भुगतान के ठीक समय की ऐतिहासिक बकाया राशि अलग से संग्रहीत नहीं की जाती।'
                : 'Reflects live balance at the time of viewing (not a historical snapshot at payment time).'}
            </p>
          </section>
        )}

        {(receipt.paymentKind === 'DEPOSIT_RECEIVED' || receipt.paymentKind === 'DEPOSIT_REFUND') &&
          receipt.currentDepositHeld !== null && (
            <section className="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm">
              <div className="flex justify-between gap-4">
                <span className="font-semibold text-blue-900">
                  {isHi ? 'वर्तमान में रखी गई जमा राशि' : 'Current refundable deposit held'}
                </span>
                <span className="font-bold tabular-nums text-blue-900">
                  {formatMoney(receipt.currentDepositHeld)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-blue-800/80">
                {isHi
                  ? 'वापसी योग्य जमा किराया राजस्व से अलग रखा जाता है।'
                  : 'Refundable deposits are tracked separately from rental revenue.'}
              </p>
            </section>
          )}

        {receipt.notes && (
          <section className="mt-4 rounded-xl border border-border-subtle bg-surface-muted/20 p-3 text-xs text-brand-900/80">
            <span className="font-semibold text-brand-900">{isHi ? 'टिप्पणी' : 'Notes'}: </span>
            {receipt.notes}
          </section>
        )}

        <footer className="mt-8 border-t border-border-subtle pt-4 text-center text-[11px] text-brand-900/55">
          {isHi
            ? 'यह रसीद सिस्टम में दर्ज वास्तविक भुगतान रिकॉर्ड से बनाई गई है। दोबारा देखने या डाउनलोड करने से नया भुगतान नहीं बनता।'
            : 'Generated from persisted payment records in Dharti Agri Rentals. Viewing or downloading this receipt never creates a duplicate payment.'}
        </footer>
      </article>
    </div>
  );
}
