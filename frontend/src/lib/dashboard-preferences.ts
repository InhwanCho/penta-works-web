export type DashboardPreferences = {
  columns: string[] | null;
  columnOrder?: string[];
};
export const defaultPreferences: DashboardPreferences = {
  columns: null,
};
export function readDashboardPreferences(userId: number): DashboardPreferences {
  try {
    const value = JSON.parse(
      localStorage.getItem(`mreyes-dashboard:${userId}`) ?? "null",
    );
    const strings = (items: unknown): items is string[] =>
      Array.isArray(items) && items.every((item) => typeof item === "string");
    return value &&
      (value.columns === null || strings(value.columns))
      ? {
          columns: value.columns,
          ...(strings(value.columnOrder) ? { columnOrder: value.columnOrder } : {}),
        }
      : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}
export function writeDashboardPreferences(
  userId: number,
  value: DashboardPreferences,
) {
  try {
    localStorage.setItem(`mreyes-dashboard:${userId}`, JSON.stringify(value));
  } catch {
    /* Keep preferences for this visit. */
  }
}

export function orderedColumns<T extends {key: string}>(columns: T[], order?: string[]): T[] {
  if (!order) return columns;
  const remaining = new Map(columns.map(column => [column.key, column]));
  const sorted: T[] = [];
  for (const key of order) {
    const column = remaining.get(key);
    if (column) sorted.push(column);
    remaining.delete(key);
  }
  return [...sorted, ...remaining.values()];
}

export function moveColumn(keys: string[], from: number, to: number) {
  if (from < 0 || from >= keys.length || to < 0 || to >= keys.length) return keys;
  const next = [...keys];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
