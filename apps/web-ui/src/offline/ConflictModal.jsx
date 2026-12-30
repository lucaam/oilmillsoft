import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Center, Group, Loader, Modal, Radio, Stack, Table, Text } from '@mantine/core'
import ErrorAlert from '../ui/ErrorAlert'
import i18n from '../i18n'
import { RESYNC_EVENT, apiFetch, describeError, errorCodeMessage } from '../lib/api'
import { formatKg, formatLiters, formatTime } from '../lib/format'
import { operationObject, operationText, statusLabel } from './labels'
import { applyMine, conflictSource, mergeFields } from './operations'
import { resolveRefs } from './outbox'
import { getOutbox } from './runtime'

// The label of a customer field: the customers page's own when it exists, else its name.
function fieldLabel(t, field) {
  for (const key of [`customers.form.${field}`, `customers.fields.${field}`, `customers.columns.${field}`]) {
    if (i18n.exists(key)) {
      const value = t(key)
      if (typeof value === 'string') return value
    }
  }
  return field
}

const show = (value) => (value === null || value === undefined || value === '' ? '—' : String(value))

function serverText(t, kind, server) {
  if (!server) return null
  if (kind === 'ticket') {
    const liters = server.batch?.oil_liters
    return t('offline.conflict.server_ticket', {
      status: statusLabel(t, server.status),
      time: formatTime(server.updated_at),
    }) + (liters ? `, ${formatLiters(liters)}` : '')
  }
  if (kind === 'weighing') {
    return t(server.is_validated ? 'offline.conflict.server_weighing_validated' : 'offline.conflict.server_weighing_open', {
      customer: server.customer?.customer_number ?? '—',
      kg: formatKg(server.net_kg),
    }) + (server.queue_ticket_number ? ` ${t('offline.conflict.server_in_partita', { number: server.queue_ticket_number })}` : '')
  }
  return null
}

// Conflict of one outbox operation (docs/specs/fase-2-ux-offline.md §3.6-3.7): my operation
// against the server's current version, read now with a GET (never stored in the outbox).
// "Keep the server's version" (selected and focused) discards mine; "Apply mine" sends it
// again with a new key and the server's current state as precondition, only when the server
// allows it. For a customer: one choice per field both sides changed; the fields only I
// changed merge by themselves.
export default function ConflictModal({ opId, onClose }) {
  const { t } = useTranslation()
  const [item, setItem] = useState(undefined)
  const [source, setSource] = useState(null)
  const [server, setServer] = useState(undefined)
  const [merge, setMerge] = useState(null)
  const [choice, setChoice] = useState('server')
  const [fieldChoices, setFieldChoices] = useState({})
  const [loadError, setLoadError] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    const load = async () => {
      const all = await getOutbox().all()
      const found = all.find((candidate) => candidate.id === opId)
      if (!alive) return
      if (!found) {
        setItem(null)
        return
      }
      const resolved = { ...found, request: { ...found.request, path: resolveRefs(found.request.path, all) ?? found.request.path } }
      const where = conflictSource(resolved)
      setItem(resolved)
      setSource(where)
      if (!where) {
        setServer(null)
        return
      }
      try {
        const current = await apiFetch(where.path, { signal: controller.signal })
        if (!alive) return
        if (where.kind === 'customer') {
          const fields = await mergeFields(resolved, current)
          if (!alive) return
          setMerge(fields)
          setFieldChoices(Object.fromEntries(fields.overlaps.map((field) => [field, 'server'])))
        }
        setServer(current)
      } catch (caught) {
        if (!alive || caught?.name === 'AbortError') return
        setServer(null)
        setLoadError(describeError(caught, t('offline.conflict.load_failed')))
      }
    }
    load()
    return () => {
      alive = false
      controller.abort()
    }
  }, [opId, t])

  const close = () => {
    if (!busy) onClose()
  }

  if (item === undefined) {
    return (
      <Modal key="loading" opened onClose={close} withCloseButton={false} attributes={{ content: { 'data-test-subj': 'conflict-modal', 'aria-label': t('offline.conflict.loading') } }}>
        <Center py="lg"><Loader /></Center>
      </Modal>
    )
  }

  const kind = source?.kind ?? null
  const mineChange = kind && kind !== 'customer' ? applyMine(item || {}, server) : null
  const reason = item ? errorCodeMessage(item.lastError?.code) : null

  const confirm = async () => {
    if (busy || !item) return
    setBusy(true)
    setError(null)
    try {
      const outbox = getOutbox()
      if (kind === 'customer' && merge && server) {
        const mine = Object.fromEntries(merge.overlaps.filter((field) => fieldChoices[field] === 'mine').map((field) => [field, item.request.body[field]]))
        const body = { ...merge.body, ...mine }
        if (Object.keys(body).length === 0) await outbox.discard(item.id)
        else await outbox.replace(item.id, { request: { body, ifMatch: server.version ?? null } })
      } else if (choice === 'mine' && mineChange) {
        await outbox.replace(item.id, mineChange)
      } else {
        await outbox.discard(item.id)
      }
      // the pages re-read what the server has now; the outbox sends what is left
      window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'conflict' } }))
      onClose()
    } catch (caught) {
      setError(describeError(caught, t('offline.conflict.save_failed')))
    } finally {
      setBusy(false)
    }
  }

  const customerRows = kind === 'customer' && merge && server
    ? merge.overlaps.map((field) => ({ field, mine: item.request.body[field], server: server[field] }))
    : []

  return (
    // a new modal, not the loading one: the initial focus applies when it mounts
    <Modal
      key="content"
      opened
      onClose={close}
      size="lg"
      attributes={{ content: { 'data-test-subj': 'conflict-modal' } }}
      title={item ? t('offline.conflict.title', { object: operationObject(item) }) : t('offline.conflict.gone_title')}
    >
      <Stack gap="md">
        {!item ? (
          <Text size="sm">{t('offline.conflict.gone')}</Text>
        ) : (
          <>
            <Stack gap={4}>
              <Text size="sm" data-test-subj="conflict-mine">{t('offline.conflict.mine', { time: formatTime(item.createdAt), operation: operationText(t, item) })}</Text>
              {server === undefined && <Group gap="xs"><Loader size="xs" /><Text size="sm">{t('offline.conflict.loading')}</Text></Group>}
              {server && kind !== 'customer' && <Text size="sm" data-test-subj="conflict-server">{serverText(t, kind, server)}</Text>}
              {reason && <Text size="sm">{reason}</Text>}
            </Stack>
            <ErrorAlert error={loadError} data-test-subj="conflict-load-error" />
            {kind === 'customer' && server ? (
              <>
                {customerRows.length > 0 && (
                  <Table data-test-subj="conflict-fields" verticalSpacing="xs">
                    <Table.Caption>{t('offline.conflict.fields_caption')}</Table.Caption>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t('offline.conflict.columns.field')}</Table.Th>
                        <Table.Th>{t('offline.conflict.columns.mine')}</Table.Th>
                        <Table.Th>{t('offline.conflict.columns.server')}</Table.Th>
                        <Table.Th>{t('offline.conflict.columns.choice')}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {customerRows.map(({ field, mine, server: current }) => (
                        <Table.Tr key={field}>
                          <Table.Td>{fieldLabel(t, field)}</Table.Td>
                          <Table.Td>{show(mine)}</Table.Td>
                          <Table.Td>{show(current)}</Table.Td>
                          <Table.Td>
                            <Radio.Group
                              name={`conflict-field-${field}`}
                              value={fieldChoices[field]}
                              onChange={(value) => setFieldChoices((choices) => ({ ...choices, [field]: value }))}
                            >
                              <Group gap="sm">
                                <Radio value="mine" label={t('offline.conflict.choice_mine')} wrapperProps={{ 'data-test-subj': `conflict-field-${field}-mine` }} />
                                <Radio value="server" label={t('offline.conflict.choice_server')} wrapperProps={{ 'data-test-subj': `conflict-field-${field}-server` }} />
                              </Group>
                            </Radio.Group>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                )}
                {merge.auto.length > 0 && (
                  <Text size="sm" data-test-subj="conflict-auto-fields">
                    {t('offline.conflict.auto_fields', { fields: merge.auto.map((field) => fieldLabel(t, field)).join(', ') })}
                  </Text>
                )}
              </>
            ) : (
              <Radio.Group name="conflict-choice" value={choice} onChange={setChoice}>
                <Stack gap="xs">
                  <Radio value="server" id="conflict-choice-server" data-autofocus label={t('offline.conflict.keep_server')} wrapperProps={{ 'data-test-subj': 'conflict-keep-server' }} />
                  <Radio
                    value="mine"
                    id="conflict-choice-mine"
                    disabled={!mineChange}
                    label={mineChange ? t('offline.conflict.apply_mine', { consequence: consequence(t, item, server, mineChange) }) : t('offline.conflict.apply_mine_unavailable')}
                    wrapperProps={{ 'data-test-subj': 'conflict-apply-mine' }}
                  />
                </Stack>
              </Radio.Group>
            )}
            <ErrorAlert error={error} data-test-subj="conflict-error" />
          </>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" data-autofocus={kind === 'customer' || !item ? true : undefined} data-test-subj="conflict-cancel" onClick={close}>{t('offline.conflict.cancel')}</Button>
          {item && (
            <Button variant="filled" data-test-subj="conflict-confirm" loading={busy} disabled={server === undefined} onClick={confirm}>
              {t('offline.conflict.confirm')}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}

// The oil of a request body in its unit: kilos with the kilos formatter, litres with the litres
// one; the server's side in the same unit, so "48,1 kg al posto di 47 kg" compares like with like.
function oilTexts(body, batch) {
  if (body?.oil_kg != null) return { mine: formatKg(body.oil_kg), server: formatKg(batch?.oil_kg) }
  return { mine: formatLiters(body?.oil_liters), server: formatLiters(batch?.oil_liters) }
}

// What "apply mine" does, in words: "riapre la molitura (ora: Pronta)", "52,4 L al posto di 50 L".
function consequence(t, item, server, change) {
  if (change?.type === 'batch.record_oil') {
    return t('offline.conflict.consequence_oil', oilTexts(change.request.body, server?.batch))
  }
  if (item.type === 'queue.set_status') {
    return t('offline.conflict.consequence_status', { from: statusLabel(t, server?.status), to: statusLabel(t, item.request.body?.status) })
  }
  if (item.type === 'batch.record_oil') {
    return t('offline.conflict.consequence_oil', oilTexts(item.request.body, server?.batch))
  }
  return t('offline.conflict.consequence_generic')
}
