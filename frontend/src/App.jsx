import { Route, Routes } from 'react-router-dom';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/features/auth/LoginPage';
import RegisterPage from '@/features/auth/RegisterPage';
import ChangePasswordPage from '@/features/auth/ChangePasswordPage';
import ProtectedRoute from '@/features/auth/ProtectedRoute';
import AdminUsersPage from '@/features/auth/AdminUsersPage';
import CreateUserPage from '@/features/auth/CreateUserPage';
import AppShell from '@/components/layout/AppShell';
import HomePage from '@/pages/HomePage';
import NotFoundPage from '@/pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Mandatory password change route for employees on temp password */}
      <Route
        path="/change-password"
        element={
          <ProtectedRoute allowPasswordChangePending>
            <ChangePasswordPage />
          </ProtectedRoute>
        }
      />

      {/* Authenticated shell */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/workspace" element={<HomePage />} />
          <Route
            path="/settings/users"
            element={
              <ProtectedRoute requiredPermission="users:read">
                <AdminUsersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings/users/new"
            element={
              <ProtectedRoute requiredPermission="users:manage">
                <CreateUserPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}

