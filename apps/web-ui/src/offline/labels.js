// Texts of the outbox items: the operation ("Partita #12 → In molitura") and its object
// ("#12", "P-182", "C0012"), from the label's numbers and codes, never from names.
import { formatKg, formatLiters } from '../lib/format'

export function statusLabel(t, status) {
  return status ? t(`offline.queue_status.${status}`, { defaultValue: status }) : '—'
}

export function operationText(t, item) {
  const label = item?.label
  if (!label?.key) return t('offline.ops.unknown')
  const raw = label.params || {}
  const params = { ...raw }
  if (raw.status) params.status = statusLabel(t, raw.status)
  if (raw.kg != null && raw.kg !== '—') params.kg = formatKg(raw.kg)
  // the oil in its unit (`oil` + `oilUnit`); labels stored before the unit carry `liters`
  const quantity = raw.oil ?? raw.liters
  const hasOil = quantity != null && quantity !== '—'
  if (hasOil) params.oil = raw.oilUnit === 'kg' ? formatKg(quantity) : formatLiters(quantity)
  else params.oil = '—'
  delete params.liters
  delete params.oilUnit
  const text = t(label.key, params)
  // a completion with its oil: "Partita #12 → Pronta, 52,4 L" (or "48,1 kg")
  return hasOil && label.key === 'offline.ops.set_status' ? `${text}, ${params.oil}` : text
}

export function operationObject(item) {
  const params = item?.label?.params || {}
  const parts = []
  if (params.number !== undefined) parts.push(`#${params.number}`)
  if (params.weighing !== undefined && params.weighing !== '—') parts.push(`P-${params.weighing}`)
  if (params.customer !== undefined && params.customer !== '—') parts.push(String(params.customer))
  return parts.join(' · ') || '—'
}
