export function orderHospitalDirectory<T extends { siteDb: string; name: string | null }>(
  sites: T[],
  monitoringIds: Set<string>,
  sort = "모니터링 우선 · 이름순",
): T[] {
  const names = new Intl.Collator("ko", { numeric: true });
  return [...sites].sort((a, b) => {
    if (sort === "모니터링 우선 · 이름순") {
      const priority = Number(monitoringIds.has(b.siteDb)) - Number(monitoringIds.has(a.siteDb));
      if (priority) return priority;
    }
    const byName = names.compare(a.name || a.siteDb, b.name || b.siteDb);
    return (sort === "이름 역순" ? -byName : byName) || a.siteDb.localeCompare(b.siteDb);
  });
}
