// Image results as a grid. Thumbnails are protected, so each tile fetches a blob URL.
import { Link } from 'react-router-dom';
import { useAuthedObjectUrl } from '../hooks/useAuthedObjectUrl.js';

function Tile({ result }) {
  const { objectUrl, loading } = useAuthedObjectUrl(result.thumbnailUrl);

  return (
    <article className="card overflow-hidden">
      <Link to={`/assets/${result.assetId}`} className="group block">
        <span className="block aspect-[4/3] w-full border-b border-neutral-100 bg-neutral-100">
          {objectUrl ? (
            <img
              src={objectUrl}
              alt={result.title}
              className="h-full w-full object-cover transition group-hover:opacity-95"
            />
          ) : (
            <span
              aria-hidden="true"
              className={`grid h-full w-full place-items-center text-2xl text-neutral-400 ${
                loading ? 'animate-pulse' : ''
              }`}
            >
              ▧
            </span>
          )}
        </span>

        <span className="block px-3 pb-1 pt-3">
          <span className="block truncate text-sm font-semibold text-neutral-900 group-hover:text-accent-700">
            {result.title}
          </span>
          {result.snippet && (
            <span className="mt-1 block text-xs leading-5 text-neutral-600">
              {result.snippet.length > 90
                ? `${result.snippet.slice(0, 90).trim()}…`
                : result.snippet}
            </span>
          )}
        </span>
      </Link>

      <div className="px-3 pb-2 pt-1">
        <Link
          to={`/search?similar=${result.assetId}`}
          className="rounded-lg px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
        >
          Find similar
        </Link>
      </div>
    </article>
  );
}

export function ImageResultGrid({ items }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Image results">
      {items.map((result) => (
        <li key={result.assetId}>
          <Tile result={result} />
        </li>
      ))}
    </ul>
  );
}
