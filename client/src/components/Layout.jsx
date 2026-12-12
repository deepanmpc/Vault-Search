// App frame: brand, main navigation, user menu and a responsive mobile menu.
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { Brand } from './Brand.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Search', end: true },
  { to: '/library', label: 'Library', end: false },
];

function navClass({ isActive }) {
  return `rounded-lg px-3 py-2 text-sm font-medium transition ${
    isActive
      ? 'bg-neutral-100 text-neutral-900'
      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
  }`;
}

function initials(name) {
  return String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export function Layout() {
  const { user, organization, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  // A navigation should close the mobile panel.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  const links = isAdmin ? [...NAV_ITEMS, { to: '/team', label: 'Team', end: false }] : NAV_ITEMS;

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Brand />

          <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
            {links.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-neutral-200 bg-white p-1 pr-2 transition hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-neutral-900 text-xs font-semibold text-white">
                  {initials(user?.name)}
                </span>
                <span className="hidden max-w-[9rem] truncate text-sm font-medium text-neutral-800 sm:block">
                  {user?.name}
                </span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="m6 9 6 6 6-6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </summary>

              <div className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-neutral-200 bg-white p-2 shadow-card">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-medium text-neutral-900">{user?.name}</p>
                  <p className="truncate text-xs text-neutral-500">{user?.email}</p>
                  {organization?.name && (
                    <p className="mt-1 truncate text-xs text-neutral-500">{organization.name}</p>
                  )}
                  <span className="mt-2 inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium capitalize text-neutral-700">
                    {user?.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                >
                  Log out
                </button>
              </div>
            </details>

            <button
              type="button"
              className="btn-ghost p-2 md:hidden"
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileOpen((open) => !open)}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                {mobileOpen ? (
                  <path
                    d="m6 6 12 12M18 6 6 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : (
                  <path
                    d="M4 7h16M4 12h16M4 17h16"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}
              </svg>
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav
            id="mobile-navigation"
            aria-label="Mobile"
            className="border-t border-neutral-200 bg-white px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {links.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
                  {item.label}
                </NavLink>
              ))}
              <button type="button" onClick={handleLogout} className="btn-ghost justify-start">
                Log out
              </button>
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
        <Outlet />
      </main>
    </div>
  );
}
