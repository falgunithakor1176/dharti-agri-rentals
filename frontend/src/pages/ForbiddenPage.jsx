import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

export default function ForbiddenPage({ missingPermission = null }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-harvest-100 text-harvest-600 ring-1 ring-amber-200">
        <ShieldAlert className="h-7 w-7" aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-2xl font-semibold text-brand-900">Access denied</h1>
      <p className="mt-2 max-w-md text-sm text-brand-900/70">
        Your current role does not have permission to open this page.
        {missingPermission ? ` Required permission: ${missingPermission}.` : ''}
      </p>
      <Link
        to="/workspace"
        className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
      >
        Back to workspace
      </Link>
    </div>
  );
}

