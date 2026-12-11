// Shared frame for login and register: brand, promise, and one focused card.
import { Brand } from './Brand.jsx';

export function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="min-h-screen bg-neutral-50">
      <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-4 py-10 lg:grid-cols-2 lg:gap-16">
        <section className="hidden lg:block">
          <Brand />
          <h1 className="mt-12 max-w-md text-4xl font-semibold leading-tight tracking-tight text-neutral-900">
            Find anything your team saved, in the words you remember.
          </h1>
          <p className="mt-4 max-w-md text-neutral-600">
            Documents, notes and images in one vault. Search by meaning, not by filename.
          </p>

          <ul className="mt-10 space-y-5 text-sm text-neutral-700">
            {[
              ['Search by meaning', 'Ask for “invoice payment terms” and get the right file.'],
              ['Find images by description', '“Red circular logo” works without tags.'],
              ['Your team, one workspace', 'Every search stays inside your organization.'],
            ].map(([heading, copy], index) => (
              <li key={heading} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent-100 text-xs font-semibold text-accent-800">
                  {index + 1}
                </span>
                <div>
                  <p className="font-medium text-neutral-900">{heading}</p>
                  <p className="text-neutral-600">{copy}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="w-full max-w-md justify-self-center lg:justify-self-end">
          <div className="mb-8 lg:hidden">
            <Brand />
          </div>

          <div className="card p-6 sm:p-8">
            <h2 className="text-2xl font-semibold tracking-tight text-neutral-900">{title}</h2>
            <p className="mt-1.5 text-sm text-neutral-600">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>

          {footer && <div className="mt-6 text-center text-sm text-neutral-600">{footer}</div>}
        </section>
      </div>
    </div>
  );
}
