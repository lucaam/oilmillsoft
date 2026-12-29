import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Stack, Text } from '@mantine/core'
import { IconDeviceFloppy } from '@tabler/icons-react'
import { apiFetch, describeError, errorCodeMessage } from '../../lib/api'
import { formatWeight } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import ReasonField, { reasonBody, reasonRefusal } from './ReasonField'
import { decimalInput, isDecimal, toUnits, unitsText } from './weighingMath'

const KG = 3

// The correction of a weighing's weights, in the detail drawer: the tare, the net following as
// gross − tare; a row without a gross (an old import) corrects its net. Online only, with
// If-Match on the version shown: the server answers 412 when the weighing changed meanwhile.
export default function WeightsEditor({ weighing, onSaved, onCancel }) {
  const { t } = useTranslation()
  const byTare = weighing.gross_kg !== null && weighing.gross_kg !== undefined && weighing.gross_kg !== ''
  const field = byTare ? 'tare_kg' : 'net_kg'
  const [value, setValue] = useState(String(weighing[field] ?? ''))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(null)
  // the version the correction was typed on: a refresh meanwhile makes the save a 412
  const [version, setVersion] = useState(weighing.version ?? null)
  const latest = useRef(weighing)
  latest.current = weighing

  const gross = byTare ? toUnits(weighing.gross_kg, KG) : null
  const typed = isDecimal(value, KG) ? toUnits(decimalInput(value), KG) : null
  const fieldError = (() => {
    if (value === '') return null
    if (typed === null) return t('weighings_lifecycle.weights_invalid')
    if (byTare && typed > gross) return t('weighings_lifecycle.tare_over_gross')
    if (!byTare && typed <= 0n) return t('weighings_lifecycle.net_positive')
    return null
  })()
  const valid = value !== '' && fieldError === null
  const net = byTare && typed !== null && typed <= gross ? unitsText(gross - typed, KG) : null

  const save = async (event) => {
    event.preventDefault()
    if (!valid || saving) return
    setSaving(true)
    setError(null)
    setReasonError(null)
    try {
      await apiFetch(`/weighings/${weighing.id}/`, { method: 'PATCH', body: { [field]: decimalInput(value), ...reasonBody(reason) }, ifMatch: version })
      notify.success(t('weighings_lifecycle.weights_saved'))
      onSaved?.()
    } catch (saveError) {
      const onReason = reasonRefusal(t, saveError)
      if (onReason) {
        setReasonError(onReason)
        return
      }
      setError(saveError?.code === 'version_mismatch'
        ? errorCodeMessage('version_mismatch') ?? describeError(saveError, t('weighings_lifecycle.weights_save_failed'))
        : describeError(saveError, t('weighings_lifecycle.weights_save_failed')))
      if (saveError?.code === 'version_mismatch') {
        // the next save goes on the weighing the page reads again
        setVersion(saveError.data?.current_version ?? latest.current.version ?? null)
        onSaved?.({ conflict: true })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Paper withBorder p="sm" data-test-subj="weighing-weights-editor">
      <form onSubmit={save} noValidate>
        <Stack gap="sm">
          <Group gap="md" align="flex-start" wrap="wrap">
            <DecimalInput
              flex={1}
              miw="10rem"
              label={t(byTare ? 'weighings.tare_kg' : 'weighings.net_kg')}
              unit="kg"
              value={value}
              onChange={(text) => {
                setValue(text)
                setError(null)
              }}
              error={fieldError}
              data-test-subj="weighing-weights-value"
            />
            {byTare && (
              <Stack gap={0} pt={4}>
                <Text size="xs" c="dimmed">{t('weighings_lifecycle.net_after')}</Text>
                <Text fw={700} data-test-subj="weighing-weights-net" data-net-kg={net ?? ''}>{net ? `${formatWeight(net)} kg` : '—'}</Text>
              </Stack>
            )}
          </Group>
          <ReasonField value={reason} error={reasonError} disabled={saving} onChange={(text) => { setReason(text); setReasonError(null) }}
            data-test-subj="weighing-weights-reason" />
          <ErrorAlert error={error} data-test-subj="weighing-weights-error" />
          <Group gap="sm">
            <Button variant="default" onClick={onCancel} disabled={saving} data-test-subj="weighing-weights-cancel">{t('common.cancel')}</Button>
            <OnlineOnly>
              <Button variant="light" type="submit" leftSection={<IconDeviceFloppy size={16} />} loading={saving} disabled={!valid} data-test-subj="weighing-weights-save">
                {t('weighings_lifecycle.weights_save')}
              </Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}
