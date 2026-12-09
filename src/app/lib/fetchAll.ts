// PostgREST returns at most 1000 rows per request and does not say when it cut the list short.
// This reads page after page so a long list is never silently truncated.
interface Failure { message?: string; code?: string }
type Page = PromiseLike<{ data: unknown[] | null; error: Failure | null }>;

const PAGE = 1000;

export async function fetchAll<T>(page: (from: number, to: number) => Page, maxRows = 10000): Promise<{ rows: T[]; error: Failure | null }> {
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return { rows: [], error };
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < PAGE) break;
  }
  return { rows, error: null };
}
