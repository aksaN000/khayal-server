// A page that exists: after the last item of a later page is handled, the list shows the page before it instead of an empty one.
export function pageOf(requested: number, limit: number, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, requested), totalPages);
  return { page, skip: (page - 1) * limit, meta: { page, limit, total, totalPages } };
}

// For admin lists: runs the page asked for, and if it is past the end (its last item was just handled), the last page instead.
export async function settledPage<T>(requested: number, limit: number, run: (skip: number, limit: number) => Promise<{ items: T[]; total: number }>) {
  let result = await run((Math.max(1, requested) - 1) * limit, limit);
  const { page, skip, meta } = pageOf(requested, limit, result.total);
  if (page !== requested) result = await run(skip, limit);
  return { items: result.items, meta };
}
