import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { Layout } from './components/Layout.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { HouseholdFormPage } from './pages/HouseholdFormPage.jsx';
import { ResidentsPage } from './pages/ResidentsPage.jsx';
import { MasterlistsPage } from './pages/MasterlistsPage.jsx';
import { UsersPage } from './pages/UsersPage.jsx';
import { HelpPage } from './pages/HelpPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { MePage } from './pages/MePage.jsx';
import { RoundPage } from './pages/RoundPage.jsx';
import { RevisitPage } from './pages/RevisitPage.jsx';
import { PrintBlankPage } from './pages/PrintBlankPage.jsx';
import { PrintHouseholdPage, PrintVisitPage, PrintRoundZonePage } from './pages/PrintFilledPages.jsx';
import { RequestsPage } from './pages/RequestsPage.jsx';
import { RoundsPage } from './pages/RoundsPage.jsx';
import { AttentionPage } from './pages/AttentionPage.jsx';
import { UpdatePrompt } from './components/UpdatePrompt.jsx';
import { HouseholdsPage } from './pages/HouseholdsPage.jsx';
import { HouseholdDetailPage } from './pages/HouseholdDetailPage.jsx';
import { NotAvailablePage } from './pages/NotAvailablePage.jsx';
import DesignPage from './pages/design/DesignPage.jsx';
import { RoundScreen, HouseholdsScreen, ListsScreen, MeScreen } from './pages/design/PhoneScreens.jsx';

function ProtectedRoute({ children, allowedRoles }) {
  const { user, isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    return <Navigate to={user?.role === 'ADMIN' ? '/users' : '/'} replace />;
  }

  return children;
}

function HomeRedirect() {
  const { user, isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.role === 'ADMIN') return <Navigate to="/users" replace />;
  return <HomePage />;
}

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <UpdatePrompt />
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/print/household/blank" element={<ProtectedRoute allowedRoles={['BHW', 'ADMIN']}><PrintBlankPage /></ProtectedRoute>} />
            <Route path="/print/household/:uuid" element={<ProtectedRoute allowedRoles={['BHW']}><PrintHouseholdPage /></ProtectedRoute>} />
            <Route path="/print/visit/:uuid" element={<ProtectedRoute allowedRoles={['BHW']}><PrintVisitPage /></ProtectedRoute>} />
            <Route path="/print/round/:id/zone/:zone_id" element={<ProtectedRoute allowedRoles={['BHW']}><PrintRoundZonePage /></ProtectedRoute>} />
            {/* Design review pages (BUILD_PLAN.md 5.12). Sample data only. Remove before go-live. */}
            <Route path="/design" element={<DesignPage />} />
            <Route path="/design/round" element={<RoundScreen />} />
            <Route path="/design/households" element={<HouseholdsScreen />} />
            <Route path="/design/lists" element={<ListsScreen />} />
            <Route path="/design/me" element={<MeScreen />} />
            <Route element={<Layout />}>
              <Route
                path="/households/new"
                element={
                  <ProtectedRoute allowedRoles={['BHW']}>
                    <HouseholdFormPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/households" element={<ProtectedRoute allowedRoles={['BHW', 'ADMIN']}><HouseholdsPage /></ProtectedRoute>} />
              <Route path="/households/:id" element={<ProtectedRoute allowedRoles={['BHW', 'ADMIN']}><HouseholdDetailPage /></ProtectedRoute>} />
              <Route path="/help" element={<ProtectedRoute><HelpPage /></ProtectedRoute>} />
              <Route path="/me" element={<ProtectedRoute><MePage /></ProtectedRoute>} />
              <Route path="/round" element={<ProtectedRoute allowedRoles={['BHW']}><RoundPage /></ProtectedRoute>} />
              <Route path="/round/:uuid" element={<ProtectedRoute allowedRoles={['BHW']}><RevisitPage /></ProtectedRoute>} />
              <Route path="/requests" element={<ProtectedRoute allowedRoles={['BHW']}><RequestsPage /></ProtectedRoute>} />
              <Route path="/attention" element={<ProtectedRoute allowedRoles={['BHW']}><AttentionPage /></ProtectedRoute>} />
              <Route path="/rounds" element={<ProtectedRoute allowedRoles={['ADMIN']}><RoundsPage /></ProtectedRoute>} />
              <Route path="/devices" element={<ProtectedRoute allowedRoles={['ADMIN']}><NotAvailablePage title="Devices" /></ProtectedRoute>} />
              <Route path="/audit" element={<ProtectedRoute allowedRoles={['ADMIN']}><NotAvailablePage title="Audit" /></ProtectedRoute>} />
              <Route
                path="/residents"
                element={
                  <ProtectedRoute allowedRoles={['BHW', 'ADMIN']}>
                    <ResidentsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/masterlists"
                element={
                  <ProtectedRoute allowedRoles={['BHW', 'ADMIN']}>
                    <MasterlistsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN']}>
                    <UsersPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/" element={<HomeRedirect />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
export default App;
