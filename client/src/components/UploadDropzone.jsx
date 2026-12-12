// Drag-and-drop upload with a sequential queue. Each file gets its own progress
// or error, and the browser rejects bad files before they reach the API.
import { useCallback, useRef, useState } from 'react';
import * as assetsApi from '../api/assets.js';
import { formatBytes } from '../utils/format.js';
import { ACCEPT, MAX_FILE_MB, fileProblem } from '../utils/uploadRules.js';

const STATE_LABEL = {
  queued: 'Waiting…',
  uploading: 'Uploading…',
  done: 'Uploaded',
  error: 'Not uploaded',
};

export function UploadDropzone({ onUploaded }) {
  const [items, setItems] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef(null);
  const pendingRef = useRef([]);
  const busyRef = useRef(false);
  const idRef = useRef(0);

  const setItem = useCallback((id, patch) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  // One worker drains the queue, so files upload one at a time.
  const drain = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;

    while (pendingRef.current.length > 0) {
      const { id, file } = pendingRef.current.shift();
      setItem(id, { status: 'uploading', progress: 0 });

      try {
        const asset = await assetsApi.upload(file, {}, (progress) => setItem(id, { progress }));
        setItem(id, { status: 'done', progress: 100 });
        onUploaded?.(asset);
      } catch (error) {
        setItem(id, { status: 'error', error: error.message });
      }
    }

    busyRef.current = false;
  }, [onUploaded, setItem]);

  function addFiles(fileList) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;

    const next = files.map((file) => {
      const problem = fileProblem(file);
      return {
        id: `upload-${++idRef.current}`,
        file,
        name: file.name,
        size: file.size,
        progress: 0,
        status: problem ? 'error' : 'queued',
        error: problem,
      };
    });

    setItems((current) => [...current, ...next]);
    pendingRef.current.push(
      ...next.filter((item) => item.status === 'queued').map(({ id, file }) => ({ id, file })),
    );
    drain();
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragOver(false);
    addFiles(event.dataTransfer.files);
  }

  function dismiss(id) {
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return (
    <div className="card p-4 sm:p-5">
      <div
        className={`rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
          dragOver ? 'border-accent-500 bg-accent-50' : 'border-neutral-300 bg-neutral-50/60'
        }`}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            addFiles(event.target.files);
            // Reset so choosing the same file again still fires a change event.
            event.target.value = '';
          }}
        />

        <p aria-hidden="true" className="text-2xl text-neutral-400">
          ⇪
        </p>
        <p className="mt-2 font-medium text-neutral-900">Drop files here</p>
        <p className="mt-1 text-sm text-neutral-600">
          PNG, JPG, WEBP, PDF, TXT or MD. Up to {MAX_FILE_MB} MB each.
        </p>
        <button
          type="button"
          className="btn-secondary mt-4"
          onClick={() => inputRef.current?.click()}
        >
          Choose files
        </button>
      </div>

      {items.length > 0 && (
        <ul className="mt-4 space-y-3" aria-label="Upload queue">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate font-medium text-neutral-800" title={item.name}>
                    {item.name}
                  </p>
                  <span className="shrink-0 text-xs text-neutral-500">
                    {formatBytes(item.size)}
                  </span>
                </div>

                {item.status === 'uploading' && (
                  <div
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-200"
                    role="progressbar"
                    aria-label={`Uploading ${item.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progress}
                  >
                    <div
                      className="h-full rounded-full bg-accent-600 transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}

                <p
                  className={`mt-1 text-xs ${
                    item.status === 'error'
                      ? 'text-red-600'
                      : item.status === 'done'
                        ? 'text-accent-700'
                        : 'text-neutral-500'
                  }`}
                  role={item.status === 'error' ? 'alert' : undefined}
                >
                  {item.status === 'uploading'
                    ? `${STATE_LABEL.uploading} ${item.progress}%`
                    : item.status === 'error'
                      ? item.error
                      : STATE_LABEL[item.status]}
                </p>
              </div>

              {(item.status === 'done' || item.status === 'error') && (
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  className="rounded-md px-1 text-lg leading-none text-neutral-400 hover:text-neutral-700"
                  aria-label={`Dismiss ${item.name}`}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
