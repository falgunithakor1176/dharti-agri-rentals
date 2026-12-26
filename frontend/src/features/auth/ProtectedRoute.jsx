import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from './authContext';
import ForbiddenPage from '@/pages/ForbiddenPage';

export function FullPageLoader({ label = 'Checking session...' }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-canvas px-4 text-brand-900/70">
      <Loader2 className="h-7 w-7 animate-spin text-brand-600" aria-hidden="true" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export default function ProtectedRoute({
  requiredPermission = null,
  allowedRoles = null,
  allowPasswordChangePending = false,
  children = null,
}) {
  const { user, isAuthenticated, isBootstrapping, hasPermission, hasRole } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return <FullPageLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user?.mustChangePassword && !allowPasswordChangePending) {
    return <Navigate to="/change-password" replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.some((r) => hasRole(r))) {
    return <ForbiddenPage missingPermission={`Role: ${allowedRoles.join(' / ')}`} />;
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return <ForbiddenPage missingPermission={requiredPermission} />;
  }

  return children || <Outlet />;
}
