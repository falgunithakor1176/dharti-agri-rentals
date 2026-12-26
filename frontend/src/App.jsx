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
import VillagesPage from '@/features/masterData/VillagesPage';
import FarmersPage from '@/features/masterData/FarmersPage';
import FarmerFormPage from '@/features/masterData/FarmerFormPage';
import FarmerDetailsPage from '@/features/masterData/FarmerDetailsPage';
import MyFarmPage from '@/features/masterData/MyFarmPage';
import EquipmentPage from '@/features/fleet/EquipmentPage';
import ServicesRatesPage from '@/features/fleet/ServicesRatesPage';
import OperatorsPage from '@/features/fleet/OperatorsPage';
import BookingsPage from '@/features/operations/BookingsPage';
import JobsPage from '@/features/operations/JobsPage';
import BillingPage from '@/features/operations/BillingPage';
import InvoiceDocumentPage from '@/features/operations/InvoiceDocumentPage';
import ReceiptDocumentPage from '@/features/operations/ReceiptDocumentPage';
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

          {/* Module 02A — Villages, Farmers & Fields */}
          <Route
            path="/villages"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <VillagesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/farmers"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <FarmersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/farmers/new"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <FarmerFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/farmers/:id"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <FarmerDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-farm"
            element={
              <ProtectedRoute allowedRoles={['FARMER']}>
                <MyFarmPage />
              </ProtectedRoute>
            }
          />

          {/* Module 02B & 02C — Fleet, Services/Rates & Operators */}
          <Route
            path="/equipment"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'MECHANIC']}>
                <EquipmentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/services"
            element={
              <ProtectedRoute requiredPermission="rates:read">
                <ServicesRatesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/operators"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <OperatorsPage />
              </ProtectedRoute>
            }
          />

          {/* Modules 03, 04 & 05 — Bookings, Field Jobs & Billing */}
          <Route
            path="/bookings"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER', 'OPERATOR']}>
                <BookingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'FARMER']}>
                <JobsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER']}>
                <BillingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing/invoices/:id"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER']}>
                <InvoiceDocumentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing/payments/:id"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER']}>
                <ReceiptDocumentPage />
              </ProtectedRoute>
            }
          />

          {/* Module 01 — Users & Access */}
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
