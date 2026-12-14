/** Month rack for blocks: one row per bed, one column per night.
 *  Drag empty nights to hold that bed out of sale. Writes go through
 *  create_room_block / release_room_block — the same path as Room Blocks. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useOutletContext } from "react-router-dom"
import { ChevronLeft, ChevronRight, Lock } from "lucide-react"
import type { ShellContext } from "../AppShell"
import { call, getCurrentProperty, serverError } from "../lib/api"
import { Button } from "../components/ui/button"
import { cn } from "../lib/utils"
import { useT, t as translate, uiDateLocale } from "../lib/i18n"

const REASONS = ["House Use", "VIP Hold", "Owner", "Maintenance", "Other"] as const

interface Stay {
  name: string
  guest_name: string
  status: string
  check_in_date: string
  check_out_date: string
  is_day_use: 0 | 1
}

interface Hold {
  name: string
  reason: string
  from_date: string
  to_date: string
  note?: string | null
}

interface Bed {
  name: string
  room_number: string
  room_type: string
  room_type_name?: string
  bookings: Stay[]
  blocks?: Hold[]
}

interface Tape {
  start: string
  dates: string[]
  rooms: Bed[]
}

interface Span {
  room: string
  roomNumber: string
  i0: number
  i1: number
}

function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function monthStart(delta = 0) {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() + delta)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`
}

function shiftMonth(iso: string, delta: number) {
  const [y, m] = iso.split("-").map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`
}

function daysInMonth(iso: string) {
  const [y, m] = iso.split("-").map(Number)
  return new Date(y, m, 0).getDate()
}

function addDay(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function coversNight(from: string, to: string, night: string) {
  return from <= night && night < to
}

function stayOn(b: Stay, night: string) {
  if (b.is_day_use) return b.check_in_date === night
  return b.check_in_date <= night && night < b.check_out_date
}

export default function BlockChart() {
  const { t } = useT()
  const { refreshKey } = useOutletContext<ShellContext>()
  const [start, setStart] = useState(() => monthStart())
  const [data, setData] = useState<Tape | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState("")
  const [reason, setReason] = useState<(typeof REASONS)[number]>("Maintenance")
  const [note, setNote] = useState("")
  const [draft, setDraft] = useState<Span | null>(null)
  const [pending, setPending] = useState<Span | null>(null)
  const [releasing, setReleasing] = useState<(Hold & { roomNumber: string }) | null>(null)
  const drag = useRef<Span | null>(null)
  const endDrag = useRef<() => void>(() => {})

  const load = useCallback(() => {
    call<Tape>("kamra.api.tape_chart", {
      property: getCurrentProperty(),
      start_date: start,
      days: daysInMonth(start),
    })
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e) => setError(serverError(e)))
  }, [start, refreshKey])

  useEffect(load, [load])

  const dates = data?.dates ?? []
  const today = todayIso()
  const beds = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...(data?.rooms ?? [])]
      .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }))
      .filter((r) => !q || r.room_number.toLowerCase().includes(q)
        || (r.room_type_name || r.room_type).toLowerCase().includes(q))
  }, [data, query])

  function cellOf(room: Bed, night: string): { stay?: Stay; hold?: Hold } {
    const stay = room.bookings.find((b) => stayOn(b, night))
    const hold = (room.blocks ?? []).find((k) => coversNight(k.from_date, k.to_date, night))
    return { stay, hold }
  }

  function emptyStretch(room: Bed, i0: number, i1: number) {
    const a = Math.min(i0, i1)
    const b = Math.max(i0, i1)
    for (let i = a; i <= b; i++) {
      const hit = cellOf(room, dates[i])
      if (hit.stay || hit.hold) return false
    }
    return true
  }

  function onDown(room: Bed, i: number, hold?: Hold) {
    setError(null)
    if (hold) {
      drag.current = null
      setDraft(null)
      setPending(null)
      setReleasing({ ...hold, roomNumber: room.room_number })
      return
    }
    const span = { room: room.name, roomNumber: room.room_number, i0: i, i1: i }
    drag.current = span
    setDraft(span)
    setPending(null)
    setReleasing(null)
  }

  function onEnter(room: Bed, i: number) {
    const cur = drag.current
    if (!cur || cur.room !== room.name) return
    const next = { ...cur, i1: i }
    drag.current = next
    setDraft(next)
  }

  function onUp() {
    const cur = drag.current
    drag.current = null
    setDraft(null)
    if (!cur) return
    const room = (data?.rooms ?? []).find((r) => r.name === cur.room)
    if (!room || !emptyStretch(room, cur.i0, cur.i1)) {
      setError(t("Drag only empty nights. A stay or an existing block is in that stretch."))
      return
    }
    setPending({
      ...cur,
      i0: Math.min(cur.i0, cur.i1),
      i1: Math.max(cur.i0, cur.i1),
    })
  }
  endDrag.current = onUp

  useEffect(() => {
    const up = () => endDrag.current()
    window.addEventListener("pointerup", up)
    return () => window.removeEventListener("pointerup", up)
  }, [])

  async function place() {
    if (!pending || !dates.length) return
    setBusy(true)
    setError(null)
    try {
      await call("kamra.api.create_room_block", {
        property: getCurrentProperty(),
        room: pending.room,
        from_date: dates[pending.i0],
        to_date: addDay(dates[pending.i1], 1),
        reason,
        note: note.trim() || undefined,
      })
      setPending(null)
      setNote("")
      load()
    } catch (e) {
      setError(serverError(e))
    } finally {
      setBusy(false)
    }
  }

  async function release() {
    if (!releasing) return
    setBusy(true)
    setError(null)
    try {
      await call("kamra.api.release_room_block", { name: releasing.name })
      setReleasing(null)
      load()
    } catch (e) {
      setError(serverError(e))
    } finally {
      setBusy(false)
    }
  }

  const monthLabel = new Date(`${start}T00:00:00`).toLocaleDateString(uiDateLocale(), {
    month: "long",
    year: "numeric",
  })
  const highlighted = draft ?? pending

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">{t("Block chart")}</h1>
          <p className="text-sm text-zinc-500">
            {t("Every bed, every night of the month. Drag empty nights to hold that bed out of sale.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Bed number")}
            aria-label={t("Bed number")}
            className="w-36 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm"
          />
          <Button variant="outline" aria-label={t("Previous month")} onClick={() => setStart((s) => shiftMonth(s, -1))}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-36 text-center text-sm font-medium capitalize">{monthLabel}</span>
          <Button variant="outline" aria-label={t("Next month")} onClick={() => setStart((s) => shiftMonth(s, 1))}>
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="ghost" onClick={() => setStart(monthStart())}>{t("This month")}</Button>
          <Link to="/room-blocks" className="text-sm font-medium text-brand-700 hover:underline">
            {t("Room Blocks")}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-zinc-200 bg-white" />
          {t("Free")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-sky-200" />
          {t("Stay")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-rose-300 bg-rose-200" />
          {t("Held")}
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
      )}

      <div className="overflow-auto rounded-xl border border-zinc-200">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 w-16 border-b border-r border-zinc-200 bg-zinc-50 px-2 py-2 text-start font-medium text-zinc-500">
                {t("Bed")}
              </th>
              {dates.map((d) => {
                const weekend = [0, 6].includes(new Date(`${d}T00:00:00`).getDay())
                const day = new Date(`${d}T00:00:00`).toLocaleDateString(uiDateLocale(), { weekday: "narrow" })
                return (
                  <th
                    key={d}
                    className={cn(
                      "sticky top-0 z-20 min-w-8 border-b border-l border-zinc-200 px-0.5 py-1 text-center font-medium",
                      d === today ? "bg-brand-50 text-brand-800" : weekend ? "bg-zinc-100 text-zinc-500" : "bg-zinc-50 text-zinc-500",
                    )}
                  >
                    <span className="block text-[10px] font-normal uppercase">{day}</span>
                    {Number(d.slice(8))}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {beds.map((room) => (
              <tr key={room.name}>
                <th
                  className="sticky left-0 z-10 border-b border-r border-zinc-200 bg-white px-2 py-1.5 text-start font-semibold text-zinc-900"
                  title={room.room_type_name || room.room_type}
                >
                  {room.room_number}
                </th>
                {dates.map((d, i) => {
                  const { stay, hold } = cellOf(room, d)
                  const on = highlighted?.room === room.name && i >= Math.min(highlighted.i0, highlighted.i1)
                    && i <= Math.max(highlighted.i0, highlighted.i1)
                  const weekend = [0, 6].includes(new Date(`${d}T00:00:00`).getDay())
                  const tone = stay
                    ? "cursor-default bg-sky-200"
                    : hold
                      ? "bg-rose-200"
                      : on
                        ? "bg-brand-200"
                        : d === today
                          ? "bg-brand-50/60"
                          : weekend
                            ? "bg-zinc-50"
                            : "bg-white"
                  return (
                    <td
                      key={d}
                      onPointerDown={(e) => {
                        if (stay) return
                        e.preventDefault()
                        onDown(room, i, hold)
                      }}
                      onPointerEnter={() => onEnter(room, i)}
                      title={
                        stay
                          ? `${stay.guest_name} · ${translate(stay.status)}`
                          : hold
                            ? `${translate(hold.reason)}${hold.note ? ` · ${hold.note}` : ""} · ${hold.from_date} → ${hold.to_date}`
                            : t("Empty night")
                      }
                      className={cn(
                        "h-8 min-w-8 cursor-pointer border-b border-l border-zinc-100 text-center",
                        tone,
                      )}
                    >
                      {hold && !stay && <Lock className="mx-auto size-3 text-rose-800" aria-hidden />}
                    </td>
                  )
                })}
              </tr>
            ))}
            {data && beds.length === 0 && (
              <tr>
                <td colSpan={dates.length + 1} className="px-3 py-8 text-center text-sm text-zinc-400">
                  {t("No beds match.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pending && (
        <div className="sticky bottom-0 flex flex-wrap items-end gap-3 rounded-xl border border-brand-200 bg-white p-3 shadow-lg">
          <div className="text-sm">
            <p className="font-medium text-zinc-900">
              {t("Bed {n}", { n: pending.roomNumber })}
            </p>
            <p className="text-zinc-500">
              {dates[pending.i0]} – {dates[pending.i1]}
              {" · "}
              {t("Back on sale {date}", { date: addDay(dates[pending.i1], 1) })}
            </p>
          </div>
          <label className="text-sm text-zinc-600">
            {t("Reason")}
            <select
              className="mt-1 block rounded-lg border border-zinc-300 bg-white px-2 py-1.5"
              value={reason}
              onChange={(e) => setReason(e.target.value as (typeof REASONS)[number])}
            >
              {REASONS.map((r) => (
                <option key={r} value={r}>{t(r)}</option>
              ))}
            </select>
          </label>
          <label className="min-w-48 flex-1 text-sm text-zinc-600">
            {t("Note")}
            <input
              className="mt-1 block w-full rounded-lg border border-zinc-300 px-2 py-1.5"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("What is wrong, who asked")}
            />
          </label>
          <Button disabled={busy} onClick={place}>{t("Block these nights")}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>{t("Cancel")}</Button>
        </div>
      )}

      {releasing && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-white p-3 shadow-lg">
          <div className="text-sm">
            <p className="font-medium text-zinc-900">
              {t("Bed {n}", { n: releasing.roomNumber })}
              {" · "}
              {t(releasing.reason)}
            </p>
            <p className="text-zinc-500">
              {releasing.from_date} → {releasing.to_date}
              {releasing.note ? ` · ${releasing.note}` : ""}
            </p>
          </div>
          <Button disabled={busy} onClick={release}>{t("Release block")}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setReleasing(null)}>{t("Cancel")}</Button>
        </div>
      )}
    </div>
  )
}
