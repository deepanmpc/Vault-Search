// Search: the URL is the source of truth, so a search is shareable and survives a refresh.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as assetsApi from '../api/assets.js';
import * as searchApi from '../api/search.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { ImageResultGrid } from '../components/ImageResultGrid.jsx';
import { SearchResultCard } from '../components/SearchResultCard.jsx';
import { Spinner } from '../components/Spinner.jsx';
import { useDebounce } from '../hooks/useDebounce.js';

const LIMIT = 20;

const TYPE_CHIPS = [
  { value: '', label: 'All' },
  { value: 'document', label: 'Documents' },
  { value: 'note', label: 'Notes' },
  { value: 'image', label: 'Images' },
];

const EXAMPLE_QUERIES = [
  'invoice payment terms',
  'how long are backups kept',
  'remote work policy',
  'red circular logo',
];

function parseTags(value) {
  return String(value ?? '')
    .split(',')
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);
}

// Consecutive images share one grid, every other result is its own card. This keeps
// the server's ranking order instead of grouping all results by type.
function toBlocks(items) {
  const blocks = [];
  let grid = null;

  for (const item of items) {
    if (item.type === 'image') {
      if (!grid) {
        grid = { kind: 'images', items: [] };
        blocks.push(grid);
      }
      grid.items.push(item);
    } else {
      grid = null;
      blocks.push({ kind: 'card', item });
    }
  }
  return blocks;
}

function SkeletonList() {
  return (
    <div className="mt-5 space-y-3" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="card space-y-3 p-5">
          <div className="h-4 w-1/3 animate-pulse rounded bg-neutral-100" />
          <div className="h-3 w-full animate-pulse rounded bg-neutral-100" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

function ResultCount({ total, tookMs }) {
  return (
    <p role="status" className="text-sm text-neutral-600">
      <span className="font-medium text-neutral-900">{total}</span>{' '}
      {total === 1 ? 'result' : 'results'} in {tookMs} ms
    </p>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();

  const q = params.get('q') ?? '';
  const type = params.get('type') ?? '';
  const tagParam = params.get('tags') ?? '';
  const similarId = params.get('similar') ?? '';
  const tags = useMemo(() => parseTags(tagParam), [tagParam]);

  const [term, setTerm] = useState(q);
  const [tagDraft, setTagDraft] = useState(tagParam);
  const debouncedTerm = useDebounce(term, 350);
  const debouncedTag = useDebounce(tagDraft, 350);

  const [state, setState] = useState({
    status: 'idle',
    items: [],
    total: 0,
    tookMs: 0,
    error: null,
  });
  const [seed, setSeed] = useState({ title: '', missing: false });
  const [stats, setStats] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const inputRef = useRef(null);
  const requestRef = useRef(0);
  // Remembers the value this page put in the URL, so its echo does not rewrite the box.
  const pushedRef = useRef({ q, tags: tagParam });
  // A debounce that is still counting must not undo a URL change from a link.
  const settled = debouncedTerm === term.trim() && debouncedTag === tagDraft.trim().toLowerCase();

  const updateParams = (changes) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  // The URL values at the latest render, for the pusher below to compare against.
  const urlRef = useRef({ q, tags: tagParam });
  useEffect(() => {
    urlRef.current = { q, tags: tagParam };
  }, [q, tagParam]);

  // A typed query or tag reaches the URL only after the debounce has settled.
  // It runs on a debounce change alone, so a link that changes the URL cannot be
  // undone by a debounce that is still counting.
  useEffect(() => {
    if (!settled) return;

    const nextQ = debouncedTerm.trim();
    const nextTag = debouncedTag.trim().toLowerCase();
    if (nextQ === urlRef.current.q && nextTag === urlRef.current.tags) return;

    pushedRef.current = { q: nextQ, tags: nextTag };
    updateParams({
      q: nextQ,
      tags: nextTag,
      // Typing a new query leaves find-similar mode.
      ...(nextQ ? { similar: '' } : {}),
    });
    // updateParams is recreated every render; the debounced values are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, debouncedTerm, debouncedTag]);

  // Back, forward, a refresh or a find-similar link changes the URL; the inputs follow it.
  useEffect(() => {
    const pushed = pushedRef.current;
    if (pushed.q === q && pushed.tags === tagParam) return;

    pushedRef.current = { q, tags: tagParam };
    setTerm(q);
    setTagDraft(tagParam);
  }, [q, tagParam]);

  useEffect(() => {
    let cancelled = false;
    assetsApi
      .stats()
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch(() => {
        // Counts only feed the empty-vault hint; a failure must not block search.
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!similarId && !q) {
      setState({ status: 'idle', items: [], total: 0, tookMs: 0, error: null });
      setSeed({ title: '', missing: false });
      return;
    }

    const requestId = ++requestRef.current;
    setState((current) => ({ ...current, status: 'loading', error: null }));

    const run = similarId
      ? Promise.all([
          searchApi.similar(similarId, LIMIT),
          // The banner needs the seed title; a deleted seed must not hide the results.
          assetsApi.get(similarId).catch(() => null),
        ]).then(([data, asset]) => ({ ...data, seedAsset: asset }))
      : searchApi.search({ q, type, tags, limit: LIMIT });

    run
      .then((data) => {
        if (requestId !== requestRef.current) return;
        const items = data.results ?? [];
        setState({
          status: 'success',
          items,
          total: data.total ?? items.length,
          tookMs: data.tookMs ?? 0,
          error: null,
        });

        if (similarId) {
          setSeed({ title: data.seedAsset?.title ?? '', missing: !data.seedAsset });
        }
      })
      .catch((error) => {
        // An aborted request is the expected answer to faster typing.
        if (requestId !== requestRef.current || searchApi.isCancel(error)) return;
        setState({ status: 'error', items: [], total: 0, tookMs: 0, error: error.message });
      });
  }, [q, type, tags, similarId, reloadKey]);

  // "/" jumps to the search box, but never steals a slash from a text field.
  useEffect(() => {
    function handleShortcut(event) {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  function clearAll() {
    setTerm('');
    setTagDraft('');
    pushedRef.current = { q: '', tags: '' };
    updateParams({ q: '', tags: '', similar: '' });
  }

  function handleSearchKeyDown(event) {
    if (event.key !== 'Escape') return;

    // First Escape clears the query; a second one leaves find-similar mode.
    if (term || tagDraft) {
      setTerm('');
      setTagDraft('');
      pushedRef.current = { q: '', tags: '' };
      updateParams({ q: '', tags: '' });
    } else if (similarId) {
      updateParams({ similar: '' });
    }
  }

  function runExample(text) {
    setTerm(text);
    pushedRef.current = { q: text, tags: tagParam };
    updateParams({ q: text, similar: '' });
    inputRef.current?.focus();
  }

  const blocks = useMemo(() => toBlocks(state.items), [state.items]);
  const hasQuery = Boolean(q || similarId);
  const filtered = Boolean(type || tags.length > 0);
  const noReadyAssets = stats?.total === 0;
  const noneReadyYet = stats && stats.total > 0 && stats.byStatus?.ready === 0;

  return (
    <div className="mx-auto max-w-4xl">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Finding</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
        Search the way you remember
      </h1>
      <p className="mt-3 max-w-xl text-neutral-600">
        Type a half-memory. VaultSearch looks at documents, notes and images by meaning, then mixes
        in exact keywords.
      </p>

      <div className="relative mt-6">
        <label htmlFor="search-input" className="sr-only">
          Search your vault
        </label>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
            <path d="m16.5 16.5 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </span>

        <input
          ref={inputRef}
          id="search-input"
          type="search"
          autoFocus
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={handleSearchKeyDown}
          placeholder="Try “invoice payment terms” or “red circular logo”"
          autoComplete="off"
          aria-describedby="search-hint"
          className="w-full rounded-2xl border border-neutral-300 bg-white py-3.5 pl-12 pr-24 text-base text-neutral-900 shadow-card placeholder:text-neutral-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-200 sm:pr-32"
        />

        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {term && (
            <button
              type="button"
              onClick={() => {
                setTerm('');
                inputRef.current?.focus();
              }}
              className="rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
              aria-label="Clear the search box"
            >
              ×
            </button>
          )}
          <kbd
            aria-hidden="true"
            className="hidden rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 text-xs text-neutral-500 sm:block"
          >
            /
          </kbd>
          {state.status === 'loading' ? (
            <Spinner size="sm" label="Searching" className="px-1" />
          ) : null}
        </div>
      </div>
      <p id="search-hint" className="mt-1.5 text-xs text-neutral-500">
        Press <kbd className="rounded border border-neutral-200 bg-white px-1">/</kbd> to focus and{' '}
        <kbd className="rounded border border-neutral-200 bg-white px-1">Esc</kbd> to clear.
      </p>

      {similarId ? (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-accent-200 bg-accent-50 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-accent-900">
            <span className="font-semibold">Similar to:</span>{' '}
            {seed.missing ? (
              'this asset is no longer available'
            ) : seed.title ? (
              <Link to={`/assets/${similarId}`} className="font-medium underline underline-offset-4">
                {seed.title}
              </Link>
            ) : (
              'loading…'
            )}
          </p>
          <button
            type="button"
            className="btn-secondary py-1.5"
            onClick={() => updateParams({ similar: '' })}
          >
            Clear
          </button>
        </div>
      ) : (
        <>
          <div
            className="mt-5 flex flex-wrap gap-2"
            role="group"
            aria-label="Filter by type"
          >
            {TYPE_CHIPS.map((chip) => {
              const active = type === chip.value;
              return (
                <button
                  key={chip.value || 'all'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateParams({ type: chip.value })}
                  className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="search-tag" className="sr-only">
              Filter by tag
            </label>
            <input
              id="search-tag"
              type="search"
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
              placeholder="Filter by tag"
              className="input w-full sm:w-48"
            />
            {(filtered || tagDraft) && (
              <button
                type="button"
                className="btn-ghost py-1.5"
                onClick={() => {
                  setTagDraft('');
                  updateParams({ type: '', tags: '' });
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        </>
      )}

      {noReadyAssets && (
        <div className="mt-6">
          <EmptyState
            icon="◇"
            title="Your vault is empty"
            description="Add a document, a note or an image first. Search needs something to find."
            action={
              <Link to="/library" className="btn-primary">
                Go to the library
              </Link>
            }
          />
        </div>
      )}

      {!noReadyAssets && !hasQuery && (
        <section aria-labelledby="examples-title" className="mt-8">
          <h2 id="examples-title" className="text-sm font-semibold text-neutral-900">
            Try one of these
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLE_QUERIES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => runExample(example)}
                className="rounded-full border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-700 shadow-card transition hover:border-accent-300 hover:text-accent-800"
              >
                {example}
              </button>
            ))}
          </div>
          {noneReadyYet && (
            <p className="mt-4 text-sm text-neutral-600">
              Assets are still processing. They appear in results when they are ready.
            </p>
          )}
        </section>
      )}

      {state.status === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Searching
          </p>
          <SkeletonList />
        </>
      )}

      {state.status === 'error' && (
        <div className="card mt-5 px-6 py-10 text-center">
          <p className="text-sm text-red-600">{state.error}</p>
          <button
            type="button"
            className="btn-secondary mt-4"
            onClick={() => setReloadKey((current) => current + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {state.status === 'success' && hasQuery && (
        <section aria-label="Search results" className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ResultCount total={state.total} tookMs={state.tookMs} />
            {state.items.length > 0 && (
              <p className="text-xs text-neutral-500">
                Best match first · click a result to open it
              </p>
            )}
          </div>

          {state.items.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon="⌕"
                title="No matches"
                description={
                  similarId
                    ? 'Nothing else looks like this asset yet. Try a text search instead.'
                    : 'No matches — try different words or upload more content.'
                }
                action={
                  filtered || similarId ? (
                    <button type="button" className="btn-secondary" onClick={clearAll}>
                      Clear the filters
                    </button>
                  ) : (
                    <Link to="/library" className="btn-secondary">
                      Open the library
                    </Link>
                  )
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {blocks.map((block, index) =>
                block.kind === 'images' ? (
                  <ImageResultGrid key={`images-${index}`} items={block.items} />
                ) : (
                  <SearchResultCard
                    key={block.item.assetId}
                    result={block.item}
                    query={q}
                  />
                ),
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
