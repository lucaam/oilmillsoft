import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiLoadingSpinner,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiRadioGroup,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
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
      <EuiModal key="loading" onClose={close} data-test-subj="conflict-modal" aria-label={t('offline.conflict.loading')}>
        <EuiModalBody><EuiLoadingSpinner size="l" /></EuiModalBody>
      </EuiModal>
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
    <EuiModal
      // a new modal, not the loading one: initialFocus applies when it mounts
      key="content"
      onClose={close}
      data-test-subj="conflict-modal"
      initialFocus={kind === 'customer' ? '[data-test-subj=conflict-cancel]' : '#conflict-choice-server'}
      aria-labelledby="conflict-modal-title"
      maxWidth={720}
    >
      <EuiModalHeader>
        <EuiModalHeaderTitle id="conflict-modal-title">
          {item ? t('offline.conflict.title', { object: operationObject(item) }) : t('offline.conflict.gone_title')}
        </EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {!item ? (
          <EuiText size="s"><p>{t('offline.conflict.gone')}</p></EuiText>
        ) : (
          <>
            <EuiText size="s">
              <p data-test-subj="conflict-mine">{t('offline.conflict.mine', { time: formatTime(item.createdAt), operation: operationText(t, item) })}</p>
              {server === undefined && <p><EuiLoadingSpinner size="s" /> {t('offline.conflict.loading')}</p>}
              {server && kind !== 'customer' && <p data-test-subj="conflict-server">{serverText(t, kind, server)}</p>}
              {reason && <p>{reason}</p>}
            </EuiText>
            {loadError && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="conflict-load-error" />
              </>
            )}
            <EuiSpacer size="m" />
            {kind === 'customer' && server ? (
              <>
                {customerRows.length > 0 && (
                  <EuiBasicTable
                    data-test-subj="conflict-fields"
                    tableCaption={t('offline.conflict.fields_caption')}
                    items={customerRows}
                    itemId="field"
                    columns={[
                      { field: 'field', name: t('offline.conflict.columns.field'), render: (field) => fieldLabel(t, field) },
                      { field: 'mine', name: t('offline.conflict.columns.mine'), render: show },
                      { field: 'server', name: t('offline.conflict.columns.server'), render: show },
                      {
                        name: t('offline.conflict.columns.choice'),
                        render: ({ field }) => (
                          <EuiRadioGroup
                            compressed
                            name={`conflict-field-${field}`}
                            idSelected={`conflict-field-${field}-${fieldChoices[field]}`}
                            onChange={(id) => setFieldChoices((current) => ({ ...current, [field]: id.endsWith('-mine') ? 'mine' : 'server' }))}
                            options={[
                              { id: `conflict-field-${field}-mine`, label: t('offline.conflict.choice_mine'), 'data-test-subj': `conflict-field-${field}-mine` },
                              { id: `conflict-field-${field}-server`, label: t('offline.conflict.choice_server'), 'data-test-subj': `conflict-field-${field}-server` },
                            ]}
                          />
                        ),
                      },
                    ]}
                  />
                )}
                {merge.auto.length > 0 && (
                  <EuiText size="s" data-test-subj="conflict-auto-fields">
                    <p>{t('offline.conflict.auto_fields', { fields: merge.auto.map((field) => fieldLabel(t, field)).join(', ') })}</p>
                  </EuiText>
                )}
              </>
            ) : (
              <EuiRadioGroup
                name="conflict-choice"
                idSelected={`conflict-choice-${choice}`}
                onChange={(id) => setChoice(id === 'conflict-choice-mine' ? 'mine' : 'server')}
                options={[
                  { id: 'conflict-choice-server', label: t('offline.conflict.keep_server'), 'data-test-subj': 'conflict-keep-server' },
                  {
                    id: 'conflict-choice-mine',
                    label: mineChange ? t('offline.conflict.apply_mine', { consequence: consequence(t, item, server, mineChange) }) : t('offline.conflict.apply_mine_unavailable'),
                    disabled: !mineChange,
                    'data-test-subj': 'conflict-apply-mine',
                  },
                ]}
              />
            )}
            {error && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="conflict-error" />
              </>
            )}
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty data-test-subj="conflict-cancel" onClick={close}>{t('offline.conflict.cancel')}</EuiButtonEmpty>
        {item && (
          <EuiButton fill data-test-subj="conflict-confirm" isLoading={busy} isDisabled={server === undefined} onClick={confirm}>
            {t('offline.conflict.confirm')}
          </EuiButton>
        )}
      </EuiModalFooter>
    </EuiModal>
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
