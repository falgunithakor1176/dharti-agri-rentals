import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { getMyFarmerProfileRequest } from '@/features/masterData/masterDataApi';
import { changePasswordRequest, updateUserPreferencesRequest } from './farmerPortalApi';

export default function ProfilePage() {
  const { user, logout, refreshSession } = useAuth();
  const { lang, setLang } = useLanguage();
  const isHi = lang === 'hi';
  const navigate = useNavigate();

  const [notice, setNotice] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const profileQuery = useQuery({
    queryKey: ['my-farm', 'profile'],
    queryFn: ({ signal }) => getMyFarmerProfileRequest({ signal }),
  });

  const langMut = useMutation({
    mutationFn: (nextLang) => updateUserPreferencesRequest(nextLang),
    onSuccess: (_res, nextLang) => {
      setLang(nextLang);
      setNotice({
        tone: 'success',
        message:
          nextLang === 'hi'
            ? 'भाषा प्राथमिकता हिन्दी में सहेजी गई।'
            : 'Language preference saved as English.',
      });
    },
    onError: (err) => setNotice({ tone: 'error', message: err.message }),
  });

  const pwMut = useMutation({
    mutationFn: () =>
      changePasswordRequest({
        currentPassword,
        newPassword,
        confirmNewPassword,
      }),
    onSuccess: async () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setNotice({
        tone: 'success',
        message: isHi
          ? 'पासवर्ड सफलतापूर्वक बदल गया।'
          : 'Password updated successfully.',
      });
      if (typeof refreshSession === 'function') {
        await refreshSession().catch(() => {});
      }
    },
    onError: (err) => setNotice({ tone: 'error', message: err.message }),
  });

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true, state: null });
  }

  const linked = Boolean(profileQuery.data?.linked && profileQuery.data?.farmer);
  const farmer = profileQuery.data?.farmer;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'मेरी प्रोफ़ाइल' : 'My Profile'}
        description={
          isHi
            ? 'आपकी खाता जानकारी, भाषा पसंद और पासवर्ड सुरक्षा।'
            : 'Your account details, language preference, and password security.'
        }
        actions={
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'साइन आउट' : 'Sign out'}
          </button>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Account Overview */}
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm lg:col-span-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                <User className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-brand-900">
                  {farmer?.fullName || user?.fullName}
                </h2>
                <p className="text-xs text-brand-900/60">{isHi ? 'किसान खाता' : 'Farmer Account'}</p>
              </div>
            </div>
            <StatusBadge tone={linked ? 'green' : 'amber'}>
              {linked
                ? isHi
                  ? 'खेत प्रोफ़ाइल लिंक है'
                  : 'Farm Linked'
                : isHi
                  ? 'लिंक प्रतीक्षित'
                  : 'Not Linked'}
            </StatusBadge>
          </div>

          <dl className="mt-5 divide-y divide-border-subtle text-sm">
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="flex items-center gap-2 text-brand-900/65">
                <Phone className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'मोबाइल नंबर' : 'Mobile Number'}
              </dt>
              <dd className="font-mono font-semibold text-brand-900">{user?.phone}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="flex items-center gap-2 text-brand-900/65">
                <MapPin className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'गांव' : 'Home Village'}
              </dt>
              <dd className="font-semibold text-brand-900">
                {farmer?.villageName || user?.villageName || '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="flex items-center gap-2 text-brand-900/65">
                <ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'खाता स्थिति' : 'Account Status'}
              </dt>
              <dd className="font-semibold text-brand-700">{user?.verificationStatus || 'ACTIVE'}</dd>
            </div>
          </dl>

          <p className="mt-4 rounded-xl bg-surface-muted p-3 text-xs leading-relaxed text-brand-900/70">
            {isHi
              ? 'सुरक्षा कारणों से सत्यापित मोबाइल नंबर, भूमिका और किसान प्रोफ़ाइल लिंक को केवल धर्ती स्टाफ द्वारा सत्यापन के बाद बदला जा सकता है।'
              : 'For security, verified mobile numbers, roles, and farm-profile links can only be updated after staff verification.'}{' '}
            <Link to="/support" className="font-semibold text-brand-700 underline">
              {isHi ? 'सुधार अनुरोध भेजें' : 'Request a correction'}
            </Link>
          </p>

          {/* Language Preference */}
          <div className="mt-5 border-t border-border-subtle pt-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase text-brand-900/65">
              <Globe className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {isHi ? 'भाषा प्राथमिकता' : 'Preferred Language'}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { code: 'en', label: 'English' },
                { code: 'hi', label: 'हिन्दी (Hindi)' },
              ].map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  disabled={langMut.isPending}
                  onClick={() => langMut.mutate(opt.code)}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition ${
                    lang === opt.code
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-border-subtle bg-white text-brand-900 hover:bg-brand-50'
                  }`}
                >
                  {lang === opt.code && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Password Change */}
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm lg:col-span-6">
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-brand-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-brand-900">
              {isHi ? 'पासवर्ड बदलें' : 'Change Password'}
            </h2>
          </div>
          <p className="mt-1 text-xs text-brand-900/60">
            {isHi
              ? 'नया पासवर्ड कम से कम 10 अक्षरों का होना चाहिए।'
              : 'Use at least 10 characters. Password recovery via SMS is not configured in this environment.'}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              pwMut.mutate();
            }}
            autoComplete="off"
            className="mt-4 space-y-3.5"
          >
            <div>
              <label htmlFor="pf-cur" className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'वर्तमान पासवर्ड *' : 'Current Password *'}
              </label>
              <input
                id="pf-cur"
                type={showPw ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pf-new" className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'नया पासवर्ड (न्यूनतम 10 अक्षर) *' : 'New Password (min 10 chars) *'}
              </label>
              <input
                id="pf-new"
                type={showPw ? 'text' : 'password'}
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pf-cnf" className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'नया पासवर्ड दोहराएं *' : 'Confirm New Password *'}
              </label>
              <input
                id="pf-cnf"
                type={showPw ? 'text' : 'password'}
                required
                minLength={10}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowPw((p) => !p)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
            >
              {showPw ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              {showPw ? (isHi ? 'पासवर्ड छिपाएं' : 'Hide passwords') : isHi ? 'पासवर्ड दिखाएं' : 'Show passwords'}
            </button>

            <button
              type="submit"
              disabled={pwMut.isPending}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {pwMut.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isHi ? 'पासवर्ड अपडेट करें' : 'Update Password'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
