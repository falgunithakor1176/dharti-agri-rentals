import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import NoticeBanner from '@/components/ui/NoticeBanner';
import {
  listNotificationsRequest,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
} from './farmerPortalApi';
import { FarmerNotificationList } from './components/FarmerWidgets';

export default function NotificationsPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [notice, setNotice] = useState(null);

  const notifQuery = useQuery({
    queryKey: ['notifications', { unreadOnly }],
    queryFn: ({ signal }) => listNotificationsRequest({ unreadOnly }, { signal }),
  });

  const readMut = useMutation({
    mutationFn: (id) => {
      setPendingId(id);
      return markNotificationReadRequest(id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['farmer-portal'] });
    },
    onSettled: () => setPendingId(null),
  });

  const readAllMut = useMutation({
    mutationFn: markAllNotificationsReadRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['farmer-portal'] });
      setNotice({
        tone: 'success',
        message: isHi ? 'सभी सूचनाएं पढ़ी हुई चिन्हित की गईं।' : 'All notifications marked as read.',
      });
    },
    onError: (err) => setNotice({ tone: 'error', message: err.message }),
  });

  const items = notifQuery.data?.notifications || [];
  const unreadCount = notifQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'सूचनाएं' : 'Notifications'}
        description={
          isHi
            ? 'आपकी बुकिंग, कार्य पुष्टि, बिल, भुगतान और रिफंड से जुड़ी ताज़ा जानकारी।'
            : 'In-app updates about your bookings, work confirmations, invoices, payments, and refunds.'
        }
        actions={
          unreadCount > 0 ? (
            <button
              type="button"
              disabled={readAllMut.isPending}
              onClick={() => readAllMut.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-4 text-xs font-semibold text-brand-900 hover:bg-surface-muted disabled:opacity-60"
            >
              {readAllMut.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />
              )}
              {isHi ? 'सभी पढ़ी हुई करें' : 'Mark all read'}
            </button>
          ) : null
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setUnreadOnly(false)}
          className={`inline-flex min-h-10 items-center rounded-full px-4 text-xs font-semibold transition ${
            !unreadOnly ? 'bg-brand-600 text-white' : 'border border-border-subtle bg-white text-brand-900/75'
          }`}
        >
          {isHi ? 'सभी सूचनाएं' : 'All'}
        </button>
        <button
          type="button"
          onClick={() => setUnreadOnly(true)}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition ${
            unreadOnly ? 'bg-brand-600 text-white' : 'border border-border-subtle bg-white text-brand-900/75'
          }`}
        >
          {isHi ? 'अपठित' : 'Unread'}
          {unreadCount > 0 && (
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${unreadOnly ? 'bg-white/25 text-white' : 'bg-brand-100 text-brand-800'}`}>
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        {notifQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-brand-900/60">
            <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
            {isHi ? 'सूचनाएं लोड हो रही हैं...' : 'Loading notifications...'}
          </div>
        ) : notifQuery.isError ? (
          <div className="p-6 text-sm text-red-700">{notifQuery.error?.message}</div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={
              unreadOnly
                ? isHi
                  ? 'कोई अपठित सूचना नहीं है'
                  : 'You are all caught up'
                : isHi
                  ? 'अभी कोई सूचना नहीं है'
                  : 'No notifications yet'
            }
            description={
              isHi
                ? 'जब आपकी बुकिंग शेड्यूल होगी, कार्य पूर्ण होगा या बिल बनेगा, तो यहां सूचना आएगी।'
                : 'Updates will appear here when bookings are scheduled, work is completed, invoices are ready, or payments are recorded.'
            }
          />
        ) : (
          <FarmerNotificationList
            notifications={items}
            isHi={isHi}
            pendingId={pendingId}
            onMarkRead={(id) => readMut.mutate(id)}
          />
        )}
      </section>

      <p className="text-[11px] text-brand-900/55">
        {isHi
          ? 'नोट: इस वातावरण में केवल इन-ऐप सूचनाएं सक्रिय हैं; SMS/WhatsApp गेटवे कॉन्फ़िगर नहीं है।'
          : 'Note: Only in-app notifications are active in this environment. External SMS/WhatsApp delivery is not configured.'}
      </p>
    </div>
  );
}
