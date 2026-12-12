// Login and Register: client validation, server error mapping, success path.
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import Login from '../pages/Login.jsx';
import Register from '../pages/Register.jsx';
import { makeAuth, renderApp } from './helpers/renderWithProviders.jsx';
import { apiError } from './helpers/mocks.js';

const adminUser = { id: 'u1', name: 'Ada', email: 'ada@acme.test', role: 'admin' };

function renderLogin(auth) {
  return renderApp(
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<p>Home page</p>} />
      <Route path="/library" element={<p>Library page</p>} />
    </Routes>,
    { auth, route: '/login' },
  );
}

describe('Login form', () => {
  it('shows a required message for an empty email and password', async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Email is required.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();
  });

  it('rejects a malformed email before any API call', async () => {
    const user = userEvent.setup();
    const auth = makeAuth();
    renderLogin(auth);
    await user.type(screen.getByLabelText(/^email$/i), 'not-an-email');
    await user.type(screen.getByLabelText(/^password$/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('shows the server message for a wrong password (401)', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({
      login: vi.fn(async () => {
        throw apiError({ message: 'Invalid email or password' });
      }),
    });
    renderLogin(auth);
    await user.type(screen.getByLabelText(/^email$/i), 'ada@acme.test');
    await user.type(screen.getByLabelText(/^password$/i), 'wrongpass1');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('maps field details from a 400 response onto the fields', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({
      login: vi.fn(async () => {
        throw apiError({
          status: 400,
          code: 'VALIDATION_ERROR',
          message: 'Invalid request data',
          details: [{ path: 'email', message: 'Invalid email' }],
        });
      }),
    });
    renderLogin(auth);
    await user.type(screen.getByLabelText(/^email$/i), 'ada@acme.test');
    await user.type(screen.getByLabelText(/^password$/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Invalid email')).toBeInTheDocument();
  });

  it('signs in and lands on the home page', async () => {
    const user = userEvent.setup();
    const login = vi.fn(async () => {});
    renderLogin(makeAuth({ login }));
    await user.type(screen.getByLabelText(/^email$/i), 'ada@acme.test');
    await user.type(screen.getByLabelText(/^password$/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(login).toHaveBeenCalledWith('ada@acme.test', 'secret123');
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  it('redirects away when a user is already signed in', async () => {
    renderLogin(makeAuth({ user: adminUser }));
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });
});

function renderRegister(auth) {
  return renderApp(
    <Routes>
      <Route path="/register" element={<Register />} />
      <Route path="/" element={<p>Home page</p>} />
    </Routes>,
    { auth, route: '/register' },
  );
}

describe('Register form', () => {
  async function fillValid(user) {
    await user.type(screen.getByLabelText(/organization name/i), 'Acme Corp');
    await user.type(screen.getByLabelText(/your name/i), 'Ada Lovelace');
    await user.type(screen.getByLabelText(/work email/i), 'ada@acme.test');
    await user.type(screen.getByLabelText(/^password$/i), 'secret123');
  }

  it('shows length and password rules on an empty submit', async () => {
    const user = userEvent.setup();
    renderRegister();
    await user.click(screen.getByRole('button', { name: /create workspace/i }));
    expect(await screen.findByText('Organization name is required.')).toBeInTheDocument();
    expect(screen.getByText('Your name is required.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();
  });

  it('rejects a short password and a password with no digit', async () => {
    const user = userEvent.setup();
    const auth = makeAuth();
    renderRegister(auth);
    await user.type(screen.getByLabelText(/organization name/i), 'Acme Corp');
    await user.type(screen.getByLabelText(/your name/i), 'Ada Lovelace');
    await user.type(screen.getByLabelText(/work email/i), 'ada@acme.test');
    await user.type(screen.getByLabelText(/^password$/i), 'short1');
    await user.click(screen.getByRole('button', { name: /create workspace/i }));
    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^password$/i));
    await user.type(screen.getByLabelText(/^password$/i), 'longpassword');
    await user.click(screen.getByRole('button', { name: /create workspace/i }));
    expect(await screen.findByText('Use at least one letter and one digit.')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('puts a 409 duplicate-email message on the email field', async () => {
    const user = userEvent.setup();
    const auth = makeAuth({
      register: vi.fn(async () => {
        throw apiError({
          status: 409,
          code: 'CONFLICT',
          message: 'A user with this email already exists',
        });
      }),
    });
    renderRegister(auth);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: /create workspace/i }));
    expect(await screen.findByText('A user with this email already exists')).toBeInTheDocument();
  });

  it('creates the workspace and lands on the home page', async () => {
    const user = userEvent.setup();
    const register = vi.fn(async () => {});
    renderRegister(makeAuth({ register }));
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: /create workspace/i }));
    expect(register).toHaveBeenCalledWith({
      orgName: 'Acme Corp',
      name: 'Ada Lovelace',
      email: 'ada@acme.test',
      password: 'secret123',
    });
    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });
});
