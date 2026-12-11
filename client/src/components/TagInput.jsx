// Chip input for tags: Enter or comma adds, Backspace removes, limits mirror the server.
import { useState } from 'react';
import { MAX_TAGS, MAX_TAG_LENGTH } from '../utils/validation.js';

export function TagInput({ id, label = 'Tags', value = [], onChange, error, hint }) {
  const [draft, setDraft] = useState('');
  const [localError, setLocalError] = useState(null);

  const shown = error ?? localError;
  const hintId = hint ? `${id}-hint` : null;
  const errorId = shown ? `${id}-error` : null;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  function addTag(raw) {
    // A pasted "one, two" must become two chips, not one tag with a comma.
    const candidates = raw
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    if (candidates.length === 0) return;

    const next = [...value];
    let problem = null;

    for (const tag of candidates) {
      if (tag.length > MAX_TAG_LENGTH) {
        problem = `Each tag must be at most ${MAX_TAG_LENGTH} characters.`;
        continue;
      }
      if (next.includes(tag)) continue;
      if (next.length >= MAX_TAGS) {
        problem = `At most ${MAX_TAGS} tags.`;
        break;
      }
      next.push(tag);
    }

    setLocalError(problem);
    setDraft('');
    if (next.length !== value.length) onChange(next);
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(draft);
    } else if (event.key === 'Backspace' && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
      setLocalError(null);
    }
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-neutral-800">
        {label}
      </label>

      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-xl border bg-white px-2 py-1.5 focus-within:border-accent-500 focus-within:ring-2 focus-within:ring-accent-200 ${
          shown ? 'border-red-400' : 'border-neutral-300'
        }`}
      >
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 px-2 py-1 text-xs font-medium text-neutral-700"
          >
            {tag}
            <button
              type="button"
              className="rounded p-0.5 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-800"
              onClick={() => onChange(value.filter((item) => item !== tag))}
              aria-label={`Remove ${tag}`}
            >
              ×
            </button>
          </span>
        ))}

        <input
          id={id}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setLocalError(null);
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) addTag(draft);
          }}
          className="min-w-[8rem] flex-1 border-0 bg-transparent px-1 py-1 text-sm placeholder:text-neutral-400 focus:outline-none"
          placeholder={value.length > 0 ? 'Add another…' : 'Type a tag and press Enter'}
          aria-invalid={Boolean(shown)}
          aria-describedby={describedBy}
          autoComplete="off"
        />
      </div>

      {hint && !shown && (
        <p id={hintId} className="mt-1.5 text-xs text-neutral-500">
          {hint}
        </p>
      )}
      {shown && (
        <p id={errorId} className="mt-1.5 text-sm text-red-600">
          {shown}
        </p>
      )}
    </div>
  );
}
