// Library: the vault home. Stats, filters, uploads, notes and every asset live here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as assetsApi from '../api/assets.js';
import { AssetCard } from '../components/AssetCard.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { FormField } from '../components/FormField.jsx';
import { Modal } from '../components/Modal.jsx';
import { Spinner } from '../components/Spinner.jsx';
import { TagInput } from '../components/TagInput.jsx';
import { UploadDropzone } from '../components/UploadDropzone.jsx';
import { useDebounce } from '../hooks/useDebounce.js';
import { usePollAssets } from '../hooks/usePollAssets.js';
import { useToast } from '../hooks/useToast.js';
import { mapServerErrors, validateNote } from '../utils/validation.js';

const PAGE_SIZE = 20;
const EMPTY_NOTE = { title: '', content: '', tags: [] };
const ACTIVE_STATUSES = new Set(['pending', 'processing']);
const TYPE_OPTIONS = ['document', 'image', 'note'];
const STATUS_OPTIONS = ['pending', 'processing', 'ready', 'failed'];

function StatCard({ label, value }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">{value}</p>
    </div>
  );
}

function SkeletonResults({ view }) {
  const rows = Array.from({ length: 6 }, (_, index) => index);

  if (view === 'list') {
    return (
      <div className="mt-5 space-y-3" aria-hidden="true">
        {rows.map((row) => (
          <div key={row} className="card h-20 animate-pulse bg-neutral-100/60" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {rows.map((row) => (
        <div key={row} className="card overflow-hidden">
          <div className="aspect-[16/10] animate-pulse bg-neutral-100" />
          <div className="space-y-2 p-4">
            <div className="h-4 w-2/3 animate-pulse rounded bg-neutral-100" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-neutral-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Library() {
  const toast = useToast();

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [filters, setFilters] = useState({ type: '', status: '', tag: '' });
  const [tagDraft, setTagDraft] = useState('');
  const debouncedTag = useDebounce(tagDraft, 350);

  const [page, setPage] = useState(1);
  const [view, setView] = useState('grid');

  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(EMPTY_NOTE);
  const [noteErrors, setNoteErrors] = useState({});
  const [savingNote, setSavingNote] = useState(false);

  const [target, setTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // A typed tag becomes a filter after a short pause, so the API is not hit per key.
  useEffect(() => {
    const tag = debouncedTag.trim().toLowerCase();
    setFilters((current) => (current.tag === tag ? current : { ...current, tag }));
    setPage(1);
  }, [debouncedTag]);

  const query = useMemo(
    () => ({
      type: filters.type || undefined,
      status: filters.status || undefined,
      tag: filters.tag || undefined,
      page,
      limit: PAGE_SIZE,
    }),
    [filters, page],
  );

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const data = await assetsApi.list(query);
        setItems(data.items);
        setTotal(data.total);
        setLoadError(null);
      } catch (error) {
        // A failed background poll must not replace a page the user can still read.
        if (!silent) setLoadError(error.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [query],
  );

  const loadStats = useCallback(async () => {
    try {
      setStats(await assetsApi.stats());
    } catch {
      // Counts are secondary; the asset list already reports real errors.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const hasActive = items.some((item) => ACTIVE_STATUSES.has(item.status));
  const poll = useCallback(() => load({ silent: true }), [load]);
  usePollAssets({ active: hasActive, poll });

  // When the last job settles, the status counts are stale; refresh them once.
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !hasActive) loadStats();
    wasActive.current = hasActive;
  }, [hasActive, loadStats]);

  function changeFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
    setPage(1);
  }

  function clearFilters() {
    setFilters({ type: '', status: '', tag: '' });
    setTagDraft('');
    setPage(1);
  }

  const handleUploaded = useCallback(
    (asset) => {
      // New assets sort to the top of page 1. Any other view stays honest by reloading.
      if (page === 1 && !filters.type && !filters.status && !filters.tag) {
        setItems((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
        setTotal((current) => current + 1);
      } else {
        load({ silent: true });
      }
      loadStats();
    },
    [page, filters, load, loadStats],
  );

  function openNote() {
    setNote(EMPTY_NOTE);
    setNoteErrors({});
    setNoteOpen(true);
  }

  function closeNote() {
    if (!savingNote) setNoteOpen(false);
  }

  function handleNoteChange(event) {
    const { name, value } = event.target;
    setNote((current) => ({ ...current, [name]: value }));
    setNoteErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleCreateNote(event) {
    event.preventDefault();
    const errors = validateNote(note);
    setNoteErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingNote(true);
    try {
      const asset = await assetsApi.createNote({
        title: note.title.trim(),
        content: note.content.trim(),
        tags: note.tags,
      });
      handleUploaded(asset);
      setNoteOpen(false);
      setNote(EMPTY_NOTE);
      toast.success('Note added. It becomes searchable when processing finishes.');
    } catch (error) {
      const fieldErrors = mapServerErrors(error);
      if (Object.keys(fieldErrors).length > 0) setNoteErrors(fieldErrors);
      else toast.error(error.message);
    } finally {
      setSavingNote(false);
    }
  }

  async function handleDelete() {
    if (!target) return;

    const snapshot = items;
    const previousTotal = total;
    const lastVisible = items.length === 1 && page > 1;

    setDeleting(true);
    setItems((current) => current.filter((item) => item.id !== target.id));
    setTotal((current) => Math.max(0, current - 1));

    try {
      await assetsApi.remove(target.id);
      toast.success(`"${target.title}" was deleted.`);
      setTarget(null);
      loadStats();
      if (lastVisible) setPage((current) => current - 1);
    } catch (error) {
      // Put the card back where it was; the server refused the delete.
      setItems(snapshot);
      setTotal(previousTotal);
      toast.error(error.message);
    } finally {
      setDeleting(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Boolean(filters.type || filters.status || filters.tag);
  const firstOnPage = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastOnPage = (page - 1) * PAGE_SIZE + items.length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">
            Vault
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">Library</h1>
          <p className="mt-2 max-w-xl text-neutral-600">
            Everything your team saved. New uploads process in the background and turn ready on
            their own.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={openNote}>
          New note
        </button>
      </div>

      <section aria-label="Vault totals" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="All assets" value={stats?.total ?? '—'} />
        <StatCard label="Documents" value={stats?.byType.document ?? '—'} />
        <StatCard label="Images" value={stats?.byType.image ?? '—'} />
        <StatCard label="Notes" value={stats?.byType.note ?? '—'} />
      </section>

      <section aria-labelledby="upload-title" className="mt-6">
        <h2 id="upload-title" className="sr-only">
          Add to the vault
        </h2>
        <UploadDropzone onUploaded={handleUploaded} />
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="type-filter">
          Filter by type
        </label>
        <select
          id="type-filter"
          className="input w-auto"
          value={filters.type}
          onChange={(event) => changeFilter('type', event.target.value)}
        >
          <option value="">All types</option>
          {TYPE_OPTIONS.map((type) => (
            <option key={type} value={type}>
              {type[0].toUpperCase() + type.slice(1)}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="status-filter">
          Filter by status
        </label>
        <select
          id="status-filter"
          className="input w-auto"
          value={filters.status}
          onChange={(event) => changeFilter('status', event.target.value)}
        >
          <option value="">Any status</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {status[0].toUpperCase() + status.slice(1)}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="tag-filter">
          Filter by tag
        </label>
        <input
          id="tag-filter"
          type="search"
          className="input w-full sm:w-40"
          placeholder="Tag"
          value={tagDraft}
          onChange={(event) => setTagDraft(event.target.value)}
        />

        {(filtered || tagDraft) && (
          <button type="button" className="btn-ghost" onClick={clearFilters}>
            Clear filters
          </button>
        )}

        <div
          className="ml-auto inline-flex overflow-hidden rounded-xl border border-neutral-300 bg-white"
          role="group"
          aria-label="View"
        >
          <button
            type="button"
            className={`px-3 py-2 text-sm font-medium ${
              view === 'grid'
                ? 'bg-neutral-900 text-white'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
          >
            Grid
          </button>
          <button
            type="button"
            className={`px-3 py-2 text-sm font-medium ${
              view === 'list'
                ? 'bg-neutral-900 text-white'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
          >
            List
          </button>
        </div>
      </div>

      {loading && (
        <>
          <p role="status" className="sr-only">
            Loading assets
          </p>
          <SkeletonResults view={view} />
        </>
      )}

      {!loading && loadError && (
        <div className="card mt-5 px-6 py-10 text-center">
          <p className="text-sm text-red-600">{loadError}</p>
          <button type="button" className="btn-secondary mt-4" onClick={() => load()}>
            Try again
          </button>
        </div>
      )}

      {!loading && !loadError && items.length === 0 && (
        <div className="mt-5">
          <EmptyState
            icon={filtered ? '⌕' : '◇'}
            title={filtered ? 'No assets match these filters' : 'Your vault is empty'}
            description={
              filtered
                ? 'Clear the filters, or upload something new.'
                : 'Drop a file above, or write the first note, and it will show up here.'
            }
            action={
              filtered ? (
                <button type="button" className="btn-secondary" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : (
                <button type="button" className="btn-primary" onClick={openNote}>
                  Write a note
                </button>
              )
            }
          />
        </div>
      )}

      {!loading && !loadError && items.length > 0 && (
        <>
          <div
            className={`mt-5 ${
              view === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'space-y-3'
            }`}
          >
            {items.map((asset) => (
              <AssetCard
                key={asset.id}
                asset={asset}
                view={view}
                onDelete={(item) => setTarget(item)}
              />
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-600">
            <p>
              Showing {firstOnPage}–{lastOnPage} of {total}
            </p>
            {(page > 1 || page < pageCount) && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {page} of {pageCount}
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </>
      )}

      <Modal
        open={noteOpen}
        title="New note"
        description="VaultSearch chunks and embeds the body, so a half-remembered phrase finds it later."
        onClose={closeNote}
      >
        <form className="space-y-4" onSubmit={handleCreateNote} noValidate>
          <FormField
            id="note-title"
            name="title"
            label="Title"
            value={note.title}
            onChange={handleNoteChange}
            error={noteErrors.title}
            maxLength={150}
            autoFocus
            required
          />

          <FormField
            as="textarea"
            id="note-content"
            name="content"
            label="Note"
            rows={8}
            value={note.content}
            onChange={handleNoteChange}
            error={noteErrors.content}
            hint="Up to 20,000 characters."
            required
          />

          <TagInput
            id="note-tags"
            value={note.tags}
            onChange={(tags) => {
              setNote((current) => ({ ...current, tags }));
              setNoteErrors((current) => ({ ...current, tags: undefined }));
            }}
            error={noteErrors.tags}
            hint="Enter or comma to add. Up to 10."
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={closeNote}
              disabled={savingNote}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={savingNote}>
              {savingNote ? (
                <>
                  <Spinner size="sm" tone="onDark" label="Saving note" />
                  Saving…
                </>
              ) : (
                'Add note'
              )}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(target)}
        title="Delete this asset?"
        description={
          target
            ? `"${target.title}" and its file will be removed for everyone in the vault. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete asset"
        pending={deleting}
        onConfirm={handleDelete}
        onCancel={() => {
          if (!deleting) setTarget(null);
        }}
      />
    </div>
  );
}
