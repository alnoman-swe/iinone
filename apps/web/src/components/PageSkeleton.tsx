/** The shape of a page while its data streams in: a header and a few rows. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-6 py-2">
      <div className="space-y-3">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton h-8 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-20" />
        ))}
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-12" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
