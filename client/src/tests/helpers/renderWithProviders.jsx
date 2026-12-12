// Test wrapper: MemoryRouter plus real providers, with overridable auth and
// API mocks. Components under test keep their real context wiring.
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../../context/authContext.js';
import { ToastProvider } from '../../context/ToastContext.jsx';

export const TOAST_NOOP = { success: () => {}, error: () => {}, info: () => {} };

export function makeAuth(overrides = {}) {
  return {
    user: null,
    organization: null,
    token: null,
    loading: false,
    isAdmin: false,
    login: vi.fn(async () => {}),
    register: vi.fn(async () => {}),
    logout: vi.fn(),
    ...overrides,
  };
}

export function renderApp(ui, { auth, route = '/' } = {}) {
  const authValue = auth ?? makeAuth();
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthContext.Provider value={authValue}>
        <ToastProvider>{ui}</ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}
