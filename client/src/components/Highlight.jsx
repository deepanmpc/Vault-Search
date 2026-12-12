// Marks query words in a snippet. Text is split and wrapped in <mark>; there is no
// HTML string and no dangerouslySetInnerHTML, so a title cannot inject markup.
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function Highlight({ text, query }) {
  const value = String(text ?? '');
  const words = [
    ...new Set(
      String(query ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    ),
  ]
    // Longest first, so "backup schedule" wins over "backup" in the alternation.
    .sort((a, b) => b.length - a.length)
    .filter((word) => word.length >= 2);

  if (!value || words.length === 0) return value;

  const lookup = new Set(words.map((word) => word.toLowerCase()));
  const pattern = new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'gi');

  return value.split(pattern).map((part, index) =>
    lookup.has(part.toLowerCase()) ? (
      <mark key={index} className="rounded bg-accent-100 px-0.5 text-neutral-900">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
