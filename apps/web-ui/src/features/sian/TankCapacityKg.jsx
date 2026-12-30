import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core'
import { IconPencil } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert } from '../../ui'
import { kgText, sianErrorText } from './sianApi'

// The capacity in kg of a tank (the SIAN container registry ANAGSILO asks for it;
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
    <Modal opened onClose={onClose} title={t('sian.tanks.capacity_title', { tank: tank.code })} attributes={{ content: { 'data-test-subj': 'sian-tank-capacity-modal' } }}>
      <Stack gap="sm">
        <Text size="sm">{t('sian.tanks.capacity_help')}</Text>
        <DecimalInput label={t('sian.tanks.capacity_kg')} unit="kg" value={value} onChange={setValue}
          error={parsed === undefined ? t('sian.tanks.capacity_invalid') : undefined} data-test-subj="sian-tank-capacity-input" />
        <ErrorAlert error={error} data-test-subj="sian-tank-capacity-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj="sian-tank-capacity-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={busy || parsed === undefined || unchanged} onClick={save} data-test-subj="sian-tank-capacity-save">
              {t('sian.tanks.save')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The cell of the tanks list (`tanks-capacity-kg-<code>`): the capacity in kg and, for the STAFF
// (can(user, 'sian.edit')), the pencil that changes it (`tanks-capacity-kg-edit`).
export function TankCapacityKgCell({ tank, user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [open, setOpen] = useState(false)
  return (
    <Group gap={4} justify="flex-end" wrap="nowrap">
      <span data-test-subj={`tanks-capacity-kg-${tank.code}`}>{kgText(tank.capacity_kg)}</span>
      {can(user, 'sian.edit') && (
        <ActionIcon variant="subtle" size="sm" disabled={offline.disabled} aria-label={t('sian.tanks.capacity_edit', { tank: tank.code })}
          onClick={() => setOpen(true)} data-test-subj="tanks-capacity-kg-edit">
          <IconPencil size={14} />
        </ActionIcon>
      )}
      {open && <CapacityModal tank={tank} onClose={() => setOpen(false)} onSaved={(saved) => { setOpen(false); onSaved?.(saved) }} />}
    </Group>
  )
}
