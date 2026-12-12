// Admin page: list members, add one, remove one after a confirm step.
import { useCallback, useEffect, useState } from 'react';
import * as authApi from '../api/auth.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { FormField } from '../components/FormField.jsx';
import { Spinner } from '../components/Spinner.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { mapServerErrors, validateMember } from '../utils/validation.js';

const EMPTY_MEMBER = { name: '', email: '', password: '', role: 'member' };

function initials(name) {
  return String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export default function Team() {
  const { user } = useAuth();
  const toast = useToast();

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [form, setForm] = useState(EMPTY_MEMBER);
  const [formErrors, setFormErrors] = useState({});
  const [adding, setAdding] = useState(false);

  const [target, setTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setMembers(await authApi.listTeam());
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleAdd(event) {
    event.preventDefault();
    const nextErrors = validateMember(form);
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setAdding(true);
    try {
      const created = await authApi.createMember({
        ...form,
        name: form.name.trim(),
        email: form.email.trim(),
      });
      setMembers((current) => [...current, created]);
      setForm(EMPTY_MEMBER);
      toast.success(`${created.name} was added to the team.`);
    } catch (error) {
      const fieldErrors = mapServerErrors(error);
      if (Object.keys(fieldErrors).length > 0) setFormErrors(fieldErrors);
      else if (error.status === 409) {
        setFormErrors((current) => ({ ...current, email: error.message }));
      } else toast.error(error.message);
    } finally {
      setAdding(false);
    }
  }

  async function handleDelete() {
    if (!target) return;
    setDeleting(true);
    try {
      await authApi.deleteMember(target.id);
      setMembers((current) => current.filter((member) => member.id !== target.id));
      toast.success(`${target.name} was removed.`);
      setTarget(null);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">
            Admin
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">Team</h1>
          <p className="mt-2 text-neutral-600">
            Everyone here shares one vault. Only admins can add or remove people.
          </p>
        </div>
        <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm text-neutral-600">
          {members.length} {members.length === 1 ? 'member' : 'members'}
        </span>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-start">
        <section aria-labelledby="member-list-title" className="card overflow-hidden">
          <div className="border-b border-neutral-200 px-5 py-4">
            <h2 id="member-list-title" className="font-semibold text-neutral-900">
              Members
            </h2>
          </div>

          {loading && (
            <div className="flex items-center justify-center gap-3 px-5 py-14 text-sm text-neutral-600">
              <Spinner label="Loading team" />
              Loading team…
            </div>
          )}

          {!loading && loadError && (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-red-600">{loadError}</p>
              <button type="button" className="btn-secondary mt-4" onClick={loadMembers}>
                Try again
              </button>
            </div>
          )}

          {!loading && !loadError && members.length === 0 && (
            <div className="px-5 py-10">
              <EmptyState
                icon="◍"
                title="No members yet"
                description="Add the first teammate with the form on the right."
              />
            </div>
          )}

          {!loading && !loadError && members.length > 0 && (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-neutral-200 text-sm">
                <thead className="bg-neutral-50 text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th scope="col" className="px-5 py-3">
                      Person
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Role
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Added
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {members.map((member) => (
                    <tr key={member.id} className="hover:bg-neutral-50/70">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-700">
                            {initials(member.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-neutral-900">{member.name}</p>
                            <p className="truncate text-xs text-neutral-500">{member.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                            member.role === 'admin'
                              ? 'bg-accent-100 text-accent-800'
                              : 'bg-neutral-100 text-neutral-700'
                          }`}
                        >
                          {member.role}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-neutral-600">
                        {formatDate(member.createdAt)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {member.id !== user?.id && (
                          <button
                            type="button"
                            className="rounded-lg px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50"
                            onClick={() => setTarget(member)}
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="add-member-title" className="card p-5 sm:p-6">
          <h2 id="add-member-title" className="font-semibold text-neutral-900">
            Add a member
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            They can sign in immediately with the password you set.
          </p>

          <form className="mt-5 space-y-4" onSubmit={handleAdd} noValidate>
            <FormField
              id="member-name"
              name="name"
              label="Full name"
              autoComplete="off"
              value={form.name}
              onChange={handleChange}
              error={formErrors.name}
              required
            />

            <FormField
              id="member-email"
              name="email"
              label="Email"
              type="email"
              autoComplete="off"
              value={form.email}
              onChange={handleChange}
              error={formErrors.email}
              required
            />

            <FormField
              id="member-password"
              name="password"
              label="Temporary password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={handleChange}
              error={formErrors.password}
              hint="At least 8 characters, with one letter and one digit."
              required
            />

            <FormField
              as="select"
              id="member-role"
              name="role"
              label="Role"
              value={form.role}
              onChange={handleChange}
              error={formErrors.role}
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </FormField>

            <button type="submit" className="btn-primary w-full" disabled={adding}>
              {adding ? (
                <>
                  <Spinner size="sm" tone="onDark" label="Adding member" />
                  Adding…
                </>
              ) : (
                'Add member'
              )}
            </button>
          </form>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(target)}
        title="Remove this member?"
        description={
          target
            ? `${target.name} will lose access to this vault immediately. Their uploaded files stay.`
            : ''
        }
        confirmLabel="Remove member"
        pending={deleting}
        onConfirm={handleDelete}
        onCancel={() => {
          if (!deleting) setTarget(null);
        }}
      />
    </div>
  );
}
