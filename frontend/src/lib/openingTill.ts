/** A configured till the open-till box can prefill from. */
export type OpeningTerminal = {
  name: string
  kind: string
  default_float: number
  open_session?: unknown
}

/** The till whose saved float should fill the open box.

One free till, or a single free front desk when several tills exist.
Already-open tills are left out so a second drawer is not suggested. */
export function suggestedOpeningTill<T extends OpeningTerminal>(rows: T[]): T | null {
  const free = rows.filter((x) => !x.open_session)
  if (free.length === 1) return free[0]
  const front = free.filter((x) => x.kind === "Front Desk")
  return front.length === 1 ? front[0] : null
}
