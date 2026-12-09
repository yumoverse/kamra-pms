import { t as translate, useUILanguage } from "../lib/i18n"
import { NATIONALITIES } from "../lib/nationalities"

/** Nationality dropdown. Country names stay in English so they are not
 * pulled through the cuisine dictionary ("Indian", "Chinese"). */
export default function NationalityField(props: {
  value: string
  onChange: (value: string) => void
  className?: string
  id?: string
}) {
  useUILanguage()
  const current = props.value.trim()
  const extra = current && !NATIONALITIES.includes(current) ? [current] : []
  return (
    <select
      id={props.id}
      aria-label={translate("Nationality")}
      className={props.className}
      value={current}
      onChange={(e) => props.onChange(e.target.value)}
    >
      <option value="">{translate("Select")}</option>
      {extra.map((n) => (
        <option key={n} value={n}>{n}</option>
      ))}
      {NATIONALITIES.map((n) => (
        <option key={n} value={n}>{n}</option>
      ))}
    </select>
  )
}
