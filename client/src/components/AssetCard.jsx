// One asset card (grid) or row (list): preview, title, tags, status and date.
import { Link } from 'react-router-dom';
import { useAuthedObjectUrl } from '../hooks/useAuthedObjectUrl.js';
import { formatDate } from '../utils/format.js';
import { StatusBadge } from './StatusBadge.jsx';

const TYPE_LABEL = { document: 'Document', image: 'Image', note: 'Note' };
const TYPE_GLYPH = { document: '▤', note: '✎', image: '▧' };

function Thumb({ asset }) {
  const { objectUrl, loading } = useAuthedObjectUrl(asset.thumbnailUrl);

  if (asset.type !== 'image') {
    return (
      <span
        aria-hidden="true"
        className="grid h-full w-full place-items-center bg-neutral-100 text-2xl text-neutral-400"
      >
        {TYPE_GLYPH[asset.type] ?? '▤'}
      </span>
    );
  }

  return (
    <span className="grid h-full w-full place-items-center overflow-hidden bg-neutral-100">
      {objectUrl ? (
        <img src={objectUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className={`text-2xl text-neutral-400 ${loading ? 'animate-pulse' : ''}`}
        >
          ▧
        </span>
      )}
    </span>
  );
}

function Meta({ asset }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 truncate font-medium text-neutral-900" title={asset.title}>
          {asset.title}
        </p>
        <StatusBadge status={asset.status} />
      </div>

      <p className="mt-1 text-xs text-neutral-500">
        {TYPE_LABEL[asset.type] ?? asset.type} · {formatDate(asset.createdAt)}
        {asset.chunkCount > 0
          ? ` · ${asset.chunkCount} ${asset.chunkCount === 1 ? 'chunk' : 'chunks'}`
          : ''}
      </p>

      {asset.tags?.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1" aria-label="Tags">
          {asset.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AssetCard({ asset, view = 'grid', onDelete }) {
  const deleteButton = onDelete && (
    <button
      type="button"
      onClick={() => onDelete(asset)}
      className={`rounded-lg bg-white/90 px-2 py-1 text-xs font-medium text-red-600 shadow-sm transition hover:bg-red-50 ${
        view === 'grid' ? 'absolute right-2 top-2 z-10' : 'shrink-0'
      }`}
      aria-label={`Delete ${asset.title}`}
    >
      Delete
    </button>
  );

  if (view === 'list') {
    return (
      <article className="card flex items-center gap-3 p-3">
        <Link to={`/assets/${asset.id}`} className="flex min-w-0 flex-1 items-center gap-3">
          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl">
            <Thumb asset={asset} />
          </span>
          <Meta asset={asset} />
        </Link>
        {deleteButton}
      </article>
    );
  }

  return (
    <article className="card relative overflow-hidden">
      <Link to={`/assets/${asset.id}`} className="block">
        <span className="block aspect-[16/10] w-full border-b border-neutral-100">
          <Thumb asset={asset} />
        </span>
        <span className="block p-4">
          <Meta asset={asset} />
        </span>
      </Link>
      {deleteButton}
    </article>
  );
}
