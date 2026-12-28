import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/features/auth/LoginPage';
import RegisterPage from '@/features/auth/RegisterPage';
import ChangePasswordPage from '@/features/auth/ChangePasswordPage';
import ProtectedRoute, { FullPageLoader } from '@/features/auth/ProtectedRoute';
import AdminUsersPage from '@/features/auth/AdminUsersPage';
import CreateUserPage from '@/features/auth/CreateUserPage';
import AppShell from '@/components/layout/AppShell';
import HomePage from '@/pages/HomePage';
import NotFoundPage from '@/pages/NotFoundPage';

const VillagesPage = lazy(() => import('@/features/masterData/VillagesPage'));
const FarmersPage = lazy(() => import('@/features/masterData/FarmersPage'));
const FarmerFormPage = lazy(() => import('@/features/masterData/FarmerFormPage'));
const FarmerDetailsPage = lazy(() => import('@/features/masterData/FarmerDetailsPage'));
const MyFarmPage = lazy(() => import('@/features/masterData/MyFarmPage'));
const EquipmentPage = lazy(() => import('@/features/fleet/EquipmentPage'));
const ServicesRatesPage = lazy(() => import('@/features/fleet/ServicesRatesPage'));
const OperatorsPage = lazy(() => import('@/features/fleet/OperatorsPage'));
const BookingsPage = lazy(() => import('@/features/operations/BookingsPage'));
const JobsPage = lazy(() => import('@/features/operations/JobsPage'));
const FuelPage = lazy(() => import('@/features/fuel/FuelPage'));
const MaintenancePage = lazy(() => import('@/features/maintenance/MaintenancePage'));
const ToolsPage = lazy(() => import('@/features/tools/ToolsPage'));
const WagesPage = lazy(() => import('@/features/wages/WagesPage'));
const SubsidyFollowUpsPage = lazy(() => import('@/features/subsidy/SubsidyFollowUpsPage'));
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage'));
const BillingPage = lazy(() => import('@/features/operations/BillingPage'));
const BillingAdjustmentsPage = lazy(() => import('@/features/operations/BillingAdjustmentsPage'));
const InvoiceDocumentPage = lazy(() => import('@/features/operations/InvoiceDocumentPage'));
const ReceiptDocumentPage = lazy(() => import('@/features/operations/ReceiptDocumentPage'));
const BookServicePage = lazy(() => import('@/features/farmerPortal/BookServicePage'));
const NotificationsPage = lazy(() => import('@/features/farmerPortal/NotificationsPage'));
const SupportPage = lazy(() => import('@/features/farmerPortal/SupportPage'));
const ProfilePage = lazy(() => import('@/features/farmerPortal/ProfilePage'));

export default function App() {
  return (
    <Suspense fallback={<FullPageLoader />}>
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
          <Route
            path="/book-service"
            element={
              <ProtectedRoute allowedRoles={['FARMER']}>
                <BookServicePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/notifications"
            element={
              <ProtectedRoute allowedRoles={['FARMER']}>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/support"
            element={
              <ProtectedRoute allowedRoles={['FARMER']}>
                <SupportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute allowedRoles={['FARMER']}>
                <ProfilePage />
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
            path="/fuel"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'OPERATOR']}>
                <FuelPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/maintenance"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC']}>
                <MaintenancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/tools"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER']}>
                <ToolsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/wages"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'OPERATOR']}>
                <WagesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/subsidy"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <SubsidyFollowUpsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF']}>
                <ReportsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing/adjustments"
            element={
              <ProtectedRoute allowedRoles={['OWNER', 'MANAGER', 'STAFF', 'FARMER']}>
                <BillingAdjustmentsPage />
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
    </Suspense>
  );
}
