/*  The stay note (special requests) shown the moment a reservation card
    opens, so the desk sees it before anything else. Dismissing it leaves
    the card open; the next time that card is opened, the note comes back. */

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { FileText } from "lucide-react"
import { Button } from "./ui/button"
import { t as translate, useUILanguage } from "../lib/i18n"

export default function StayNotePopup({
  note,
  onClose,
}: {
  note: string
  onClose: () => void
}) {
  useUILanguage()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="stay-note-title"
    >
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-2xl">
        <div className="flex items-center gap-2 text-amber-950">
          <FileText className="size-4 shrink-0" aria-hidden />
          <h2 id="stay-note-title" className="text-base font-semibold">
            {translate("Special requests")}
          </h2>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-amber-950">{note}</p>
        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>{translate("Close")}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
