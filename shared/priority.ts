/** Tracker `order` of the priority named «Средний». A larger order is more urgent. */
export const NORMAL_PRIORITY_ORDER = 30;

const FALLBACK_ORDER: Record<string, number> = {
  minimal: 5,
  trivial: 10,
  minor: 20,
  normal: 30,
  important: 35,
  critical: 40,
  blocker: 50,
};

export function priorityOrderOf(issue: {
  priorityKey?: string | null;
  priorityOrder?: number | null;
}): number | null {
  if (issue.priorityOrder != null && Number.isFinite(issue.priorityOrder)) return issue.priorityOrder;
  const key = (issue.priorityKey || '').trim();
  if (!key) return null;
  const fallback = FALLBACK_ORDER[key];
  return fallback == null ? null : fallback;
}

/** Важный, Критичный, Блокер and any Tracker priority whose order sits above «Средний». */
export function isAboveNormalPriority(issue: {
  priorityKey?: string | null;
  priorityOrder?: number | null;
}): boolean {
  const order = priorityOrderOf(issue);
  return order != null && order > NORMAL_PRIORITY_ORDER;
}

export function priorityMarkTitle(display: string | null | undefined): string {
  const name = (display || '').trim();
  return name ? `Приоритет выше среднего: ${name}` : 'Приоритет выше среднего';
}

export function priorityFields(
  raw: { key?: string; display?: string } | null | undefined,
  orders?: ReadonlyMap<string, number>,
): { priorityKey: string | null; priorityDisplay: string | null; priorityOrder: number | null } {
  const key = (raw?.key || '').trim();
  const display = (raw?.display || '').trim();
  if (!key && !display) return { priorityKey: null, priorityDisplay: null, priorityOrder: null };
  const fromCatalog = key ? orders?.get(key) : undefined;
  const order = fromCatalog != null && Number.isFinite(fromCatalog) ? fromCatalog : null;
  return { priorityKey: key || null, priorityDisplay: display || null, priorityOrder: order };
}
