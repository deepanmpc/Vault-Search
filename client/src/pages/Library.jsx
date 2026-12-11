// Library is a placeholder until step 8.
import { EmptyState } from '../components/EmptyState.jsx';

export default function Library() {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Vault</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
        Library
      </h1>
      <p className="mt-3 max-w-xl text-neutral-600">
        Every saved document, note and image will live here, with filters and a live status badge.
      </p>

      <div className="mt-8">
        <EmptyState
          icon="▤"
          title="Library arrives in step 8"
          description="Upload, filter and open assets from this page next."
        />
      </div>
    </div>
  );
}
