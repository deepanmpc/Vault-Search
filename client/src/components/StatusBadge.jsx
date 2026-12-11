// Ingestion state in one place. Each state has a word, a colour and a glyph, so
// the badge does not rely on colour alone for meaning.
const STYLES = {
  pending: {
    label: 'Pending',
    glyph: '○',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  processing: {
    label: 'Processing',
    glyph: '◔',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  ready: {
    label: 'Ready',
    glyph: '●',
    className: 'border-accent-200 bg-accent-50 text-accent-800',
  },
  failed: {
    label: 'Failed',
    glyph: '!',
    className: 'border-red-200 bg-red-50 text-red-800',
  },
};

export function StatusBadge({ status = 'pending', className = '' }) {
  const style = STYLES[status] ?? STYLES.pending;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${style.className} ${className}`}
    >
      <span aria-hidden="true">{style.glyph}</span>
      {style.label}
    </span>
  );
}
