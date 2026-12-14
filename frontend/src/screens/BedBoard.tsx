/** Beds left and the nightly rate, room type by room type, across two weeks.
 *  The numbers are availability_calendar. A saved rate goes through set_room_rate. */

import { useCallback, useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react"
import { call, getCurrentProperty, serverError } from "../lib/api"
import { useAuth } from "../lib/auth"
import { Button } from "../components/ui/button"
import { cn } from "../lib/utils"
import { cur, moneyLocale } from "../lib/money"
import { useT, t as translate, uiDateLocale } from "../lib/i18n"

interface Cell {
  date: string
  available: number
  rate: number
}

interface RoomTypeRow {
  room_type: string
  room_type_name: string
  total_rooms: number
  room_category: string
  beds: number
  physical_rooms: number
  out_of_order: number
  cells: Cell[]
}

interface Board {
  start: string
  days: number
  dates: string[]
  room_types: RoomTypeRow[]
}

const DAYS = 14

const GROUP_ORDER = ["Shared", "Private", "Villa"] as const

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function shift(start: string, by: number) {
  const d = new Date(`${start}T00:00:00`)
  d.setDate(d.getDate() + by)
  return iso(d)
}

function rangeLabel(dates: string[]) {
  if (!dates.length) return ""
  const fmt = (day: string, withYear: boolean) =>
    new Date(`${day}T00:00:00`).toLocaleDateString(uiDateLocale(), {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" } : {}),
    })
  const first = dates[0]
  const last = dates[dates.length - 1]
  const crossYear = first.slice(0, 4) !== last.slice(0, 4)
  return `${fmt(first, crossYear)} – ${fmt(last, true)}`
}

const n0 = (n: number) =>
  Number(n ?? 0).toLocaleString(moneyLocale(), { maximumFractionDigits: 0 })

function groupLabel(category: string) {
  if (category === "Shared") return "Dormitories"
  if (category === "Villa") return "Villas"
  return "Private rooms"
}

export default function BedBoard() {
  const { t, tn } = useT()
  const canSet = useAuth().allowed("Rate Plan", "set_rates", [
    "Revenue Manager", "Hotel Admin", "System Manager", "Administrator",
  ])
  const [start, setStart] = useState(() => iso(new Date()))
  const [data, setData] = useState<Board | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [groupsClosed, setGroupsClosed] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState<{ room: string; date: string } | null>(null)
  const [draft, setDraft] = useState("")
  const [bulkFor, setBulkFor] = useState<string | null>(null)
  const [bulkRate, setBulkRate] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    call<Board>("kamra.api.bed_board", {
      property: getCurrentProperty(),
      start_date: start,
      days: DAYS,
    })
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e) => setError(serverError(e)))
  }, [start])

  useEffect(load, [load])

  const today = iso(new Date())
  const groups = useMemo(() => {
    const rows = data?.room_types ?? []
    return GROUP_ORDER
      .map((category) => ({
        category,
        label: groupLabel(category),
        rows: rows.filter((r) => (r.room_category || "Private") === category),
      }))
      .filter((g) => g.rows.length)
  }, [data])

  const allClosed = !!data && data.room_types.length > 0
    && data.room_types.every((r) => closed[r.room_type])

  async function saveRate(room: string, from: string, to: string, raw: string) {
    const rate = Number(raw)
    if (!raw.trim() || Number.isNaN(rate) || rate < 0) return
    setBusy(true)
    setError(null)
    try {
      await call("kamra.api.set_room_rate", {
        property: getCurrentProperty(),
        room_type: room,
        start_date: from,
        end_date: to,
        rate,
        reason: "Set from the availability board",
      })
      setEditing(null)
      setBulkFor(null)
      setBulkRate("")
      load()
    } catch (e) {
      setError(serverError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">{t("Availability")}</h1>
          <p className="max-w-xl text-sm text-zinc-500">
            {t("Beds on sale, how many are still free, and the nightly rate. A saved rate is the same change Revenue uses.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" aria-label={t("Earlier")} onClick={() => setStart((s) => shift(s, -DAYS))}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-44 text-center text-sm font-medium tabular-nums">
            {data ? rangeLabel(data.dates) : t("Two weeks")}
          </span>
          <Button variant="outline" aria-label={t("Later")} onClick={() => setStart((s) => shift(s, DAYS))}>
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant="outline"
            disabled={!data?.room_types.length}
            onClick={() => {
              if (!data) return
              const next: Record<string, boolean> = {}
              if (!allClosed) for (const row of data.room_types) next[row.room_type] = true
              setClosed(next)
            }}
          >
            {allClosed ? t("Expand all") : t("Collapse all")}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
      )}

      {groups.map((group) => (
        <section key={group.category} className="flex flex-col gap-3">
          <button
            type="button"
            className="flex items-center gap-2 text-start text-sm font-semibold text-zinc-800"
            onClick={() => setGroupsClosed((s) => ({ ...s, [group.category]: !s[group.category] }))}
          >
            <ChevronDown className={cn("size-4 transition-transform", groupsClosed[group.category] && "-rotate-90")} />
            {t(group.label)}
          </button>
          {!groupsClosed[group.category] && group.rows.map((row) => {
            const shut = closed[row.room_type]
            return (
              <article key={row.room_type} className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-start"
                  onClick={() => setClosed((s) => ({ ...s, [row.room_type]: !s[row.room_type] }))}
                >
                  <ChevronDown className={cn("size-4 text-zinc-500", shut && "-rotate-90")} />
                  <span className="font-medium text-zinc-900">{row.room_type_name}</span>
                  <span className="text-xs text-zinc-500">
                    {tn(row.physical_rooms, "{n} room", "{n} rooms")}
                    {" · "}
                    {tn(row.beds, "{n} bed", "{n} beds")}
                    {row.out_of_order > 0 && ` · ${tn(row.out_of_order, "{n} out of order", "{n} out of order")}`}
                  </span>
                  <span className="ms-auto rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">
                    {t(group.label)}
                  </span>
                </button>
                {!shut && (
                  <div className="overflow-x-auto border-t border-zinc-100">
                    <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr>
                          <th className="sticky left-0 z-10 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-500">
                            {t("Date")}
                          </th>
                          {row.cells.map((cell) => {
                            const d = new Date(`${cell.date}T00:00:00`)
                            const weekend = d.getDay() === 0 || d.getDay() === 6
                            const isToday = cell.date === today
                            return (
                              <th
                                key={cell.date}
                                className={cn(
                                  "min-w-16 px-1 py-2 text-center text-xs font-medium",
                                  weekend ? "text-brand-700" : "text-zinc-500",
                                  isToday && "bg-brand-600 text-white",
                                )}
                              >
                                <div className="text-[10px] uppercase">
                                  {d.toLocaleDateString(uiDateLocale(), { weekday: "short" })}
                                </div>
                                <div className="text-sm font-semibold">{d.getDate()}</div>
                              </th>
                            )
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th className="sticky left-0 z-10 border-t border-zinc-100 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-600">
                            {t("Beds")}
                          </th>
                          {row.cells.map((cell) => (
                            <td key={cell.date} className="border-t border-zinc-100 px-1 py-2 text-center tabular-nums text-zinc-800">
                              {row.beds}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th className="sticky left-0 z-10 border-t border-zinc-100 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-600">
                            {t("Available")}
                          </th>
                          {row.cells.map((cell) => (
                            <td
                              key={cell.date}
                              className={cn(
                                "border-t border-zinc-100 px-1 py-2 text-center font-medium tabular-nums",
                                cell.available === 0 ? "bg-rose-100 text-rose-800" : "text-zinc-800",
                              )}
                            >
                              {cell.available}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <th className="sticky left-0 z-10 border-t border-zinc-100 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-600">
                            {t("Rate")} {cur()}
                          </th>
                          {row.cells.map((cell) => {
                            const on = editing?.room === row.room_type && editing.date === cell.date
                            return (
                              <td key={cell.date} className="border-t border-zinc-100 p-1 text-center">
                                {canSet && on ? (
                                  <input
                                    autoFocus
                                    inputMode="decimal"
                                    aria-label={t("Rate")}
                                    value={draft}
                                    disabled={busy}
                                    onChange={(e) => setDraft(e.target.value)}
                                    onBlur={() => saveRate(row.room_type, cell.date, cell.date, draft)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") (e.target as HTMLInputElement).blur()
                                      if (e.key === "Escape") setEditing(null)
                                    }}
                                    className="w-full rounded border border-zinc-300 px-1 py-1 text-center text-xs tabular-nums"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canSet}
                                    onClick={() => {
                                      setEditing({ room: row.room_type, date: cell.date })
                                      setDraft(String(cell.rate))
                                    }}
                                    className={cn(
                                      "w-full rounded px-1 py-1 text-xs tabular-nums",
                                      canSet ? "cursor-pointer bg-zinc-100 hover:bg-zinc-200" : "bg-zinc-50 text-zinc-700",
                                    )}
                                  >
                                    {n0(cell.rate)}
                                  </button>
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      </tbody>
                    </table>
                    {canSet && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-3 py-2">
                        {bulkFor === row.room_type ? (
                          <>
                            <label className="text-xs text-zinc-500" htmlFor={`bulk-${row.room_type}`}>
                              {t("Rate for these dates")}
                            </label>
                            <input
                              id={`bulk-${row.room_type}`}
                              inputMode="decimal"
                              value={bulkRate}
                              disabled={busy}
                              onChange={(e) => setBulkRate(e.target.value)}
                              className="w-28 rounded-lg border border-zinc-300 px-2 py-1 text-sm tabular-nums"
                            />
                            <Button
                              disabled={busy || !data}
                              onClick={() => data && saveRate(
                                row.room_type, data.dates[0], data.dates[data.dates.length - 1], bulkRate,
                              )}
                            >
                              {t("Save")}
                            </Button>
                            <Button variant="ghost" disabled={busy} onClick={() => setBulkFor(null)}>{t("Cancel")}</Button>
                          </>
                        ) : (
                          <Button variant="outline" onClick={() => { setBulkFor(row.room_type); setBulkRate("") }}>
                            {t("Set rate for these dates")}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </section>
      ))}

      {data && data.room_types.length === 0 && (
        <p className="rounded-xl border border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500">
          {translate("No room types yet.")}
        </p>
      )}
    </div>
  )
}
