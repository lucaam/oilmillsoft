import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { EuiBadge, EuiButtonEmpty, EuiFlexGroup, EuiFlexItem, EuiToolTip } from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import SianManualModal from './SianManualModal'
import { STATUS_COLORS, kgText, paths, sianErrorText } from './sianApi'

// The SIAN side of the reconciliation (§5.5, §9.3 "Riconciliazione", §9.5): the registry's
// column of a partita and the actions of the items MILLING_WITHOUT_SIAN and SIAN_OIL_MISMATCH.
// No rule ties the SIAN to the fiscal documents: these only point at the registry.
export const SIAN_RECON_ACTIONS = Object.freeze(['create_sian_draft', 'open_sian_line', 'record_manual_sian'])
const ACTION_CAPABILITY = Object.freeze({ create_sian_draft: 'sian.rebuild', open_sian_line: 'sian.read', record_manual_sian: 'sian.confirm' })

const REGISTRY = '/sian_registry'
// The registry on the partita's lines, with the line's flyout when the item names one.
export function registryLink({ ticketId, operationId } = {}) {
  const query = new URLSearchParams({ tab: 'all' })
  if (ticketId) query.set('ticket_id', String(ticketId))
  if (operationId) query.set('operation', String(operationId))
  return `${REGISTRY}?${query}`
}

// The kg the registry has for the partita, by the state of its key's head: what is accepted,
// else what is sent, confirmed or in draft (strings from the API, formatted).
export function sianKg(sian) {
  if (!sian) return null
  for (const key of ['accepted_kg', 'exported_kg', 'confirmed_kg', 'draft_kg']) {
    if (sian[key] !== null && sian[key] !== undefined) return { key, kg: sian[key] }
  }
  return null
}

// The SIAN cell of a partita (`recon-cell-sian`): the kg and the state of its registration, a
// link to the registry (`recon-sian-open`); "—" with the reason when the registry is not there.
export function SianReconCell({ sian, available, ticketId, user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  if (!available || sian?.available === false) {
    return (
      <EuiToolTip content={t('reconciliation.sian_unavailable')} anchorProps={{ 'data-test-subj': 'recon-sian-unavailable' }}>
        <span tabIndex={0}>—</span>
      </EuiToolTip>
    )
  }
  const value = sianKg(sian)
  return (
    <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap data-test-subj="recon-cell-sian">
      <EuiFlexItem grow={false}><span data-test-subj="recon-sian-kg">{value ? kgText(value.kg) : '—'}</span></EuiFlexItem>
      <EuiFlexItem grow={false}>
        {sian?.status ? (
          <EuiBadge color={STATUS_COLORS[sian.status] ?? 'default'} data-test-subj="recon-sian-status" data-status={sian.status}>
            {t(`sian.statuses.${sian.status}`, { defaultValue: sian.status })}
          </EuiBadge>
        ) : (
          <EuiBadge color="danger" data-test-subj="recon-sian-status" data-status="none">{t('reconciliation.sian_none')}</EuiBadge>
        )}
      </EuiFlexItem>
      {can(user, 'sian.read') && (sian?.operation_id || ticketId) && (
        <EuiFlexItem grow={false}>
          <EuiButtonEmpty size="xs" iconType="popout" onClick={() => navigate(registryLink({ ticketId, operationId: sian?.operation_id }))} data-test-subj="recon-sian-open">
            {t('reconciliation.sian_open')}
          </EuiButtonEmpty>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}

// The SIAN actions of an item, for the reconciliation page: allowed(name) says whether the user
// may take it (create_sian_draft: sian.rebuild; open_sian_line: sian.read; record_manual_sian:
// sian.confirm); run(name, item) takes it: a rebuild of the partita (POST /sian/operations/rebuild/
// {ticket_id}), the registry on the line or the partita, the manual entry on the item's source
// key. `modal` is rendered by the page; onDone(message) after a write the server accepted, onError(message).
export function useSianReconActions({ user, onDone, onError }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [manual, setManual] = useState(null) // the item
  const [busy, setBusy] = useState(null)
  const allowed = (name) => SIAN_RECON_ACTIONS.includes(name) && can(user, ACTION_CAPABILITY[name])

  const run = async (name, item) => {
    if (!allowed(name)) return
    const ticketId = item?.ticket?.id ?? null
    if (name === 'open_sian_line') {
      navigate(registryLink({ ticketId, operationId: item?.details?.operation_id }))
      return
    }
    if (name === 'record_manual_sian') {
      setManual(item)
      return
    }
    if (busy) return
    setBusy(item.id)
    try {
      const counts = await apiFetch(paths.rebuild, { method: 'POST', body: ticketId ? { ticket_id: ticketId } : {} })
      onDone?.(t('reconciliation.sian_rebuilt', { created: counts?.created ?? 0, existing: counts?.existing ?? 0 }))
    } catch (err) {
      onError?.(sianErrorText(err, 'reconciliation.sian_rebuild_failed'))
    } finally {
      setBusy(null)
    }
  }

  const modal = manual ? (
    <SianManualModal
      sourceKey={manual.details?.source_key ?? ''}
      editableKey={!manual.details?.source_key}
      onCancel={() => setManual(null)}
      onDone={() => {
        setManual(null)
        onDone?.(t('sian.manual.done'))
      }}
    />
  ) : null

  return { allowed, run, modal, busy }
}
