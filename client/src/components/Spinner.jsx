// Small accessible loading indicator. A screen reader hears the label.
const SIZES = {
  sm: 'h-4 w-4 border-2',
  md: 'h-6 w-6 border-2',
  lg: 'h-10 w-10 border-[3px]',
};

const TONES = {
  default: 'border-neutral-200 border-t-accent-600',
  onDark: 'border-white/30 border-t-white',
};

export function Spinner({ label = 'Loading', size = 'md', tone = 'default', className = '' }) {
  return (
    <span role="status" className={`inline-flex items-center text-neutral-500 ${className}`}>
      <span
        className={`animate-spin rounded-full ${TONES[tone]} ${SIZES[size]}`}
        aria-hidden="true"
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
