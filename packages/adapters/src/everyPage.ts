const PAGE = 1000;
/** A list from a server function, whole: the API sends at most 1000 rows, without saying that there are more. */
export async function everyPage<T, E>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[]; error: null } | { data: null; error: E }> {
  const data: T[] = [];
  for (;;) {
    const page = await read(data.length, data.length + PAGE - 1);
    if (page.error) return { data: null, error: page.error };
    if (!Array.isArray(page.data)) throw new Error('The list could not be read.');
    data.push(...page.data);
    if (page.data.length < PAGE) return { data, error: null };
  }
}
