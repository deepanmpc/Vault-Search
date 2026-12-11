// One labelled field with error text, a hint, and the aria links that go with them.
export function FormField({
  id,
  label,
  error,
  hint,
  as = 'input',
  className = '',
  children,
  ...controlProps
}) {
  const hintId = hint ? `${id}-hint` : null;
  const errorId = error ? `${id}-error` : null;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const controlClass = `input ${error ? 'border-red-400 focus:border-red-500 focus:ring-red-100' : ''}`;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-neutral-800">
        {label}
      </label>

      {as === 'select' ? (
        <select
          id={id}
          className={controlClass}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          {...controlProps}
        >
          {children}
        </select>
      ) : as === 'textarea' ? (
        <textarea
          id={id}
          className={`${controlClass} min-h-24 resize-y`}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          {...controlProps}
        />
      ) : (
        <input
          id={id}
          className={controlClass}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          {...controlProps}
        />
      )}

      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-neutral-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
