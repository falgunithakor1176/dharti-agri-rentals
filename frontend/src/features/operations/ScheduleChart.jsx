import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { listBookingsRequest } from './opsApi';

const minute = 60000;
const hour = 60 * minute;
const ist = { timeZone: 'Asia/Kolkata' };
const day = new Intl.DateTimeFormat('en-CA', { ...ist, dateStyle: 'medium' });
const clock = new Intl.DateTimeFormat('en-GB', { ...ist, hour: '2-digit', minute: '2-digit' });

async function loadActive({ signal }) {
  const groups = await Promise.all(['PENDING', 'SCHEDULED', 'IN_PROGRESS'].map(async status => {
    const rows = [];
    for (let page = 1; ; page++) {
      const data = await listBookingsRequest({ status, page, limit: 100 }, { signal });
      rows.push(...data.bookings);
      if (page >= data.pagination.totalPages) return rows;
    }
  }));
  return [...new Map(groups.flat().map(b => [b.id, b])).values()];
}

export default function ScheduleChart({ hi }) {
  const t = (en, hindi) => hi ? hindi : en;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const { data, isError, refetch } = useQuery({
    queryKey: ['bookings', 'active-timeline'], queryFn: loadActive, refetchInterval: minute,
  });
  if (isError) return <button onClick={() => refetch()} className="p-4 text-red-700">{t('Schedule unavailable · Retry', 'समय सारणी लोड नहीं हुई · फिर प्रयास करें')}</button>;
  if (!data) return <p role="status">{t('Loading schedule…', 'लोड हो रहा है…')}</p>;

  function duration(ms, round = Math.ceil) {
    const m = Math.max(0, round(ms / minute));
    return [m >= 60 && Math.floor(m / 60) + t('h', 'घं'), (m % 60 || !m) && m % 60 + t('m', 'मि')].filter(Boolean).join(' ');
  }
  const waiting = data.filter(b => !b.activeSlot).sort((a,b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt));
  const slots = data.filter(b => b.activeSlot).map(b => {
    const { startAt, endAt, travelBufferMins } = b.activeSlot;
    const start = Date.parse(startAt);
    const end = Date.parse(endAt);
    return { b, start, end, free: end + travelBufferMins * minute, running: b.status === 'IN_PROGRESS' };
  }).sort((a,b) => a.start - b.start);
  const days = new Map();
  for (const slot of slots) {
    const key = day.format(slot.start);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(slot);
  }
  const running = slots.filter(s => s.running).length;
  function timing({ running, start, end }) {
    if (running && now < start) return t('Started early', 'समय से पहले शुरू');
    if (running && now < end) return duration(end - now) + t(' left', ' बाकी');
    if (running) return duration(now - end, Math.floor) + t(' over time', ' अतिरिक्त');
    if (now < start) return t('Starts in ', 'शुरू होने में ') + duration(start - now);
    return t('Start overdue by ', 'शुरू होने में देरी ') + duration(now - start, Math.floor);
  }

  return <section className="min-w-0 overflow-hidden rounded-2xl border border-border-subtle bg-surface-card text-sm text-brand-900 shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h3 className="text-lg font-semibold">{t('Active schedule', 'सक्रिय समय सारणी')}</h3>
        <p className="text-xs text-slate-600">{t('Planned slots · striped travel buffer', 'तय समय · धारीदार यात्रा समय')} · {clock.format(now)} IST</p>
      </div>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-amber-50 px-3 py-1.5 text-amber-900">{waiting.length} {t('waiting', 'प्रतीक्षा में')}</span>
        <span className="rounded-full bg-blue-50 px-3 py-1.5 text-blue-800">{slots.length-running} {t('scheduled', 'तय')}</span>
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-emerald-800">{running} {t('running', 'चालू')}</span>
      </div>
    </header>
    {!data.length && <p className="p-4">{t('No active bookings', 'कोई सक्रिय बुकिंग नहीं')}</p>}
    {[...days].map(([date, items]) => {
      // IST hour boundaries fall on UTC half hours.
      const from = Math.floor(items[0].start / hour - .5) * hour + .5 * hour;
      const to = Math.max(from + 6 * hour, Math.max(...items.map(s => s.free)) + hour / 2);
      const step = Math.ceil((to - from) / (6 * hour)) * hour;
      const span = step * 6;
      const pct = ms => (100 * ms / span) + '%';
      const label = time => (day.format(time) === date ? '' : day.format(time) + ' ') + clock.format(time);
      return <div key={date} className="border-t border-border-subtle">
        <h4 className="bg-brand-50/60 px-4 py-2 font-semibold">{date}</h4>
        <div className="overflow-x-auto">
          <div className="min-w-[720px] px-5 pb-2">
            <div className="ml-[240px] flex justify-between py-2 text-xs tabular-nums text-slate-600">
              {Array.from({length:7}, (_,i) => <span key={i} className="w-0 flex justify-center whitespace-nowrap">{label(from+i*step)}</span>)}
            </div>
            {items.map(s => {
              const { b, start, end, free, running } = s;
              const slot = b.activeSlot;
              return <div key={b.id} className="grid grid-cols-[240px_1fr] items-center border-t border-slate-100 py-3">
                <div className="pr-3">
                  <p className="font-semibold">{b.serviceName}</p>
                  <p className="text-xs text-slate-600">{b.farmerName} · {slot.equipment.map(e => e.assetCode).join(', ')}</p>
                  <p className="text-xs text-slate-600">{b.bookingNo} · {slot.operator?.fullName}</p>
                </div>
                <div>
                  <div className="mb-1 flex flex-wrap justify-between gap-1 text-xs">
                    <strong className={running ? 'text-emerald-800' : 'text-blue-800'}>{running ? t('Running', 'चालू') : t('Scheduled', 'तय')} · {timing(s)}</strong>
                    <span>{label(start)} – {label(end)} · {duration(end-start)} + {duration(free-end)}</span>
                  </div>
                  <div className="relative h-5 rounded bg-slate-100" style={{backgroundImage:'linear-gradient(to right,#cbd5e1 1px,transparent 1px)',backgroundSize:'16.666667% 100%'}}>
                    <div className={running ? 'absolute h-full rounded bg-emerald-600' : 'absolute h-full rounded bg-blue-600'} style={{left:pct(start-from),width:pct(end-start)}} />
                    <div className="absolute h-full rounded-r" style={{left:pct(end-from),width:pct(free-end),background:'repeating-linear-gradient(125deg,#cbd5e1 0 4px,#f1f5f9 4px 7px)'}} />
                    {now >= from && now <= from+span && <div title={t('Now','अभी')} className="absolute -inset-y-1 w-0.5 bg-rose-600" style={{left:pct(now-from)}} />}
                  </div>
                </div>
              </div>;
            })}
          </div>
        </div>
      </div>;
    })}
    {waiting.length > 0 && <div className="border-t border-amber-200 bg-amber-50/50 p-4">
      <h4 className="font-semibold">{t('Awaiting a slot · time since request', 'स्लॉट की प्रतीक्षा · अनुरोध के बाद से समय')}</h4>
      {waiting.map(b => <div key={b.id} className="mt-2 flex flex-wrap justify-between gap-2">
        <span>{b.farmerName} · {b.serviceName} · {b.bookingNo}</span>
        <strong className="text-amber-900">{duration(now - Date.parse(b.requestedAt), Math.floor)}</strong>
      </div>)}
    </div>}
  </section>;
}
