// Shared empty state so every page looks calm when there is nothing to show.
export function EmptyState({ title, description, action, icon = '◇' }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span
        aria-hidden="true"
        className="grid h-12 w-12 place-items-center rounded-2xl bg-neutral-100 text-xl text-neutral-500"
      >
        {icon}
      </span>
      <h2 className="text-lg font-semibold text-neutral-900">{title}</h2>
      {description && <p className="max-w-md text-sm text-neutral-600">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
