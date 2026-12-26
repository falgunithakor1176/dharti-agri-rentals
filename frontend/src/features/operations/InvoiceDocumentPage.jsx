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
import { getInvoiceRequest } from './opsApi';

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

function formatDate(value, isHi) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(isHi ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
  });
}

export default function InvoiceDocumentPage() {
  const { id } = useParams();
  const { lang, setLang } = useLanguage();
  const isHi = lang === 'hi';
  const [pdfHint, setPdfHint] = useState(false);

  const query = useQuery({
    queryKey: ['billing', 'invoice-doc', id],
    queryFn: ({ signal }) => getInvoiceRequest(id, { signal }),
    staleTime: 0,
  });

  const invoice = query.data?.invoice;

  useEffect(() => {
    if (!invoice) return;
    const prev = document.title;
    document.title = `Dharti-Invoice-${invoice.invoiceNo}`;
    return () => {
      document.title = prev;
    };
  }, [invoice]);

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
        {isHi ? 'बिल लोड हो रहा है...' : 'Loading invoice document...'}
      </div>
    );
  }

  if (query.isError || !invoice) {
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
                  ? 'इस बिल तक पहुंच की अनुमति नहीं है।'
                  : 'You do not have permission to view this invoice.'
                : status === 404
                  ? isHi
                    ? 'बिल नहीं मिला।'
                    : 'Invoice not found.'
                  : isHi
                    ? 'बिल लोड नहीं किया जा सका।'
                    : 'Could not load invoice document.'}
            </p>
            <p className="mt-1 text-xs text-red-800/80">{query.error?.message}</p>
          </div>
        </div>
      </div>
    );
  }

  const business = invoice.business || { name: 'Dharti Agri Rentals', phone: null, address: null };
  const statusLabel =
    invoice.status === 'ISSUED'
      ? Number(invoice.balanceDue) <= 0
        ? isHi
          ? 'पूर्ण भुगतान'
          : 'PAID IN FULL'
        : isHi
          ? 'जारी / बकाया'
          : 'ISSUED'
      : invoice.status;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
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
            {isHi ? 'प्रिंट करें' : 'Print Invoice'}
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

      {/* A4 Printable Invoice Sheet */}
      <article className="print-sheet overflow-hidden rounded-2xl border border-border-subtle bg-white p-6 shadow-sm sm:p-10">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand-600 pb-6">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Tractor className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-brand-900">{business.name}</h1>
              {business.address && (
                <p className="mt-0.5 text-xs text-brand-900/70">{business.address}</p>
              )}
              {business.phone && (
                <p className="text-xs text-brand-900/70">
                  {isHi ? 'संपर्क' : 'Phone'}: {business.phone}
                </p>
              )}
              <p className="mt-1 text-[11px] font-medium text-brand-700">
                {isHi ? 'कृषि मशीनरी किराया बिल (0% GST)' : 'Agricultural Machinery Rental Invoice (0% GST)'}
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-900/55">
              {isHi ? 'बिल / इनवॉइस' : 'INVOICE'}
            </p>
            <p className="mt-0.5 text-lg font-bold text-brand-900">{invoice.invoiceNo}</p>
            <span
              className={`mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                Number(invoice.balanceDue) <= 0 && invoice.status === 'ISSUED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {statusLabel}
            </span>
          </div>
        </header>

        {/* Farmer & Booking Meta */}
        <section className="mt-6 grid gap-6 border-b border-border-subtle pb-6 sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-900/55">
              {isHi ? 'बिल प्राप्तकर्ता (किसान)' : 'Billed To (Farmer)'}
            </p>
            <p className="mt-1 text-base font-bold text-brand-900">{invoice.farmerName}</p>
            <p className="text-sm text-brand-900/80">{invoice.farmerPhone}</p>
            <p className="text-sm text-brand-900/75">
              {[invoice.villageName, invoice.villageBlockName, invoice.villageDistrict]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:text-right">
            <span className="text-brand-900/60">{isHi ? 'जारी दिनांक' : 'Issue Date'}:</span>
            <span className="font-semibold text-brand-900">
              {formatDate(invoice.issuedAt || invoice.createdAt, isHi)}
            </span>

            {invoice.dueDate && (
              <>
                <span className="text-brand-900/60">{isHi ? 'देय तिथि' : 'Due Date'}:</span>
                <span className="font-semibold text-brand-900">{formatDate(invoice.dueDate, isHi)}</span>
              </>
            )}

            <span className="text-brand-900/60">{isHi ? 'बुकिंग संदर्भ' : 'Booking Ref'}:</span>
            <span className="font-semibold text-brand-900">{invoice.bookingNo}</span>

            <span className="text-brand-900/60">{isHi ? 'सेवा' : 'Service'}:</span>
            <span className="font-semibold text-brand-900">{invoice.serviceName}</span>

            {invoice.fieldName && (
              <>
                <span className="text-brand-900/60">{isHi ? 'खेत' : 'Field Plot'}:</span>
                <span className="font-semibold text-brand-900">
                  {invoice.fieldName}
                  {invoice.fieldAreaAcres ? ` (${invoice.fieldAreaAcres} ${isHi ? 'एकड़' : 'ac'})` : ''}
                </span>
              </>
            )}
          </div>
        </section>

        {/* Line Items Table */}
        <section className="mt-6">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-900/15 bg-surface-muted/60 text-xs uppercase text-brand-900/70">
                  <th className="px-3 py-2.5 font-semibold">{isHi ? 'विवरण' : 'Description'}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{isHi ? 'मात्रा' : 'Qty'}</th>
                  <th className="px-3 py-2.5 font-semibold">{isHi ? 'इकाई' : 'Unit'}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{isHi ? 'दर (₹)' : 'Unit Rate'}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{isHi ? 'राशि (₹)' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {(invoice.lines || []).map((line) => (
                  <tr key={line.id}>
                    <td className="px-3 py-3 text-brand-900">
                      <p className="font-medium">{line.description}</p>
                      <p className="text-[11px] uppercase text-brand-900/50">{line.lineType}</p>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-brand-900">
                      {Number(line.quantity).toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                    </td>
                    <td className="px-3 py-3 text-xs font-medium text-brand-900/75">{line.unit}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-brand-900">
                      {formatMoney(line.unitRate)}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-brand-900">
                      {formatMoney(line.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals Box */}
          <div className="mt-6 flex justify-end">
            <div className="w-full max-w-xs space-y-2 rounded-xl border border-border-subtle bg-surface-muted/30 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-brand-900/70">{isHi ? 'उप-योग' : 'Subtotal'}</span>
                <span className="tabular-nums text-brand-900">{formatMoney(invoice.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-brand-900/70">
                  {isHi ? 'GST (0% कृषि छूट)' : `GST (${Number(invoice.taxRate)}%)`}
                </span>
                <span className="tabular-nums text-brand-900">{formatMoney(invoice.taxAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-border-subtle pt-2 text-base font-bold text-brand-900">
                <span>{isHi ? 'कुल राशि' : 'Total Amount'}</span>
                <span className="tabular-nums">{formatMoney(invoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-brand-700">
                <span>{isHi ? 'प्राप्त भुगतान' : 'Payments Received'}</span>
                <span className="font-semibold tabular-nums">− {formatMoney(invoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-brand-900/15 pt-2 text-base font-bold">
                <span className={Number(invoice.balanceDue) > 0 ? 'text-amber-800' : 'text-emerald-800'}>
                  {isHi ? 'वर्तमान बकाया राशि' : 'Current Balance Due'}
                </span>
                <span className={`tabular-nums ${Number(invoice.balanceDue) > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
                  {formatMoney(invoice.balanceDue)}
                </span>
              </div>
            </div>
          </div>

          {Number(invoice.depositHeld) > 0 && (
            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
              {isHi
                ? `इस बुकिंग पर अलग से वापसी योग्य जमा (Deposit) रखा गया है: ${formatMoney(invoice.depositHeld)}। इसे उपरोक्त किराया बिल में शामिल नहीं किया गया है।`
                : `Refundable deposit held separately on this booking: ${formatMoney(invoice.depositHeld)}. Not deducted from this rental invoice.`}
            </div>
          )}
        </section>

        {/* Payment History */}
        <section className="mt-8 border-t border-border-subtle pt-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-900/65">
            {isHi ? 'दर्ज भुगतान रसीदें' : 'Recorded Payments'}
          </h2>
          {(invoice.payments || []).length === 0 ? (
            <p className="mt-2 text-xs text-brand-900/60">
              {isHi ? 'अभी तक इस बिल पर कोई भुगतान दर्ज नहीं हुआ है।' : 'No payments recorded against this invoice yet.'}
            </p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-brand-900/60">
                    <th className="py-2 pr-3 font-semibold">{isHi ? 'रसीद संख्या' : 'Receipt No'}</th>
                    <th className="py-2 pr-3 font-semibold">{isHi ? 'दिनांक' : 'Date & Time'}</th>
                    <th className="py-2 pr-3 font-semibold">{isHi ? 'माध्यम' : 'Method'}</th>
                    <th className="py-2 pr-3 font-semibold">{isHi ? 'संदर्भ' : 'Reference'}</th>
                    <th className="py-2 pr-3 font-semibold">{isHi ? 'दर्जकर्ता' : 'Recorded By'}</th>
                    <th className="py-2 text-right font-semibold">{isHi ? 'राशि' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/70">
                  {invoice.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-semibold">
                        <Link
                          to={`/billing/payments/${p.id}`}
                          className="text-brand-700 hover:underline print:text-brand-900 print:no-underline"
                        >
                          {p.receiptNo}
                        </Link>
                      </td>
                      <td className="py-2 pr-3 text-brand-900/75">{formatDateTime(p.paidAt, isHi)}</td>
                      <td className="py-2 pr-3 font-medium text-brand-900">
                        {p.method}
                        {p.method === 'UPI' && (
                          <span className="ml-1 text-[10px] text-brand-900/55">
                            ({isHi ? 'मैनुअल प्रविष्टि' : 'manual entry'})
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-brand-900/75">
                        {p.referenceNo || (isHi ? 'दर्ज नहीं' : 'Not provided')}
                      </td>
                      <td className="py-2 pr-3 text-brand-900/75">{p.recordedByName || '—'}</td>
                      <td className="py-2 text-right font-semibold tabular-nums text-brand-900">
                        {formatMoney(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {invoice.notes && (
          <section className="mt-6 rounded-xl border border-border-subtle bg-surface-muted/25 p-3 text-xs text-brand-900/80">
            <span className="font-semibold text-brand-900">{isHi ? 'टिप्पणी' : 'Notes'}: </span>
            {invoice.notes}
          </section>
        )}

        <footer className="mt-8 border-t border-border-subtle pt-4 text-center text-[11px] text-brand-900/55">
          {isHi
            ? 'यह कंप्यूटर जनित बिल सिस्टम में दर्ज डेटा से तैयार किया गया है। मैनुअल रूप से दर्ज UPI भुगतान पेमेंट गेटवे से स्वतः सत्यापित नहीं होते।'
            : 'Generated from persisted records in Dharti Agri Rentals. Manually recorded UPI entries are not independently verified by a payment gateway.'}
        </footer>
      </article>
    </div>
  );
}
