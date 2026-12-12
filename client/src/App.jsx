// Routes and providers. Public auth pages sit outside the protected shell.
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AdminRoute } from './components/AdminRoute.jsx';
import { Layout } from './components/Layout.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import AssetDetail from './pages/AssetDetail.jsx';
import Library from './pages/Library.jsx';
import Login from './pages/Login.jsx';
import NotFound from './pages/NotFound.jsx';
import Register from './pages/Register.jsx';
import Search from './pages/Search.jsx';
import Team from './pages/Team.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route index element={<Search />} />
                {/* /search keeps find-similar links shareable, not tied to the index route. */}
                <Route path="search" element={<Search />} />
                <Route path="library" element={<Library />} />
                <Route path="assets/:id" element={<AssetDetail />} />
                <Route element={<AdminRoute />}>
                  <Route path="team" element={<Team />} />
                </Route>
              </Route>
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
