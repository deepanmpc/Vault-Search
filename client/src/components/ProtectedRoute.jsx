// Blocks private routes until the session is known, and remembers the intended path.
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { Spinner } from './Spinner.jsx';

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();

  // A stored token is still being checked; redirecting now would be a false alarm.
  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner label="Restoring your session" size="lg" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
