import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Checkbox, Group, Loader, Modal, Stack, Text, TextInput } from '@mantine/core'
import { IconDeviceFloppy, IconTrash } from '@tabler/icons-react'
import { apiFetch, describeError } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'

// One cultivar: rename, turn off (it stays on the weighings that have it), delete (only one
// that no weighing uses: the server answers 409 cultivar_in_use otherwise).
function CultivarRow({ cultivar, onChanged }) {
  const { t } = useTranslation()
  const [name, setName] = useState(cultivar.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const clean = name.trim()
  const renamed = clean !== '' && clean !== cultivar.name

  const run = async (request, fallbackKey, doneKey) => {
    setBusy(true)
    setError(null)
    try {
      await request()
      notify.success(t(doneKey, { name: clean || cultivar.name }))
      await onChanged()
    } catch (failure) {
      setError(describeError(failure, t(fallbackKey)))
    } finally {
      setBusy(false)
    }
  }
  const patch = (body) => apiFetch(`/cultivars/${cultivar.id}/`, { method: 'PATCH', body })

  return (
    <Stack gap={4} data-test-subj={`cultivar-row-${cultivar.id}`}>
      <Group gap="xs" wrap="nowrap" align="flex-end">
        <TextInput
          flex={1}
          label={t('provenance.cultivars.name')}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.currentTarget.value)}
          disabled={busy}
          data-test-subj={`cultivar-name-${cultivar.id}`}
        />
        <OnlineOnly showReason={false}>
          <ActionIcon
            variant="light"
            aria-label={t('provenance.cultivars.rename')}
            disabled={!renamed || busy}
            onClick={() => run(() => patch({ name: clean }), 'provenance.cultivars.save_failed', 'provenance.cultivars.renamed')}
            data-test-subj={`cultivar-rename-${cultivar.id}`}
          >
            <IconDeviceFloppy size={18} />
          </ActionIcon>
        </OnlineOnly>
        <OnlineOnly showReason={false}>
          <ActionIcon
            variant="subtle"
            color="red"
            aria-label={t('provenance.cultivars.delete')}
            disabled={busy || confirming}
            onClick={() => setConfirming(true)}
            data-test-subj={`cultivar-delete-${cultivar.id}`}
          >
            <IconTrash size={18} />
          </ActionIcon>
        </OnlineOnly>
      </Group>
      {confirming && (
        <Group gap="xs">
          <Text size="sm">{t('provenance.cultivars.delete_confirm', { name: cultivar.name })}</Text>
          <Button size="xs" variant="default" onClick={() => setConfirming(false)} disabled={busy} data-autofocus data-test-subj={`cultivar-delete-cancel-${cultivar.id}`}>
            {t('common.cancel')}
          </Button>
          <Button
            size="xs"
            color="red"
            loading={busy}
            onClick={async () => {
              await run(() => apiFetch(`/cultivars/${cultivar.id}/`, { method: 'DELETE' }), 'provenance.cultivars.delete_failed', 'provenance.cultivars.deleted')
              setConfirming(false)
            }}
            data-test-subj={`cultivar-delete-confirm-${cultivar.id}`}
          >
            {t('provenance.cultivars.delete')}
          </Button>
        </Group>
      )}
      <OnlineOnly showReason={false}>
        <Checkbox
          label={t('provenance.cultivars.active')}
          checked={cultivar.is_active}
          disabled={busy}
          onChange={(event) => {
            const active = event.currentTarget.checked
            run(() => patch({ is_active: active }), 'provenance.cultivars.save_failed', active ? 'provenance.cultivars.activated' : 'provenance.cultivars.deactivated')
          }}
          aria-checked={cultivar.is_active}
          data-test-subj={`cultivar-active-${cultivar.id}`}
        />
      </OnlineOnly>
      <ErrorAlert error={error} data-test-subj={`cultivar-error-${cultivar.id}`} />
    </Stack>
  )
}

// The cultivars of the mill, for administrators (cultivars.write). `onChanged` after every change:
// the provenance drawer reads its list again.
export default function CultivarsModal({ onClose, onChanged }) {
  const { t } = useTranslation()
  const [cultivars, setCultivars] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const list = await apiFetch('/cultivars/')
      setCultivars(Array.isArray(list) ? list : [])
    } catch (failure) {
      setError(describeError(failure, t('provenance.cultivars.load_failed')))
    }
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  const changed = async () => {
    await load()
    onChanged?.()
  }

  return (
    <Modal opened onClose={onClose} title={t('provenance.cultivars.title')} attributes={{ content: { 'data-test-subj': 'cultivars-modal' } }}>
      <Stack gap="md">
        <ErrorAlert error={error} onRetry={load} data-test-subj="cultivars-load-error" />
        {!error && cultivars === null && <Loader size="sm" />}
        {cultivars?.length === 0 && <Text size="sm" c="dimmed">{t('provenance.cultivars.none')}</Text>}
        {cultivars?.map((cultivar) => <CultivarRow key={`${cultivar.id}-${cultivar.name}-${cultivar.is_active}`} cultivar={cultivar} onChanged={changed} />)}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} data-test-subj="cultivars-close">{t('provenance.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
