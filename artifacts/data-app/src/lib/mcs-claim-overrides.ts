export function claimOverrideKey(worker: { id?: number | null }, index: number, rate: string) {
  return `${worker.id ? `entry:${worker.id}` : `new:${index}`}:${rate}`;
}

/** Newly saved workers receive IDs before their quantities are persisted. */
export function persistedClaimOverrides(
  workers: { id?: number | null }[],
  overrides: Record<string, number>,
) {
  const result: Record<string, number> = {};
  const ids = new Set(workers.map((worker) => worker.id).filter(Boolean));
  for (const [key, value] of Object.entries(overrides)) {
    const fresh = /^new:(\d+):(.+)$/.exec(key);
    if (fresh) {
      const id = workers[Number(fresh[1])]?.id;
      if (id) result[`entry:${id}:${fresh[2]}`] = value;
    } else {
      const saved = /^entry:(\d+):/.exec(key);
      if (saved && ids.has(Number(saved[1]))) result[key] = value;
    }
  }
  return result;
}
