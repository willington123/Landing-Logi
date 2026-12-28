// Runs fn over the list a few at a time and stops starting new ones when the time is up. Returns how many it started
// (always the first ones of the list): the rest are left for the next run. fn deals with its own errors.
export async function eachUntil<T>(items: T[], atOnce: number, deadline: number, fn: (item: T) => Promise<unknown>): Promise<number> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && Date.now() < deadline) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  return next;
}
