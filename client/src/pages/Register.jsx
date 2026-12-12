// First-run form: one call creates the organization and its first admin.
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthShell } from '../components/AuthShell.jsx';
import { FormField } from '../components/FormField.jsx';
import { Spinner } from '../components/Spinner.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { mapServerErrors, validateRegister } from '../utils/validation.js';

const EMPTY = { orgName: '', name: '', email: '', password: '' };

export default function Register() {
  const { register, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to="/" replace />;

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFormError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateRegister(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    setFormError(null);
    try {
      await register({
        orgName: values.orgName.trim(),
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
      });
      navigate('/', { replace: true });
    } catch (error) {
      const fieldErrors = mapServerErrors(error);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else if (error.status === 409) setErrors((current) => ({ ...current, email: error.message }));
      else if (error.status === 400) setFormError(error.message);
      else toast.error(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="You will be the first admin of this organization."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="link">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {formError}
          </p>
        )}

        <FormField
          id="orgName"
          name="orgName"
          label="Organization name"
          autoComplete="organization"
          placeholder="Acme Corp"
          value={values.orgName}
          onChange={handleChange}
          error={errors.orgName}
          required
        />

        <FormField
          id="name"
          name="name"
          label="Your name"
          autoComplete="name"
          placeholder="Ada Lovelace"
          value={values.name}
          onChange={handleChange}
          error={errors.name}
          required
        />

        <FormField
          id="email"
          name="email"
          label="Work email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={values.email}
          onChange={handleChange}
          error={errors.email}
          required
        />

        <FormField
          id="password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={handleChange}
          error={errors.password}
          hint="At least 8 characters, with one letter and one digit."
          required
        />

        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {pending ? (
            <>
              <Spinner size="sm" tone="onDark" label="Creating workspace" />
              Creating workspace…
            </>
          ) : (
            'Create workspace'
          )}
        </button>
      </form>
    </AuthShell>
  );
}
