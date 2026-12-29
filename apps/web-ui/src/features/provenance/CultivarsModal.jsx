import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Checkbox, Group, Loader, Modal, Stack, Text, TextInput } from '@mantine/core'
import { IconDeviceFloppy, IconTrash } from '@tabler/icons-react'
import { apiFetch, describeError } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'

// One cultivar: rename it (asking first), or create a new one and turn this off; turn off (it
// stays on its weighings); delete. One in use (`in_use`: deliveries, contracts) keeps its name
// and is never deleted (409 cultivar_in_use): only the new one and the turning off are offered.
function CultivarRow({ cultivar, onChanged }) {
  const { t } = useTranslation()
  const used = cultivar.in_use !== false
  const [name, setName] = useState(cultivar.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirming, setConfirming] = useState(null) // 'rename' | 'delete'
  const clean = name.trim()
  const renamed = clean !== '' && clean !== cultivar.name

  const run = async (request, fallbackKey, doneKey, inUseKey) => {
    setBusy(true)
    setError(null)
    try {
      await request()
      notify.success(t(doneKey, { name: clean || cultivar.name }))
      await onChanged()
    } catch (failure) {
      setError(failure?.halfDone
        ?? (inUseKey && failure?.code === 'cultivar_in_use' ? t(inUseKey, { name: cultivar.name }) : describeError(failure, t(fallbackKey))))
    } finally {
      setBusy(false)
    }
  }
  const patch = (body) => apiFetch(`/cultivars/${cultivar.id}/`, { method: 'PATCH', body })
  const replace = () => run(async () => {
    await apiFetch('/cultivars/', { method: 'POST', body: { name: clean } })
    try {
      await patch({ is_active: false })
    } catch (failure) {
      await onChanged() // the new one exists: the list shows it
      // the new one was created: only the old one is still active, and that is said
      throw Object.assign(new Error('replace_half_done'), {
        halfDone: t('provenance.cultivars.replace_half_done', { name: clean, old: cultivar.name, reason: describeError(failure, t('provenance.cultivars.save_failed')) }),
      })
    }
  }, 'provenance.cultivars.replace_failed', 'provenance.cultivars.replaced')

  return (
    <Stack gap={4} data-test-subj={`cultivar-row-${cultivar.id}`}>
      <Group gap="xs" wrap="nowrap" align="flex-end">
        <TextInput
          flex={1}
          label={t('provenance.cultivars.name')}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.currentTarget.value)}
          disabled={busy || confirming === 'rename'}
          data-test-subj={`cultivar-name-${cultivar.id}`}
        />
        <OnlineOnly showReason={false}>
          <ActionIcon
            variant="light"
            aria-label={t('provenance.cultivars.rename')}
            disabled={!renamed || busy || confirming !== null}
            onClick={() => setConfirming('rename')}
            data-test-subj={`cultivar-rename-${cultivar.id}`}
          >
            <IconDeviceFloppy size={18} />
          </ActionIcon>
        </OnlineOnly>
        {!used && (
          <OnlineOnly showReason={false}>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label={t('provenance.cultivars.delete')}
              disabled={busy || confirming !== null}
              onClick={() => setConfirming('delete')}
              data-test-subj={`cultivar-delete-${cultivar.id}`}
            >
              <IconTrash size={18} />
            </ActionIcon>
          </OnlineOnly>
        )}
      </Group>
      {confirming === 'rename' && (
        <Stack gap="xs">
          <Text size="sm" data-test-subj={`cultivar-rename-question-${cultivar.id}`}>
            {t(used ? 'provenance.cultivars.rename_in_use' : 'provenance.cultivars.rename_question', { name: cultivar.name })}
          </Text>
          <Group gap="xs">
            <Button size="xs" variant="default" onClick={() => { setConfirming(null); setError(null) }} disabled={busy} data-test-subj={`cultivar-rename-cancel-${cultivar.id}`}>
              {t('common.cancel')}
            </Button>
            <Button size="xs" variant={used ? 'light' : 'default'} loading={busy} onClick={replace} data-test-subj={`cultivar-replace-${cultivar.id}`}>
              {t('provenance.cultivars.replace')}
            </Button>
            {!used && (
              <Button
                variant="light"
                size="xs"
                loading={busy}
                onClick={() => run(() => patch({ name: clean }), 'provenance.cultivars.save_failed', 'provenance.cultivars.renamed', 'provenance.cultivars.rename_in_use')}
                data-test-subj={`cultivar-rename-confirm-${cultivar.id}`}
              >
                {t('provenance.cultivars.rename_confirm')}
              </Button>
            )}
          </Group>
        </Stack>
      )}
      {confirming === 'delete' && (
        <Group gap="xs">
          <Text size="sm">{t('provenance.cultivars.delete_confirm', { name: cultivar.name })}</Text>
          <Button size="xs" variant="default" onClick={() => setConfirming(null)} disabled={busy} data-autofocus data-test-subj={`cultivar-delete-cancel-${cultivar.id}`}>
            {t('common.cancel')}
          </Button>
          <Button
            size="xs"
            color="red"
            loading={busy}
            onClick={async () => {
              await run(() => apiFetch(`/cultivars/${cultivar.id}/`, { method: 'DELETE' }), 'provenance.cultivars.delete_failed', 'provenance.cultivars.deleted',
                'provenance.cultivars.delete_in_use')
              setConfirming(null)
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
        {cultivars?.map((cultivar) => <CultivarRow key={`${cultivar.id}-${cultivar.name}-${cultivar.is_active}-${cultivar.in_use}`} cultivar={cultivar} onChanged={changed} />)}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} data-test-subj="cultivars-close">{t('provenance.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
