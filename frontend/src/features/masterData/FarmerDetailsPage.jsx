import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Sprout,
  Unlink2,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import {
  deactivateFarmerRequest,
  deactivateFieldRequest,
  getFarmerRequest,
  linkFarmerUserRequest,
  listFieldsByFarmerRequest,
  listUnlinkedUsersRequest,
  reactivateFarmerRequest,
  reactivateFieldRequest,
  unlinkFarmerUserRequest,
} from './masterDataApi';
import { useDebouncedValue } from './useDebouncedValue';
import { FarmerFormBody } from './FarmerFormPage';
import FieldFormDrawer from './components/FieldFormDrawer';

export default function FarmerDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const { hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const queryClient = useQueryClient();
  const canUnlink = hasRole('OWNER') || hasRole('MANAGER');

  const [notice, setNotice] = useState(location.state?.notice || null);

  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [farmerStatusConfirm, setFarmerStatusConfirm] = useState(false);
  const [fieldDrawerOpen, setFieldDrawerOpen] = useState(false);
  const [editingField, setEditingField] = useState(null);
  const [fieldStatusTarget, setFieldStatusTarget] = useState(null);

  const [linkDrawerOpen, setLinkDrawerOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebouncedValue(userSearch, 300);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [unlinkDialogOpen, setUnlinkDialogOpen] = useState(false);

  const farmerQuery = useQuery({
    queryKey: ['farmers', 'detail', String(id)],
    queryFn: ({ signal }) => getFarmerRequest(id, { signal }),
  });

  const fieldsQuery = useQuery({
    queryKey: ['farmers', 'fields', String(id)],
    queryFn: ({ signal }) => listFieldsByFarmerRequest(id, { status: 'all' }, { signal }),
  });

  const hasLinkSearch = debouncedUserSearch.trim().length >= 2;
  const unlinkedQuery = useQuery({
    queryKey: ['farmers', 'unlinked-users', { search: debouncedUserSearch.trim(), page: 1, limit: 10 }],
    queryFn: ({ signal }) =>
      listUnlinkedUsersRequest({ search: debouncedUserSearch.trim(), page: 1, limit: 10 }, { signal }),
    enabled: linkDrawerOpen && hasLinkSearch,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['farmers', 'detail', String(id)] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'fields', String(id)] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'list'] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'unlinked-users'] });
    queryClient.invalidateQueries({ queryKey: ['villages'] });
    queryClient.invalidateQueries({ queryKey: ['fields'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
  };

  const farmerStatusMutation = useMutation({
    mutationFn: (reason) =>
      farmer.isActive ? deactivateFarmerRequest(id, reason) : reactivateFarmerRequest(id),
    onSuccess: (res) => {
      invalidateAll();
      setFarmerStatusConfirm(false);
      setNotice({
        tone: 'success',
        message: res?.farmer?.isActive
          ? isHi
            ? `${res.farmer.fullName} पुनः सक्रिय किए गए।`
            : `${res.farmer.fullName} reactivated.`
          : isHi
            ? `${res?.farmer?.fullName || farmer.fullName} निष्क्रिय किए गए।`
            : `${res?.farmer?.fullName || farmer.fullName} deactivated.`,
      });
    },
    onError: (err) => {
      setFarmerStatusConfirm(false);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'स्थिति बदली नहीं जा सकी।' : 'Could not update farmer status.'),
      });
    },
  });

  const fieldStatusMutation = useMutation({
    mutationFn: ({ field, reason }) =>
      field.isActive ? deactivateFieldRequest(field.id, reason) : reactivateFieldRequest(field.id),
    onSuccess: (_res, vars) => {
      invalidateAll();
      setFieldStatusTarget(null);
      setNotice({
        tone: 'success',
        message: vars.field.isActive
          ? isHi
            ? `खेत "${vars.field.fieldName}" निष्क्रिय किया गया।`
            : `Field "${vars.field.fieldName}" deactivated.`
          : isHi
            ? `खेत "${vars.field.fieldName}" पुनः सक्रिय किया गया।`
            : `Field "${vars.field.fieldName}" reactivated.`,
      });
    },
    onError: (err) => {
      setFieldStatusTarget(null);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'खेत स्थिति बदली नहीं जा सकी।' : 'Could not update field status.'),
      });
    },
  });

  const linkMutation = useMutation({
    mutationFn: (userId) => linkFarmerUserRequest(id, { userId }),
    onSuccess: () => {
      setLinkError('');
      setLinkDrawerOpen(false);
      invalidateAll();
      setNotice({
        tone: 'success',
        message: isHi
          ? 'लॉगिन खाता सफलतापूर्वक जोड़ा गया।'
          : 'Login account linked and verified.',
      });
    },
    onError: (err) =>
      setLinkError(
        err.message ||
          (isHi ? 'लॉगिन खाता जोड़ा नहीं जा सका।' : 'Could not link login account.')
      ),
  });

  const unlinkMutation = useMutation({
    mutationFn: (reason) => unlinkFarmerUserRequest(id, reason),
    onSuccess: () => {
      setUnlinkDialogOpen(false);
      invalidateAll();
      setNotice({
        tone: 'success',
        message: isHi
          ? 'लॉगिन खाता सफलतापूर्वक अलग किया गया।'
          : 'Login account unlinked.',
      });
    },
    onError: (err) => {
      setUnlinkDialogOpen(false);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'लॉगिन खाता अलग नहीं हो सका।' : 'Could not unlink login account.'),
      });
    },
  });

  if (farmerQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-brand-900/60">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
        {isHi ? 'किसान प्रोफ़ाइल लोड हो रही है...' : 'Loading farmer profile...'}
      </div>
    );
  }

  if (farmerQuery.isError || !farmerQuery.data?.farmer) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        <p className="font-semibold">
          {isHi ? 'किसान रिकॉर्ड लोड नहीं हो सका।' : 'Could not load farmer record.'}
        </p>
        <p className="mt-1">
          {farmerQuery.error?.message || (isHi ? 'किसान नहीं मिला।' : 'Farmer not found.')}
        </p>
        <Link to="/farmers" className="mt-4 inline-flex items-center gap-1.5 font-semibold underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {isHi ? 'किसानों की सूची पर लौटें' : 'Back to Farmers'}
        </Link>
      </div>
    );
  }

  const farmer = farmerQuery.data.farmer;
  const fields = fieldsQuery.data?.fields || [];
  const totalAcres = fields
    .filter((f) => f.isActive)
    .reduce((sum, f) => sum + Number(f.areaAcres || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={farmer.fullName}
        description={`${isHi ? 'किसान' : 'Farmer'} #${farmer.id} · ${farmer.villageName}${farmer.villageBlockName ? ` (${farmer.villageBlockName})` : ''}`}
        breadcrumbs={[
          { label: isHi ? 'मास्टर डेटा' : 'Master Data' },
          { label: isHi ? 'किसान' : 'Farmers', to: '/farmers' },
          { label: farmer.fullName },
        ]}
        actions={
          <>
            <Link
              to="/farmers"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3.5 text-sm font-medium text-brand-900 hover:bg-surface-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'वापस' : 'Back'}
            </Link>
            <button
              type="button"
              onClick={() => setEditDrawerOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3.5 text-sm font-semibold text-brand-900 hover:bg-surface-muted"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'संपादित करें' : 'Edit'}
            </button>
            <button
              type="button"
              onClick={() => setFarmerStatusConfirm(true)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition ${
                farmer.isActive
                  ? 'border-border-subtle bg-white text-red-700 hover:border-red-200 hover:bg-red-50'
                  : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
              }`}
            >
              <Power className="h-4 w-4" aria-hidden="true" />
              {farmer.isActive
                ? isHi
                  ? 'निष्क्रिय करें'
                  : 'Deactivate'
                : isHi
                  ? 'पुनः सक्रिय करें'
                  : 'Reactivate'}
            </button>
          </>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {/* Profile + Account Linking Cards */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-brand-900">
              {isHi ? 'प्रोफ़ाइल जानकारी' : 'Profile Information'}
            </h2>
            {farmer.isActive ? (
              <StatusBadge tone="green">{isHi ? 'सक्रिय' : 'Active'}</StatusBadge>
            ) : (
              <StatusBadge tone="slate">{isHi ? 'निष्क्रिय' : 'Inactive'}</StatusBadge>
            )}
          </div>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                {isHi ? 'मोबाइल नंबर' : 'Mobile Number'}
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-brand-900">
                <Phone className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {farmer.phone}
              </dd>
              {farmer.phoneOwnerNote && (
                <p className="mt-0.5 text-xs text-brand-900/60">{farmer.phoneOwnerNote}</p>
              )}
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                {isHi ? 'मूल गांव' : 'Home Village'}
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-brand-900">
                <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {farmer.villageName}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                {isHi ? 'पसंदीदा भाषा' : 'Preferred Language'}
              </dt>
              <dd className="mt-1 font-medium text-brand-900">
                {farmer.preferredLanguage === 'hi'
                  ? 'हिन्दी (Hindi)'
                  : isHi
                    ? 'अंग्रेज़ी (English)'
                    : 'English'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                {isHi ? 'कुल सक्रिय रकबा' : 'Total Active Area'}
              </dt>
              <dd className="mt-1 font-semibold text-brand-700">
                {totalAcres.toFixed(3)} {isHi ? 'एकड़' : 'acres'}
              </dd>
            </div>

            {farmer.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                  {isHi ? 'डेस्क नोट्स' : 'Desk Notes'}
                </dt>
                <dd className="mt-1 whitespace-pre-line text-sm text-brand-900/80">{farmer.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-brand-900">
              {isHi ? 'लॉगिन खाता' : 'Login Account'}
            </h2>
            {farmer.hasLogin ? (
              <StatusBadge tone="green">{isHi ? 'जुड़ा हुआ' : 'Linked'}</StatusBadge>
            ) : (
              <StatusBadge tone="slate">{isHi ? 'ऑफ़लाइन' : 'Offline'}</StatusBadge>
            )}
          </div>

          {farmer.hasLogin && farmer.linkedUser ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4 text-sm">
                <p className="font-semibold text-brand-900">{farmer.linkedUser.fullName}</p>
                <p className="mt-0.5 text-xs text-brand-900/70">{farmer.linkedUser.phone}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <StatusBadge tone={farmer.linkedUser.isActive ? 'green' : 'red'}>
                    {farmer.linkedUser.isActive
                      ? isHi
                        ? 'लॉगिन सक्रिय'
                        : 'Login active'
                      : isHi
                        ? 'लॉगिन निष्क्रिय'
                        : 'Login deactivated'}
                  </StatusBadge>
                  <StatusBadge tone={farmer.linkedUser.ownershipVerified ? 'green' : 'amber'}>
                    {farmer.linkedUser.ownershipVerified ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        {isHi ? 'स्वामित्व सत्यापित' : 'Ownership verified'}
                      </span>
                    ) : isHi ? (
                      'सत्यापन लंबित'
                    ) : (
                      'Pending verification'
                    )}
                  </StatusBadge>
                </div>
              </div>

              {canUnlink ? (
                <button
                  type="button"
                  onClick={() => setUnlinkDialogOpen(true)}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-red-700 hover:border-red-200 hover:bg-red-50"
                >
                  <Unlink2 className="h-4 w-4" aria-hidden="true" />
                  {isHi ? 'लॉगिन खाता अलग करें' : 'Unlink Login Account'}
                </button>
              ) : (
                <p className="text-xs text-brand-900/60">
                  {isHi
                    ? 'केवल मालिक या प्रबंधक सत्यापित किसान लॉगिन को अलग कर सकते हैं।'
                    : 'Only an Owner or Manager can unlink a verified farmer login.'}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-brand-900/70">
                {isHi
                  ? 'यह किसान अभी स्टाफ डेस्क के माध्यम से ऑफ़लाइन सेवा लेता है और कोई लॉगिन खाता नहीं जुड़ा है।'
                  : 'This farmer is served offline through staff desk bookings with no login account linked yet.'}
              </p>
              <button
                type="button"
                disabled={!farmer.isActive}
                onClick={() => {
                  setLinkError('');
                  setSelectedUserId(null);
                  setIdentityConfirmed(false);
                  setUserSearch(farmer.phone || '');
                  setLinkDrawerOpen(true);
                }}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Link2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'लॉगिन खाता जोड़ें' : 'Connect Login Account'}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Agricultural Fields Section */}
      <section className="rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-brand-900">
              {isHi
                ? `कृषि खेत (${fields.filter((f) => f.isActive).length} सक्रिय)`
                : `Agricultural Fields (${fields.filter((f) => f.isActive).length} active)`}
            </h2>
            <p className="text-xs text-brand-900/60">
              {isHi
                ? 'किसान के विभिन्न गांवों में कई खेत हो सकते हैं, प्रत्येक के साथ सहेजा गया बीघा रूपांतरण स्नैपशॉट।'
                : 'Farmers can have multiple plots across different villages with saved bigha snapshots.'}
            </p>
          </div>
          <button
            type="button"
            disabled={!farmer.isActive}
            onClick={() => {
              setEditingField(null);
              setFieldDrawerOpen(true);
            }}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'खेत जोड़ें' : 'Add Field'}
          </button>
        </div>

        {fieldsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
            {isHi ? 'खेत लोड हो रहे हैं...' : 'Loading fields...'}
          </div>
        ) : fields.length === 0 ? (
          <EmptyState
            icon={Sprout}
            title={isHi ? 'अभी कोई खेत नहीं जोड़ा गया' : 'No fields added yet'}
            description={
              isHi
                ? 'बीघा या एकड़ में इस किसान का पहला खेत, वैकल्पिक लैंडमार्क और जीपीएस लोकेशन के साथ दर्ज करें।'
                : "Record this farmer's first plot in bigha or acres with optional landmark and GPS location."
            }
          />
        ) : (
          <div className="grid gap-4 p-6 md:grid-cols-2">
            {fields.map((fl) => (
              <article
                key={fl.id}
                className={`rounded-2xl border p-4 transition ${
                  fl.isActive
                    ? 'border-border-subtle bg-white'
                    : 'border-dashed border-border-subtle bg-surface-muted/40 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-brand-900">{fl.fieldName}</h3>
                    <p className="text-xs text-brand-900/60">
                      {fl.villageName}
                      {fl.villageBlockName ? ` · ${fl.villageBlockName}` : ''}
                    </p>
                  </div>
                  <StatusBadge tone={fl.isActive ? 'green' : 'slate'}>
                    {fl.isActive ? (isHi ? 'सक्रिय' : 'Active') : isHi ? 'निष्क्रिय' : 'Inactive'}
                  </StatusBadge>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                  <span className="font-semibold text-brand-700">
                    {fl.areaAcres} {isHi ? 'एकड़' : 'acres'}
                  </span>
                  <span className="text-xs text-brand-900/65">
                    {isHi ? 'मूल:' : 'Original:'} {fl.areaValue}{' '}
                    {fl.areaUnit === 'BIGHA'
                      ? isHi
                        ? 'बीघा'
                        : 'BIGHA'
                      : isHi
                        ? 'एकड़'
                        : 'ACRE'}
                    {fl.acrePerBighaUsed ? ` (× ${fl.acrePerBighaUsed})` : ''}
                  </span>
                </div>

                {(fl.landmark || fl.soilType) && (
                  <p className="mt-2 text-xs text-brand-900/70">
                    {fl.landmark ? `${isHi ? 'लैंडमार्क:' : 'Landmark:'} ${fl.landmark}` : ''}
                    {fl.landmark && fl.soilType ? ' · ' : ''}
                    {fl.soilType ? `${isHi ? 'मिट्टी:' : 'Soil:'} ${fl.soilType}` : ''}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-3">
                  {fl.latitude !== null && fl.longitude !== null ? (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${fl.latitude}&mlon=${fl.longitude}#map=16/${fl.latitude}/${fl.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {Number(fl.latitude).toFixed(4)}, {Number(fl.longitude).toFixed(4)}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-xs text-brand-900/50">
                      {isHi ? 'कोई जीपीएस पिन नहीं' : 'No GPS pin'}
                    </span>
                  )}

                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingField(fl);
                        setFieldDrawerOpen(true);
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      {isHi ? 'संपादित करें' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFieldStatusTarget(fl)}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
                        fl.isActive
                          ? 'border-border-subtle bg-white text-red-700 hover:bg-red-50'
                          : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                      }`}
                    >
                      {fl.isActive
                        ? isHi
                          ? 'निष्क्रिय करें'
                          : 'Deactivate'
                        : isHi
                          ? 'पुनः सक्रिय करें'
                          : 'Reactivate'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Drawers & Dialogs */}
      <FormDrawer
        open={editDrawerOpen}
        title={isHi ? `${farmer.fullName} संपादित करें` : `Edit ${farmer.fullName}`}
        onClose={() => setEditDrawerOpen(false)}
      >
        <FarmerFormBody
          initialFarmer={farmer}
          onSuccess={(updated) => {
            setEditDrawerOpen(false);
            invalidateAll();
            setNotice({
              tone: 'success',
              message: isHi
                ? `"${updated?.fullName || farmer.fullName}" का विवरण अपडेट किया गया।`
                : `"${updated?.fullName || farmer.fullName}" updated successfully.`,
            });
          }}
          onCancel={() => setEditDrawerOpen(false)}
        />
      </FormDrawer>

      <FieldFormDrawer
        open={fieldDrawerOpen}
        farmerId={farmer.id}
        defaultVillageId={farmer.villageId}
        field={editingField}
        onSaved={(message) => setNotice({ tone: 'success', message })}
        onClose={() => {
          setFieldDrawerOpen(false);
          setEditingField(null);
        }}
      />

      <FormDrawer
        open={linkDrawerOpen}
        title={isHi ? 'लॉगिन खाता जोड़ें' : 'Connect Login Account'}
        subtitle={
          isHi
            ? `मिलते हुए फ़ोन, नाम या गांव से खोजें। ${farmer.fullName} की पहचान सत्यापित किए बिना कभी न जोड़ें।`
            : `Search matching phone, name, or village. Never link without verifying ${farmer.fullName}'s identity.`
        }
        onClose={() => setLinkDrawerOpen(false)}
      >
        <div className="space-y-4">
          {linkError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{linkError}</span>
            </div>
          )}

          <div className="rounded-xl border border-border-subtle bg-surface-muted/50 px-3.5 py-2.5 text-xs text-brand-900/75">
            {isHi ? 'प्रोफ़ाइल:' : 'Profile:'}{' '}
            <strong className="text-brand-900">{farmer.fullName}</strong> · {farmer.phone} ·{' '}
            {farmer.villageName}
          </div>

          <input
            type="search"
            value={userSearch}
            onChange={(e) => {
              setUserSearch(e.target.value);
              setSelectedUserId(null);
              setIdentityConfirmed(false);
            }}
            placeholder={
              isHi
                ? 'फ़ोन, नाम या गांव से खोजें (न्यूनतम 2 अक्षर)...'
                : 'Search by phone, name, or village (min 2 chars)...'
            }
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
          />

          {!hasLinkSearch ? (
            <p className="rounded-xl border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-brand-900/60">
              {isHi
                ? 'मिलते हुए लॉगिन खाते खोजने के लिए फ़ोन नंबर, नाम या गांव दर्ज करें। असंबंधित खाते डिफ़ॉल्ट रूप से छिपे हैं।'
                : 'Enter a phone number, name, or village to search matching login accounts. Unrelated accounts are hidden by default.'}
            </p>
          ) : unlinkedQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-brand-900/60">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
              {isHi ? 'मिलते हुए खाते खोजे जा रहे हैं...' : 'Searching matching accounts...'}
            </div>
          ) : (unlinkedQuery.data?.users || []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-brand-900/60">
              {isHi
                ? `“${debouncedUserSearch.trim()}” से मेल खाने वाला कोई अनलिंक्ड किसान लॉगिन नहीं मिला। नाम या गांव से खोजें।`
                : `No unlinked FARMER login matches “${debouncedUserSearch.trim()}”. Try searching by name or village instead.`}
            </p>
          ) : (
            (() => {
              const norm = (s) => String(s || '').trim().toLowerCase();
              const scored = (unlinkedQuery.data?.users || [])
                .map((u) => {
                  const phoneMatch = u.phone === farmer.phone;
                  const nameMatch = norm(u.fullName) === norm(farmer.fullName);
                  const villageMatch =
                    Boolean(u.villageName) && norm(u.villageName) === norm(farmer.villageName);
                  const score = (phoneMatch ? 4 : 0) + (nameMatch ? 2 : 0) + (villageMatch ? 1 : 0);
                  return { ...u, phoneMatch, nameMatch, villageMatch, score };
                })
                .sort((a, b) => b.score - a.score);

              return (
                <div className="space-y-3">
                  <ul className="space-y-2">
                    {scored.map((u) => {
                      const isSelected = selectedUserId === u.id;
                      const mismatches = [
                        !u.phoneMatch && (isHi ? 'फ़ोन' : 'Phone'),
                        !u.nameMatch && (isHi ? 'नाम' : 'Name'),
                        !u.villageMatch && (isHi ? 'गांव' : 'Village'),
                      ].filter(Boolean);

                      return (
                        <li key={u.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserId(u.id);
                              setIdentityConfirmed(false);
                            }}
                            className={`w-full rounded-xl border px-3.5 py-3 text-left transition ${
                              isSelected
                                ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
                                : 'border-border-subtle bg-white hover:bg-surface-muted/40'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-brand-900">
                                  {u.fullName}
                                </p>
                                <p className="text-xs text-brand-900/65">
                                  {u.phone}
                                  {u.villageName
                                    ? ` · ${u.villageName}`
                                    : isHi
                                      ? ' · गांव दर्ज नहीं'
                                      : ' · Village not provided'}
                                </p>
                              </div>
                              <StatusBadge tone={mismatches.length === 0 ? 'green' : 'amber'}>
                                {mismatches.length === 0
                                  ? isHi
                                    ? 'सटीक मिलान'
                                    : 'Exact match'
                                  : isHi
                                    ? `${mismatches.length} असमानता`
                                    : `${mismatches.length} mismatch`}
                              </StatusBadge>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                              <StatusBadge tone={u.phoneMatch ? 'green' : 'red'}>
                                {isHi
                                  ? u.phoneMatch
                                    ? 'फ़ोन मेल खाता है'
                                    : 'फ़ोन अलग है'
                                  : `Phone ${u.phoneMatch ? 'matches' : 'differs'}`}
                              </StatusBadge>
                              <StatusBadge tone={u.nameMatch ? 'green' : 'amber'}>
                                {isHi
                                  ? u.nameMatch
                                    ? 'नाम मेल खाता है'
                                    : 'नाम अलग है'
                                  : `Name ${u.nameMatch ? 'matches' : 'differs'}`}
                              </StatusBadge>
                              <StatusBadge tone={u.villageMatch ? 'green' : 'amber'}>
                                {isHi
                                  ? u.villageMatch
                                    ? 'गांव मेल खाता है'
                                    : 'गांव अलग है'
                                  : `Village ${u.villageMatch ? 'matches' : 'differs'}`}
                              </StatusBadge>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {selectedUserId && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                      <input
                        type="checkbox"
                        checked={identityConfirmed}
                        onChange={(e) => setIdentityConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-amber-400 text-brand-600"
                      />
                      <span>
                        {isHi ? (
                          <>
                            मैंने स्पष्ट रूप से सत्यापित किया है कि यह लॉगिन खाता{' '}
                            <strong>{farmer.fullName}</strong> का ही है (किसी अन्य परिवार सदस्य का
                            नहीं)।
                          </>
                        ) : (
                          <>
                            I explicitly verified this login account belongs to{' '}
                            <strong>{farmer.fullName}</strong> (not another family member sharing a
                            phone number).
                          </>
                        )}
                      </span>
                    </label>
                  )}

                  <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
                    <button
                      type="button"
                      onClick={() => setLinkDrawerOpen(false)}
                      className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 hover:bg-surface-muted"
                    >
                      {isHi ? 'रद्द करें' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={!selectedUserId || !identityConfirmed || linkMutation.isPending}
                      onClick={() => linkMutation.mutate(selectedUserId)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {linkMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      {isHi ? 'लॉगिन खाता जोड़ें' : 'Connect Login Account'}
                    </button>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </FormDrawer>

      <ConfirmDialog
        open={farmerStatusConfirm}
        title={
          farmer.isActive
            ? isHi
              ? `${farmer.fullName} को निष्क्रिय करें?`
              : `Deactivate ${farmer.fullName}?`
            : isHi
              ? `${farmer.fullName} को पुनः सक्रिय करें?`
              : `Reactivate ${farmer.fullName}?`
        }
        description={
          farmer.isActive
            ? isHi
              ? 'सभी ऐतिहासिक खेत रिकॉर्ड सुरक्षित रहेंगे, लेकिन निष्क्रिय रहने तक नए खेत नहीं जोड़े जा सकेंगे।'
              : 'All historical field records are preserved, but new fields cannot be added while deactivated.'
            : isHi
              ? 'यह किसान प्रोफ़ाइल फिर से सक्रिय हो जाएगी।'
              : 'This farmer profile will become active again.'
        }
        confirmLabel={
          farmer.isActive
            ? isHi
              ? 'निष्क्रिय करें'
              : 'Deactivate'
            : isHi
              ? 'पुनः सक्रिय करें'
              : 'Reactivate'
        }
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        reasonPlaceholder={isHi ? 'संक्षिप्त कारण दर्ज करें...' : 'Enter a short reason...'}
        tone={farmer.isActive ? 'danger' : 'brand'}
        showReason={farmer.isActive}
        isPending={farmerStatusMutation.isPending}
        onConfirm={(reason) => farmerStatusMutation.mutate(reason)}
        onClose={() => setFarmerStatusConfirm(false)}
      />

      <ConfirmDialog
        open={unlinkDialogOpen}
        title={isHi ? 'लॉगिन खाता अलग करें?' : 'Unlink Login Account?'}
        description={
          isHi
            ? 'किसान प्रोफ़ाइल और उपयोगकर्ता लॉगिन खाता दोनों सुरक्षित रहेंगे, लेकिन अब यह लॉगिन इस किसान के खेत नहीं देख पाएगा।'
            : "Both the farmer profile and the user login account will be preserved, but the login will no longer see this farmer's fields."
        }
        confirmLabel={isHi ? 'अलग करें' : 'Unlink'}
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        tone="danger"
        requireReason
        reasonPlaceholder={
          isHi ? 'जैसे: गलत परिवार सदस्य से जुड़ा था' : 'e.g. Linked to wrong family member'
        }
        isPending={unlinkMutation.isPending}
        onConfirm={(reason) => unlinkMutation.mutate(reason)}
        onClose={() => setUnlinkDialogOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(fieldStatusTarget)}
        title={
          fieldStatusTarget?.isActive
            ? isHi
              ? `${fieldStatusTarget.fieldName} को निष्क्रिय करें?`
              : `Deactivate ${fieldStatusTarget.fieldName}?`
            : isHi
              ? `${fieldStatusTarget?.fieldName} को पुनः सक्रिय करें?`
              : `Reactivate ${fieldStatusTarget?.fieldName}?`
        }
        description={
          fieldStatusTarget?.isActive
            ? isHi
              ? 'यह खेत रिकॉर्ड इतिहास के लिए सुरक्षित रहेगा और सक्रिय योग से बाहर रखा जाएगा।'
              : 'This field record will be preserved for history and excluded from active totals.'
            : isHi
              ? 'यह खेत फिर से सक्रिय हो जाएगा।'
              : 'This field will become active again.'
        }
        confirmLabel={
          fieldStatusTarget?.isActive
            ? isHi
              ? 'निष्क्रिय करें'
              : 'Deactivate'
            : isHi
              ? 'पुनः सक्रिय करें'
              : 'Reactivate'
        }
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        reasonPlaceholder={isHi ? 'संक्षिप्त कारण दर्ज करें...' : 'Enter a short reason...'}
        tone={fieldStatusTarget?.isActive ? 'danger' : 'brand'}
        showReason={Boolean(fieldStatusTarget?.isActive)}
        isPending={fieldStatusMutation.isPending}
        onConfirm={(reason) =>
          fieldStatusMutation.mutate({ field: fieldStatusTarget, reason })
        }
        onClose={() => setFieldStatusTarget(null)}
      />
    </div>
  );
}
