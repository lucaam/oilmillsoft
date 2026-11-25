import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { kgText, sianErrorText } from './sianApi'

// The capacity in kg of a tank (ADM-4: the SIAN container registry ANAGSILO asks for it;
// StorageTank.capacity_kg, null when not set), written by the STAFF on the tanks page, never on the
// tablet's form. A decimal with at most 2 decimals, greater than zero.

// "1.234,5" is not accepted; "916", "916.5", "916,50" -> "916.00", "916.50"; '' -> null (cleared);
// undefined when it is not a valid capacity.
export function parseCapacityKg(value) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (text === '') return null
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return undefined
  const normalized = `${BigInt(match[1])}.${(match[2] ?? '').padEnd(2, '0')}`
  return normalized === '0.00' ? undefined : normalized
}

function CapacityModal({ tank, onClose, onSaved }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(tank.capacity_kg ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const parsed = parseCapacityKg(value)
  const unchanged = parsed === (tank.capacity_kg ?? null)
  const save = async () => {
    if (busy || parsed === undefined || unchanged) return
    setBusy(true)
    setError('')
    try {
      onSaved(await apiFetch(`/storage-tanks/${tank.id}/`, { method: 'PATCH', body: { capacity_kg: parsed } }))
    } catch (err) {
      setError(sianErrorText(err, 'sian.tanks.save_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiModal onClose={onClose} data-test-subj="sian-tank-capacity-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.tanks.capacity_title', { tank: tank.code })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('sian.tanks.capacity_help')}</p></EuiText>
        <EuiFormRow label={t('sian.tanks.capacity_kg')} isInvalid={parsed === undefined} error={parsed === undefined ? t('sian.tanks.capacity_invalid') : undefined}>
          <EuiFieldText inputMode="decimal" append="kg" value={value} isInvalid={parsed === undefined} onChange={(event) => setValue(event.target.value)}
            data-test-subj="sian-tank-capacity-input" />
        </EuiFormRow>
        {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-tank-capacity-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="sian-tank-capacity-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy || parsed === undefined || unchanged} onClick={save} data-test-subj="sian-tank-capacity-save">
            {t('sian.tanks.save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The cell of the tanks list (`tanks-capacity-kg-<code>`): the capacity in kg and, for the STAFF
// (can(user, 'sian.edit')), the pencil that changes it (`tanks-capacity-kg-edit`).
// Props: { tank, user, onSaved(tank) }
export function TankCapacityKgCell({ tank, user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [open, setOpen] = useState(false)
  return (
    <EuiFlexGroup gutterSize="xs" alignItems="center" justifyContent="flexEnd" responsive={false}>
      <EuiFlexItem grow={false}><span data-test-subj={`tanks-capacity-kg-${tank.code}`}>{kgText(tank.capacity_kg)}</span></EuiFlexItem>
      {can(user, 'sian.edit') && (
        <EuiFlexItem grow={false}>
          <EuiButtonIcon iconType="pencil" size="xs" isDisabled={offline.disabled} aria-label={t('sian.tanks.capacity_edit', { tank: tank.code })}
            onClick={() => setOpen(true)} data-test-subj="tanks-capacity-kg-edit" />
        </EuiFlexItem>
      )}
      {open && <CapacityModal tank={tank} onClose={() => setOpen(false)} onSaved={(saved) => { setOpen(false); onSaved?.(saved) }} />}
    </EuiFlexGroup>
  )
}
