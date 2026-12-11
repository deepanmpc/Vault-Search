// Search is a placeholder until step 9. The page keeps the shell honest.
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/EmptyState.jsx';

export default function Search() {
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Finding</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
        Search the way you remember
      </h1>
      <p className="mt-3 max-w-xl text-neutral-600">
        Type a half-memory. VaultSearch will look at documents, notes and images by meaning, then
        mix in exact keywords.
      </p>

      <div className="mt-8">
        <EmptyState
          icon="⌕"
          title="Search arrives in step 9"
          description="The API is ready. This screen will get the search box, filters and result cards next."
          action={
            <Link to="/library" className="btn-secondary">
              Browse the library
            </Link>
          }
        />
      </div>
    </div>
  );
}
