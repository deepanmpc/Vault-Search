// Route guards: signed-out users go to login, members cannot open Team.
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { AdminRoute } from '../components/AdminRoute.jsx';
import { ProtectedRoute } from '../components/ProtectedRoute.jsx';
import { makeAuth, renderApp } from './helpers/renderWithProviders.jsx';

function renderGuarded(auth, route) {
  return renderApp(
    <Routes>
      <Route path="/login" element={<p>Login page</p>} />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<p>Home page</p>} />
        <Route element={<AdminRoute />}>
          <Route path="/team" element={<p>Team page</p>} />
        </Route>
      </Route>
    </Routes>,
    { auth, route },
  );
}

describe('ProtectedRoute', () => {
  it('shows a spinner while the session is being restored', async () => {
    renderGuarded(makeAuth({ loading: true }), '/');
    expect(await screen.findByText(/restoring your session/i)).toBeInTheDocument();
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
  });

  it('redirects a signed-out user to the login page', async () => {
    renderGuarded(makeAuth(), '/');
    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  it('keeps a signed-in user on the page', async () => {
    renderGuarded(makeAuth({ user: { id: 'u1', name: 'Ada', role: 'member' } }), '/');
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });
});

describe('AdminRoute', () => {
  it('sends a member away from the Team page', async () => {
    renderGuarded(
      makeAuth({ user: { id: 'u1', name: 'Moe', role: 'member' }, isAdmin: false }),
      '/team',
    );
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.queryByText('Team page')).not.toBeInTheDocument();
  });

  it('lets an admin open the Team page', async () => {
    renderGuarded(
      makeAuth({ user: { id: 'u1', name: 'Ada', role: 'admin' }, isAdmin: true }),
      '/team',
    );
    expect(await screen.findByText('Team page')).toBeInTheDocument();
  });
});
