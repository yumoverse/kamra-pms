/** One calendar month: which room was occupied on which day.
 *  Click an empty night (or the room number) to place a guest whose stay
 *  covers those dates. The write is move_reservation, rate kept as it is. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useOutletContext } from "react-router-dom"
import { ChevronLeft, ChevronRight, Lock } from "lucide-react"
import type { ShellContext } from "../AppShell"
import { call, getCurrentProperty, serverError } from "../lib/api"
import { Button } from "../components/ui/button"
import { cn } from "../lib/utils"
import { useT, t as translate, uiDateLocale } from "../lib/i18n"

interface Stay {
  name: string
  guest_name: string
  status: string
  room_type: string
  room_type_name?: string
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

interface Board {
  start: string
  end: string
  dates: string[]
  rooms: Bed[]
  unassigned: Stay[]
}

function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function monthStart(iso: string) {
  return `${iso.slice(0, 7)}-01`
}

function shiftMonth(iso: string, n: number) {
  const d = new Date(`${monthStart(iso)}T00:00:00`)
  d.setMonth(d.getMonth() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`
}

function coversNight(from: string, to: string, night: string) {
  return from <= night && night < to
}

function stayOn(b: Stay, night: string) {
  if (b.is_day_use) return b.check_in_date === night
  return b.check_in_date <= night && night < b.check_out_date
}

function coversRange(b: Stay, from: string, to: string) {
  if (b.is_day_use) return from === to && b.check_in_date === from
  return b.check_in_date <= from && to < b.check_out_date
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ""
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function shortDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(uiDateLocale(), {
    day: "numeric", month: "short", year: "numeric",
  })
}

const tone: Record<string, string> = {
  "Checked In": "bg-emerald-300 text-emerald-950",
  Confirmed: "bg-sky-200 text-sky-950",
  "Checked Out": "bg-zinc-300 text-zinc-800",
}

export default function Blokaj() {
  const { t, tn } = useT()
  const { refreshKey } = useOutletContext<ShellContext>()
  const [end, setEnd] = useState(() => monthStart(todayIso()))
  const [data, setData] = useState<Board | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState("")
  const [draft, setDraft] = useState<{ room: string; i0: number; i1: number } | null>(null)
  const [range, setRange] = useState<{ room: string; i0: number; i1: number } | null>(null)
  const [roomOnly, setRoomOnly] = useState<string | null>(null)
  const [openStay, setOpenStay] = useState<{ room: string; stay: Stay } | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const drag = useRef<{ room: string; i0: number; i1: number } | null>(null)
  const endDrag = useRef<() => void>(() => {})

  const load = useCallback(() => {
    call<Board>("kamra.api.blokaj_chart", {
      property: getCurrentProperty(),
      end_date: end,
    })
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e) => setError(serverError(e)))
  }, [end, refreshKey])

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

  function clearPick() {
    setRange(null)
    setRoomOnly(null)
    setOpenStay(null)
    setChosen(null)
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

  function onDown(room: Bed, i: number) {
    const hit = cellOf(room, dates[i])
    setError(null)
    if (hit.stay) {
      drag.current = null
      setDraft(null)
      setRange(null)
      setRoomOnly(null)
      setChosen(null)
      setOpenStay({ room: room.name, stay: hit.stay })
      return
    }
    if (hit.hold) return
    const span = { room: room.name, i0: i, i1: i }
    drag.current = span
    setDraft(span)
    setOpenStay(null)
    setRoomOnly(null)
    setChosen(null)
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
    const i0 = Math.min(cur.i0, cur.i1)
    const i1 = Math.max(cur.i0, cur.i1)
    if (!room || !emptyStretch(room, i0, i1)) {
      setRange(null)
      setError(t("Drag only empty nights. A stay or a block is in that stretch."))
      return
    }
    setRange({ room: cur.room, i0, i1 })
    setChosen(null)
  }
  endDrag.current = onUp

  useEffect(() => {
    const up = () => endDrag.current()
    window.addEventListener("pointerup", up)
    return () => window.removeEventListener("pointerup", up)
  }, [])

  const activeRoom = (data?.rooms ?? []).find((r) => r.name === (range?.room || roomOnly || openStay?.room))
  const from = range ? dates[range.i0] : ""
  const to = range ? dates[range.i1] : ""

  function roomFreeFor(room: Bed, stay: Stay) {
    for (const d of dates) {
      if (!stayOn(stay, d)) continue
      const hit = cellOf(room, d)
      if (hit.stay || hit.hold) return false
    }
    return true
  }

  const candidates = useMemo(() => {
    if (!data || !activeRoom || openStay) return []
    return data.unassigned.filter((s) => {
      if (range && !coversRange(s, from, to)) return false
      if (!range && !dates.some((d) => stayOn(s, d))) return false
      return true
    })
  }, [data, activeRoom, openStay, range, from, to, dates])

  async function assign(stay: Stay) {
    if (!activeRoom) return
    setBusy(true)
    setError(null)
    try {
      await call("kamra.api.move_reservation", {
        reservation: stay.name,
        new_room: activeRoom.name,
        reason: "Assigned from Room Chart",
        rate_mode: "source",
      })
      clearPick()
      load()
    } catch (e) {
      setError(serverError(e))
    } finally {
      setBusy(false)
    }
  }

  const highlighted = draft ?? range

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">{t("Room Chart")}</h1>
          <p className="max-w-xl text-sm text-zinc-500">
            {t("One month, room by room, from the first day to the last. A filled night is a stay. Click an empty night to place the guest whose stay covers those dates.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Room number")}
            aria-label={t("Room number")}
            className="w-36 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm"
          />
          <Button variant="outline" aria-label={t("Earlier")} onClick={() => { setEnd((s) => shiftMonth(s, -1)); clearPick() }}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-52 text-center text-sm font-medium">
            {data ? `${shortDate(data.start)} – ${shortDate(data.end)}` : t("This month")}
          </span>
          <Button variant="outline" aria-label={t("Later")} onClick={() => { setEnd((s) => shiftMonth(s, 1)); clearPick() }}>
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="ghost" onClick={() => { setEnd(monthStart(today)); clearPick() }}>{t("Today")}</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-zinc-200 bg-white" />
          {t("Empty")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-emerald-300" />
          {t("In house")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-sky-200" />
          {t("Confirmed")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-zinc-300" />
          {t("Checked out")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-rose-300 bg-rose-200" />
          {t("Blocked")}
        </span>
        {data && data.unassigned.length > 0 && (
          <span className="text-zinc-700">
            {tn(data.unassigned.length, "{n} guest still needs a room", "{n} guests still need a room")}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
      )}

      <div className="flex justify-center">
      <div className="max-w-full overflow-auto rounded-xl border border-zinc-200">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 w-16 border-b border-r border-zinc-200 bg-zinc-50 px-2 py-2 text-start font-medium text-zinc-500">
                {t("Room")}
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
                  className={cn(
                    "sticky left-0 z-10 cursor-pointer border-b border-r border-zinc-200 bg-white px-2 py-1.5 text-start font-semibold text-zinc-900 hover:bg-brand-50",
                    (range?.room === room.name || roomOnly === room.name) && "bg-brand-50",
                  )}
                  title={room.room_type_name || room.room_type}
                  onClick={() => {
                    setError(null)
                    setDraft(null)
                    setRange(null)
                    setOpenStay(null)
                    setChosen(null)
                    setRoomOnly(room.name)
                  }}
                >
                  {room.room_number}
                </th>
                {dates.map((d, i) => {
                  const { stay, hold } = cellOf(room, d)
                  const on = highlighted?.room === room.name
                    && i >= Math.min(highlighted.i0, highlighted.i1)
                    && i <= Math.max(highlighted.i0, highlighted.i1)
                  const weekend = [0, 6].includes(new Date(`${d}T00:00:00`).getDay())
                  const filled = stay ? tone[stay.status] || "bg-sky-200" : ""
                  return (
                    <td
                      key={d}
                      onPointerDown={(e) => {
                        if (stay || !hold) e.preventDefault()
                        onDown(room, i)
                      }}
                      onPointerEnter={() => onEnter(room, i)}
                      title={
                        stay
                          ? `${stay.guest_name} · ${translate(stay.status)} · ${stay.check_in_date} → ${stay.check_out_date}`
                          : hold
                            ? `${translate(hold.reason)}${hold.note ? ` · ${hold.note}` : ""}`
                            : t("Empty night")
                      }
                      className={cn(
                        "h-8 min-w-8 border-b border-l border-zinc-100 text-center text-[10px] font-semibold",
                        stay ? "cursor-pointer" : hold ? "cursor-default" : "cursor-pointer",
                        filled,
                        !stay && hold && "bg-rose-200",
                        !stay && !hold && on && "bg-brand-200",
                        !stay && !hold && !on && d === today && "bg-brand-50/60",
                        !stay && !hold && !on && d !== today && weekend && "bg-zinc-50",
                        !stay && !hold && !on && d !== today && !weekend && "bg-white",
                      )}
                    >
                      {stay ? initials(stay.guest_name || "") : hold ? <Lock className="mx-auto size-3 text-rose-800" aria-hidden /> : null}
                    </td>
                  )
                })}
              </tr>
            ))}
            {data && beds.length === 0 && (
              <tr>
                <td colSpan={dates.length + 1} className="px-3 py-8 text-center text-sm text-zinc-400">
                  {t("No rooms match.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </div>

      {openStay && activeRoom && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-lg">
          <div className="text-sm">
            <p className="font-medium text-zinc-900">
              {t("Room {n}", { n: activeRoom.room_number })}
              {" · "}
              {openStay.stay.guest_name}
            </p>
            <p className="text-zinc-500">
              {translate(openStay.stay.status)}
              {" · "}
              {openStay.stay.check_in_date} → {openStay.stay.check_out_date}
            </p>
          </div>
          <Link
            to={`/reservations?open=${encodeURIComponent(openStay.stay.name)}`}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Open reservation")}
          </Link>
          <Button variant="ghost" onClick={clearPick}>{t("Close")}</Button>
        </div>
      )}

      {(range || roomOnly) && activeRoom && !openStay && (
        <div className="sticky bottom-0 rounded-xl border border-brand-200 bg-white p-3 shadow-lg">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm">
              <p className="font-medium text-zinc-900">
                {t("Room {n}", { n: activeRoom.room_number })}
                {range ? ` · ${from}${from === to ? "" : ` – ${to}`}` : ""}
              </p>
              <p className="text-zinc-500">
                {t("Pick the guest staying these dates. The whole stay moves into this room and the rate stays as it is.")}
              </p>
            </div>
            <Button variant="ghost" disabled={busy} onClick={clearPick}>{t("Cancel")}</Button>
          </div>
          {candidates.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-500">
              {t("No guest is waiting for these dates. A stay has to exist first, with no room assigned yet.")}
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {candidates.map((s) => {
                const free = roomFreeFor(activeRoom, s)
                const on = chosen === s.name
                return (
                  <li key={s.name} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2">
                    <button
                      type="button"
                      disabled={!free || busy}
                      onClick={() => setChosen(s.name)}
                      className={cn(
                        "min-w-0 flex-1 text-start text-sm",
                        free ? "cursor-pointer" : "cursor-not-allowed opacity-50",
                        on && "font-medium",
                      )}
                    >
                      <span className="text-zinc-900">{s.guest_name}</span>
                      <span className="mt-0.5 block text-xs text-zinc-500">
                        {translate(s.status)}
                        {" · "}
                        {s.room_type_name || s.room_type}
                        {" · "}
                        {s.check_in_date} → {s.check_out_date}
                        {!free && ` · ${t("This room is taken on another night of the stay.")}`}
                      </span>
                    </button>
                    <Button disabled={!free || !on || busy} onClick={() => assign(s)}>
                      {t("Assign to this room")}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
