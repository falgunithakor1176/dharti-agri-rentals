import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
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
  const { hasRole } = useAuth();
  const queryClient = useQueryClient();
  const canUnlink = hasRole('OWNER') || hasRole('MANAGER');

  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [farmerStatusConfirm, setFarmerStatusConfirm] = useState(false);
  const [fieldDrawerOpen, setFieldDrawerOpen] = useState(false);
  const [editingField, setEditingField] = useState(null);
  const [fieldStatusTarget, setFieldStatusTarget] = useState(null);

  const [linkDrawerOpen, setLinkDrawerOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebouncedValue(userSearch, 300);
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

  const unlinkedQuery = useQuery({
    queryKey: ['farmers', 'unlinked-users', { search: debouncedUserSearch, page: 1, limit: 20 }],
    queryFn: ({ signal }) =>
      listUnlinkedUsersRequest({ search: debouncedUserSearch, page: 1, limit: 20 }, { signal }),
    enabled: linkDrawerOpen,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['farmers', 'detail', String(id)] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'fields', String(id)] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'list'] });
    queryClient.invalidateQueries({ queryKey: ['farmers', 'unlinked-users'] });
    queryClient.invalidateQueries({ queryKey: ['villages'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const farmerStatusMutation = useMutation({
    mutationFn: (reason) =>
      farmer.isActive ? deactivateFarmerRequest(id, reason) : reactivateFarmerRequest(id),
    onSuccess: () => {
      invalidateAll();
      setFarmerStatusConfirm(false);
    },
  });

  const fieldStatusMutation = useMutation({
    mutationFn: ({ field, reason }) =>
      field.isActive ? deactivateFieldRequest(field.id, reason) : reactivateFieldRequest(field.id),
    onSuccess: () => {
      invalidateAll();
      setFieldStatusTarget(null);
    },
  });

  const linkMutation = useMutation({
    mutationFn: (userId) => linkFarmerUserRequest(id, { userId }),
    onSuccess: () => {
      setLinkError('');
      setLinkDrawerOpen(false);
      invalidateAll();
    },
    onError: (err) => setLinkError(err.message || 'Could not link login account.'),
  });

  const unlinkMutation = useMutation({
    mutationFn: (reason) => unlinkFarmerUserRequest(id, reason),
    onSuccess: () => {
      setUnlinkDialogOpen(false);
      invalidateAll();
    },
  });

  if (farmerQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-brand-900/60">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
        Loading farmer profile...
      </div>
    );
  }

  if (farmerQuery.isError || !farmerQuery.data?.farmer) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        <p className="font-semibold">Could not load farmer record.</p>
        <p className="mt-1">{farmerQuery.error?.message || 'Farmer not found.'}</p>
        <Link to="/farmers" className="mt-4 inline-flex items-center gap-1.5 font-semibold underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Farmers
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
        description={`Farmer #${farmer.id} · ${farmer.villageName}${farmer.villageBlockName ? ` (${farmer.villageBlockName})` : ''}`}
        breadcrumbs={[
          { label: 'Master Data' },
          { label: 'Farmers', to: '/farmers' },
          { label: farmer.fullName },
        ]}
        actions={
          <>
            <Link
              to="/farmers"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3.5 text-sm font-medium text-brand-900 hover:bg-surface-muted"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </Link>
            <button
              type="button"
              onClick={() => setEditDrawerOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3.5 text-sm font-semibold text-brand-900 hover:bg-surface-muted"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Edit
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
              {farmer.isActive ? 'Deactivate' : 'Reactivate'}
            </button>
          </>
        }
      />

      {/* Profile + Account Linking Cards */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-brand-900">Profile Information</h2>
            {farmer.isActive ? (
              <StatusBadge tone="green">Active</StatusBadge>
            ) : (
              <StatusBadge tone="slate">Inactive</StatusBadge>
            )}
          </div>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                Mobile Number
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
                Home Village
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 font-semibold text-brand-900">
                <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {farmer.villageName}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                Preferred Language
              </dt>
              <dd className="mt-1 font-medium text-brand-900">
                {farmer.preferredLanguage === 'hi' ? 'Hindi (हिन्दी)' : 'English'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                Total Active Area
              </dt>
              <dd className="mt-1 font-semibold text-brand-700">{totalAcres.toFixed(3)} acres</dd>
            </div>

            {farmer.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-brand-900/55">
                  Desk Notes
                </dt>
                <dd className="mt-1 whitespace-pre-line text-sm text-brand-900/80">{farmer.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-brand-900">Login Account</h2>
            {farmer.hasLogin ? (
              <StatusBadge tone="green">Linked</StatusBadge>
            ) : (
              <StatusBadge tone="slate">Offline</StatusBadge>
            )}
          </div>

          {farmer.hasLogin && farmer.linkedUser ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4 text-sm">
                <p className="font-semibold text-brand-900">{farmer.linkedUser.fullName}</p>
                <p className="mt-0.5 text-xs text-brand-900/70">{farmer.linkedUser.phone}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <StatusBadge tone={farmer.linkedUser.isActive ? 'green' : 'red'}>
                    {farmer.linkedUser.isActive ? 'Login active' : 'Login deactivated'}
                  </StatusBadge>
                  <StatusBadge tone={farmer.linkedUser.ownershipVerified ? 'green' : 'amber'}>
                    {farmer.linkedUser.ownershipVerified ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Ownership verified
                      </span>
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
                  Unlink Login Account
                </button>
              ) : (
                <p className="text-xs text-brand-900/60">
                  Only an Owner or Manager can unlink a verified farmer login.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-brand-900/70">
                This farmer is served offline through staff desk bookings with no login account
                linked yet.
              </p>
              <button
                type="button"
                disabled={!farmer.isActive}
                onClick={() => {
                  setLinkError('');
                  setUserSearch('');
                  setLinkDrawerOpen(true);
                }}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                Link Registered Login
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
              Agricultural Fields ({fields.filter((f) => f.isActive).length} active)
            </h2>
            <p className="text-xs text-brand-900/60">
              Farmers can have multiple plots across different villages with saved bigha snapshots.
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
            Add Field
          </button>
        </div>

        {fieldsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
            Loading fields...
          </div>
        ) : fields.length === 0 ? (
          <EmptyState
            icon={Sprout}
            title="No fields added yet"
            description="Record this farmer's first plot in bigha or acres with optional landmark and GPS location."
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
                    {fl.isActive ? 'Active' : 'Inactive'}
                  </StatusBadge>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                  <span className="font-semibold text-brand-700">{fl.areaAcres} acres</span>
                  <span className="text-xs text-brand-900/65">
                    Original: {fl.areaValue} {fl.areaUnit}
                    {fl.acrePerBighaUsed ? ` (× ${fl.acrePerBighaUsed})` : ''}
                  </span>
                </div>

                {(fl.landmark || fl.soilType) && (
                  <p className="mt-2 text-xs text-brand-900/70">
                    {fl.landmark ? `Landmark: ${fl.landmark}` : ''}
                    {fl.landmark && fl.soilType ? ' · ' : ''}
                    {fl.soilType ? `Soil: ${fl.soilType}` : ''}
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
                    <span className="text-xs text-brand-900/50">No GPS pin</span>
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
                      Edit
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
                      {fl.isActive ? 'Deactivate' : 'Reactivate'}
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
        title={`Edit ${farmer.fullName}`}
        onClose={() => setEditDrawerOpen(false)}
      >
        <FarmerFormBody
          initialFarmer={farmer}
          onSuccess={() => {
            setEditDrawerOpen(false);
            invalidateAll();
          }}
          onCancel={() => setEditDrawerOpen(false)}
        />
      </FormDrawer>

      <FieldFormDrawer
        open={fieldDrawerOpen}
        farmerId={farmer.id}
        defaultVillageId={farmer.villageId}
        field={editingField}
        onClose={() => {
          setFieldDrawerOpen(false);
          setEditingField(null);
        }}
      />

      <FormDrawer
        open={linkDrawerOpen}
        title="Link Registered Login Account"
        subtitle={`Verify identity carefully before linking a login to ${farmer.fullName}.`}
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

          <input
            type="search"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Search unlinked FARMER logins by name or phone..."
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
          />

          {unlinkedQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-brand-900/60">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
              Searching accounts...
            </div>
          ) : (unlinkedQuery.data?.users || []).length === 0 ? (
            <p className="py-6 text-center text-sm text-brand-900/60">
              No matching unlinked FARMER login accounts found.
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
              {(unlinkedQuery.data?.users || []).map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-brand-900">{u.fullName}</p>
                    <p className="text-xs text-brand-900/60">
                      {u.phone}
                      {u.villageName ? ` · ${u.villageName}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={linkMutation.isPending}
                    onClick={() => linkMutation.mutate(u.id)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Link
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </FormDrawer>

      <ConfirmDialog
        open={farmerStatusConfirm}
        title={farmer.isActive ? `Deactivate ${farmer.fullName}?` : `Reactivate ${farmer.fullName}?`}
        description={
          farmer.isActive
            ? 'All historical field records are preserved, but new fields cannot be added while deactivated.'
            : 'This farmer profile will become active again.'
        }
        confirmLabel={farmer.isActive ? 'Deactivate' : 'Reactivate'}
        tone={farmer.isActive ? 'danger' : 'brand'}
        showReason={farmer.isActive}
        isPending={farmerStatusMutation.isPending}
        onConfirm={(reason) => farmerStatusMutation.mutate(reason)}
        onClose={() => setFarmerStatusConfirm(false)}
      />

      <ConfirmDialog
        open={unlinkDialogOpen}
        title="Unlink Login Account?"
        description="Both the farmer profile and the user login account will be preserved, but the login will no longer see this farmer's fields."
        confirmLabel="Unlink"
        tone="danger"
        requireReason
        reasonPlaceholder="e.g. Linked to wrong family member"
        isPending={unlinkMutation.isPending}
        onConfirm={(reason) => unlinkMutation.mutate(reason)}
        onClose={() => setUnlinkDialogOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(fieldStatusTarget)}
        title={
          fieldStatusTarget?.isActive
            ? `Deactivate ${fieldStatusTarget.fieldName}?`
            : `Reactivate ${fieldStatusTarget?.fieldName}?`
        }
        description={
          fieldStatusTarget?.isActive
            ? 'This field record will be preserved for history and excluded from active totals.'
            : 'This field will become active again.'
        }
        confirmLabel={fieldStatusTarget?.isActive ? 'Deactivate' : 'Reactivate'}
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
