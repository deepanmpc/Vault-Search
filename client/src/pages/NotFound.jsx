// Unknown URL: a short message and a safe way back.
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';

export default function NotFound() {
  const { user } = useAuth();

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-accent-700">404</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-neutral-900">
          This page does not exist
        </h1>
        <p className="mt-2 text-neutral-600">The link may be old, or the address has a typo.</p>
        <Link to={user ? '/' : '/login'} className="btn-primary mt-6">
          {user ? 'Back to search' : 'Go to sign in'}
        </Link>
      </div>
    </div>
  );
}
