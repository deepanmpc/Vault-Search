// The product mark, used in the header and on the auth pages.
import { Link } from 'react-router-dom';

export function Brand() {
  return (
    <Link
      to="/"
      aria-label="VaultSearch home"
      className="inline-flex items-center gap-2.5 rounded-lg"
    >
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-neutral-900 text-white shadow-sm">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="4"
            y="3.5"
            width="16"
            height="17"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="11" cy="11" r="3" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="m13.4 13.4 2.4 2.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span className="text-lg font-semibold tracking-tight text-neutral-900">VaultSearch</span>
    </Link>
  );
}
