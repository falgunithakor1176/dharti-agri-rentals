import { Link } from 'react-router-dom';
import { KeyRound, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';

export default function HomePage() {
  const { user, hasPermission } = useAuth();

  const groupedPermissions = (user?.permissions || []).reduce((acc, code) => {
    const [moduleName] = code.split(':');
    if (!acc[moduleName]) acc[moduleName] = [];
    acc[moduleName].push(code);
    return acc;
  }, {});

  const moduleEntries = Object.entries(groupedPermissions).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Authenticated Session Active
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-brand-900">
              Welcome, {user?.fullName}
            </h1>
            <p className="mt-1 text-sm text-brand-900/70">
              Signed in as <span className="font-medium text-brand-900">{user?.phone}</span> ·
              Language preference:{' '}
              <span className="font-medium uppercase text-brand-900">
                {user?.preferredLanguage || 'en'}
              </span>
            </p>
          </div>

          {hasPermission('users:read') && (
            <Link
              to="/settings/users"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Manage Users &amp; Roles
            </Link>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-brand-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-brand-900">
            Active Role Permissions ({user?.permissions?.length || 0})
          </h2>
        </div>

        {moduleEntries.length === 0 ? (
          <p className="text-sm text-brand-900/60">
            No permissions are assigned to this account yet.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {moduleEntries.map(([mod, codes]) => (
              <div
                key={mod}
                className="rounded-xl border border-border-subtle bg-surface-muted/50 p-3.5"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-900/70">
                  {mod}
                </p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {codes.map((code) => (
                    <li
                      key={code}
                      className="rounded-md bg-white px-2 py-0.5 text-xs font-medium text-brand-900 ring-1 ring-border-subtle"
                    >
                      {code}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

