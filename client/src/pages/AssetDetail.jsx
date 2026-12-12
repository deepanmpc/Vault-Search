// Asset detail: authenticated preview, metadata edit, status panel and a delete step.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import * as assetsApi from '../api/assets.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { FormField } from '../components/FormField.jsx';
import { Spinner } from '../components/Spinner.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { TagInput } from '../components/TagInput.jsx';
import { useAuthedObjectUrl } from '../hooks/useAuthedObjectUrl.js';
import { usePollAssets } from '../hooks/usePollAssets.js';
import { useToast } from '../hooks/useToast.js';
import { formatBytes, formatDate } from '../utils/format.js';
import { mapServerErrors, validateAssetMeta } from '../utils/validation.js';

const ACTIVE_STATUSES = new Set(['pending', 'processing']);

function PreviewMessage({ children }) {
  return <p className="px-6 py-16 text-center text-sm text-neutral-500">{children}</p>;
}

function ImagePreview({ url, title }) {
  const { objectUrl, error, loading } = useAuthedObjectUrl(url);

  if (loading) return <PreviewMessage>Loading preview…</PreviewMessage>;
  if (error || !objectUrl)
    return <PreviewMessage>{error ?? 'Preview unavailable.'}</PreviewMessage>;

  return <img src={objectUrl} alt={title} className="max-h-[65vh] w-full object-contain" />;
}

function PdfPreview({ url, title }) {
  const { objectUrl, error, loading } = useAuthedObjectUrl(url);

  if (loading) return <PreviewMessage>Loading PDF…</PreviewMessage>;
  if (error || !objectUrl)
    return <PreviewMessage>{error ?? 'Preview unavailable.'}</PreviewMessage>;

  return (
    <div className="w-full">
      <object
        data={objectUrl}
        type="application/pdf"
        className="h-[60vh] w-full"
        aria-label={`PDF preview of ${title}`}
      >
        <p className="px-6 py-16 text-center text-sm text-neutral-600">
          This browser cannot show the PDF inline.
        </p>
      </object>
      {/* Some embedded browsers disable the PDF plugin; the link always works. */}
      <p className="border-t border-neutral-200 px-4 py-2 text-center text-sm">
        <a href={objectUrl} target="_blank" rel="noreferrer" className="link">
          Open the PDF in a new tab
        </a>
      </p>
    </div>
  );
}

function TextPreview({ url }) {
  const { objectUrl, error, loading } = useAuthedObjectUrl(url);
  const [text, setText] = useState('');
  const [readError, setReadError] = useState(null);

  useEffect(() => {
    if (!objectUrl) {
      setText('');
      return undefined;
    }

    let cancelled = false;
    setReadError(null);
    fetch(objectUrl)
      .then((response) => response.text())
      .then((body) => {
        if (!cancelled) setText(body);
      })
      .catch(() => {
        if (!cancelled) setReadError('Could not read this file.');
      });

    return () => {
      cancelled = true;
    };
  }, [objectUrl]);

  if (loading) return <PreviewMessage>Loading text…</PreviewMessage>;
  if (error || readError) return <PreviewMessage>{error ?? readError}</PreviewMessage>;

  return (
    <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap break-words px-6 py-5 font-sans text-sm leading-6 text-neutral-800">
      {text}
    </pre>
  );
}

function Preview({ asset }) {
  if (asset.type === 'note') {
    return (
      <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap break-words px-6 py-5 font-sans text-sm leading-6 text-neutral-800">
        {asset.noteContent || 'This note is empty.'}
      </pre>
    );
  }

  if (asset.mimeType === 'application/pdf') {
    return <PdfPreview url={asset.fileUrl} title={asset.title} />;
  }

  if (asset.mimeType?.startsWith('image/')) {
    return <ImagePreview url={asset.fileUrl} title={asset.title} />;
  }

  return <TextPreview url={asset.fileUrl} />;
}

export default function AssetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [form, setForm] = useState({ title: '', description: '', tags: [] });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [reprocessing, setReprocessing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const next = await assetsApi.get(id);
        setAsset(next);
        // A background poll must not overwrite half-typed metadata.
        if (!silent) {
          setForm({
            title: next.title,
            description: next.description ?? '',
            tags: next.tags ?? [],
          });
        }
        setLoadError(null);
      } catch (error) {
        if (!silent) setLoadError(error.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  const poll = useCallback(() => load({ silent: true }), [load]);
  usePollAssets({ active: ACTIVE_STATUSES.has(asset?.status), poll });

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSave(event) {
    event.preventDefault();
    const nextErrors = validateAssetMeta(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      const updated = await assetsApi.update(id, {
        title: form.title.trim(),
        description: form.description.trim(),
        tags: form.tags,
      });
      // PATCH answers without noteContent, so keep the body the detail page already has.
      setAsset((current) => ({ ...current, ...updated }));
      setForm({
        title: updated.title,
        description: updated.description ?? '',
        tags: updated.tags ?? [],
      });
      toast.success('Asset updated.');
    } catch (error) {
      const fieldErrors = mapServerErrors(error);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else toast.error(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReprocess() {
    setReprocessing(true);
    try {
      const updated = await assetsApi.reprocess(id);
      setAsset((current) => ({ ...current, ...updated }));
      toast.info('Processing restarted.');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setReprocessing(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await assetsApi.remove(id);
      toast.success('Asset deleted.');
      navigate('/library', { replace: true });
    } catch (error) {
      toast.error(error.message);
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 py-24 text-sm text-neutral-600">
        <Spinner size="lg" label="Loading asset" />
        Loading asset…
      </div>
    );
  }

  if (loadError || !asset) {
    return (
      <div className="card mx-auto max-w-lg px-6 py-12 text-center">
        <h1 className="text-lg font-semibold text-neutral-900">Asset not available</h1>
        <p className="mt-2 text-sm text-neutral-600">{loadError ?? 'This asset was not found.'}</p>
        <Link to="/library" className="btn-secondary mt-5">
          Back to the library
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            to="/library"
            className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
          >
            ← Library
          </Link>
          <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
            {asset.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
            <StatusBadge status={asset.status} />
            <span className="capitalize">{asset.type}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDate(asset.createdAt)}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to={`/search?similar=${asset.id}`} className="btn-secondary">
            Find similar
          </Link>
          <button type="button" className="btn-danger" onClick={() => setConfirmOpen(true)}>
            Delete
          </button>
        </div>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.25fr_0.75fr]">
        <div className="space-y-6">
          <section aria-label="Preview" className="card overflow-hidden">
            <div className="grid min-h-[16rem] place-items-center bg-neutral-100/60">
              <Preview asset={asset} />
            </div>
          </section>

          <section aria-labelledby="edit-title" className="card p-5 sm:p-6">
            <h2 id="edit-title" className="font-semibold text-neutral-900">
              Edit details
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Metadata feeds the search index. Images update their text embedding after a save.
            </p>

            <form className="mt-5 space-y-4" onSubmit={handleSave} noValidate>
              <FormField
                id="asset-title"
                name="title"
                label="Title"
                value={form.title}
                onChange={handleChange}
                error={errors.title}
                maxLength={150}
                required
              />

              <FormField
                as="textarea"
                id="asset-description"
                name="description"
                label="Description"
                rows={4}
                value={form.description}
                onChange={handleChange}
                error={errors.description}
                hint="Optional. What is this, and why does it matter?"
              />

              <TagInput
                id="asset-tags"
                value={form.tags}
                onChange={(tags) => {
                  setForm((current) => ({ ...current, tags }));
                  setErrors((current) => ({ ...current, tags: undefined }));
                }}
                error={errors.tags}
                hint="Enter or comma to add. Up to 10."
              />

              <div className="flex justify-end">
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? (
                    <>
                      <Spinner size="sm" tone="onDark" label="Saving changes" />
                      Saving…
                    </>
                  ) : (
                    'Save changes'
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>

        <section aria-labelledby="status-title" className="card p-5 sm:p-6">
          <h2 id="status-title" className="font-semibold text-neutral-900">
            Processing
          </h2>

          <div className="mt-3 flex items-center gap-2">
            <StatusBadge status={asset.status} />
            {ACTIVE_STATUSES.has(asset.status) && (
              <span className="text-xs text-neutral-500">updates automatically</span>
            )}
          </div>

          {asset.status === 'failed' && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-800">
                {asset.errorMessage || 'Processing failed for an unknown reason.'}
              </p>
              <button
                type="button"
                className="btn-secondary mt-3"
                onClick={handleReprocess}
                disabled={reprocessing}
              >
                {reprocessing ? 'Starting…' : 'Reprocess'}
              </button>
            </div>
          )}

          <dl className="mt-5 space-y-3 border-t border-neutral-100 pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-neutral-500">Type</dt>
              <dd className="font-medium capitalize text-neutral-800">{asset.type}</dd>
            </div>
            {asset.originalName && (
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-500">File</dt>
                <dd
                  className="max-w-[60%] truncate font-medium text-neutral-800"
                  title={asset.originalName}
                >
                  {asset.originalName}
                </dd>
              </div>
            )}
            {asset.sizeBytes != null && (
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-500">Size</dt>
                <dd className="font-medium text-neutral-800">{formatBytes(asset.sizeBytes)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-neutral-500">Chunks</dt>
              <dd className="font-medium tabular-nums text-neutral-800">{asset.chunkCount}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-neutral-500">Added</dt>
              <dd className="font-medium text-neutral-800">{formatDate(asset.createdAt)}</dd>
            </div>
          </dl>

          {asset.description && (
            <div className="mt-5 border-t border-neutral-100 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">
                Description
              </h3>
              <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">
                {asset.description}
              </p>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this asset?"
        description={`"${asset.title}" and its file will be removed for everyone. This cannot be undone.`}
        confirmLabel="Delete asset"
        pending={deleting}
        onConfirm={handleDelete}
        onCancel={() => {
          if (!deleting) setConfirmOpen(false);
        }}
      />
    </div>
  );
}
