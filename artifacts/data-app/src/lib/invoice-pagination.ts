type PeriodRow = {
  serviceDateFrom?: string | null;
  serviceDateTo?: string | null;
};

/** Start every MCS range on a fresh page, with overflow pages for larger ranges. */
export function invoicePages<T extends PeriodRow>(groups: [string, T[]][], itemsPerPage: number) {
  const ranges = new Map<string, [string, T[]][]>();
  for (const group of groups) {
    const row = group[1][0];
    const key = row?.serviceDateFrom && row?.serviceDateTo
      ? JSON.stringify([row.serviceDateFrom, row.serviceDateTo])
      : "undated";
    const range = ranges.get(key) ?? [];
    range.push(group);
    ranges.set(key, range);
  }
  const pages: [string, T[]][][] = [];
  for (const range of ranges.values()) {
    for (let index = 0; index < range.length; index += itemsPerPage) {
      pages.push(range.slice(index, index + itemsPerPage));
    }
  }
  return pages;
}
