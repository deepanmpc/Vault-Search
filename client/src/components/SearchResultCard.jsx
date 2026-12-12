// One text result: icon, title, snippet with the query words marked, tags and why it matched.
import { Link } from 'react-router-dom';
import { formatRelative } from '../utils/format.js';
import { Highlight } from './Highlight.jsx';

const TYPE = {
  document: { label: 'Document', glyph: '▤' },
  note: { label: 'Note', glyph: '✎' },
  image: { label: 'Image', glyph: '▧' },
};

// Server source names become words a person can read.
const MATCH_LABEL = {
  'semantic-text': 'Meaning',
  'semantic-image': 'Image match',
  keyword: 'Keyword',
};

export function SearchResultCard({ result, query }) {
  const type = TYPE[result.type] ?? TYPE.document;
  const badgeLabels = (result.matchedBy ?? []).map((source) => MATCH_LABEL[source]).filter(Boolean);

  return (
    <article className="card p-4 transition hover:border-neutral-300 sm:p-5">
      <Link to={`/assets/${result.assetId}`} className="group block">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-neutral-100 text-neutral-500"
          >
            {type.glyph}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h3 className="min-w-0 break-words font-semibold text-neutral-900 group-hover:text-accent-700">
                {result.title}
              </h3>
              <span className="text-xs uppercase tracking-[0.1em] text-neutral-500">
                {type.label}
              </span>
            </div>

            {result.snippet && (
              <p className="mt-1.5 break-words text-sm leading-6 text-neutral-600">
                <Highlight text={result.snippet} query={query} />
              </p>
            )}
          </div>
        </div>
      </Link>

      <div className="mt-3 flex flex-wrap items-center gap-2 pl-0 sm:pl-12">
        {result.tags?.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Tags">
            {result.tags.map((tag) => (
              <li
                key={tag}
                className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600"
              >
                {tag}
              </li>
            ))}
          </ul>
        )}

        {badgeLabels.length > 0 && (
          <span className="flex flex-wrap gap-1" aria-label="Matched by">
            {badgeLabels.map((label) => (
              <span
                key={label}
                className="rounded-full border border-accent-200 bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-800"
              >
                {label}
              </span>
            ))}
          </span>
        )}

        <span className="text-xs text-neutral-500">{formatRelative(result.createdAt)}</span>

        <Link
          to={`/search?similar=${result.assetId}`}
          className="ml-auto rounded-lg px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
        >
          Find similar
        </Link>
      </div>
    </article>
  );
}
