import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiAccordion,
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiComboBox,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiHorizontalRule,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDateTime, millTimeNow, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { NCS_PATH, OUTCOME_COLORS, dayText, errorText, instantOf, isFuture, loadLots, loadTanks, ncLabel, ncPath } from './haccpApi'

const TEXT_MAX = 4000
const TEXTS = Object.freeze(['description', 'immediate_action', 'cause', 'corrective_action'])

// A non-conformity (haccp.write; parere-ondata-g.md §4.2): new (`proposal` pre-fills it from a KO
// entry, H-01: description, instant, tank, lot and the entry) or the existing `ncId`. What
// happened, the immediate action, the cause, the corrective action (`haccp-nc-<field>`), the
// tanks (`haccp-nc-tanks`), lots (`haccp-nc-lots`) and partite of the opening's campaign by number
// (`haccp-nc-tickets`). Edited while open (`haccp-nc-save`); closed only with its corrective action
// (`haccp-nc-close`: 400 `corrective_action_required`, H-02), then verified once
// (`haccp-nc-verification`, `haccp-nc-verify`). The versions of its texts, newest first
// (`haccp-nc-history`, `haccp-nc-version-<n>`, H-2: the texts and what changed, never who). The DDT
// that gave its lots back and their recipients (`haccp-nc-trace`, rows `haccp-nc-ddt-<id>`, H-04).
// Props: { user, ncId?, proposal?, onClose, onSaved(nc) }
export default function NcFlyout({ user, ncId = null, proposal = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const canWrite = can(user, 'haccp.write')
  const [nc, setNc] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(() => ({
    description: proposal?.description ?? '', immediate_action: '', cause: '', corrective_action: '',
  }))
  const [day, setDay] = useState(() => (proposal?.opened_at ?? '').slice(0, 10) || millToday())
  const [clock, setClock] = useState(() => (proposal?.opened_at ?? '').slice(11, 16) || millTimeNow())
  const [tanks, setTanks] = useState([])
  const [lots, setLots] = useState([])
  const [tankIds, setTankIds] = useState(proposal?.tank_ids ?? [])
  const [lotIds, setLotIds] = useState(proposal?.lot_ids ?? [])
  const [ticketIds, setTicketIds] = useState([])
  const [ticketNumbers, setTicketNumbers] = useState([])
  const [verification, setVerification] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const fill = useCallback((data) => {
    setNc(data)
    setForm({ description: data.description, immediate_action: data.immediate_action, cause: data.cause, corrective_action: data.corrective_action })
    setTankIds(data.tanks.map((tank) => tank.id))
    setLotIds(data.lots.map((lot) => lot.id))
    setTicketIds(data.tickets.map((ticket) => ticket.id))
    setTicketNumbers([])
  }, [])

  useEffect(() => {
    let alive = true
    if (ncId) {
      apiFetch(ncPath(ncId)).then((data) => { if (alive) fill(data) }).catch((err) => { if (alive) setLoadError(errorText(err, 'haccp.ncs.load_failed')) })
    }
    loadTanks().then((rows) => { if (alive) setTanks(rows) }).catch(() => {})
    loadLots().then((rows) => { if (alive) setLots(rows) }).catch(() => {})
    return () => { alive = false }
  }, [ncId, fill])

  const open = !nc || nc.status === 'open'
  const editable = canWrite && open
  const set = (name) => (event) => setForm((previous) => ({ ...previous, [name]: event.target.value }))
  const future = !nc && isFuture(day, clock)
  const descriptionMissing = !form.description.trim()

  const tankOptions = tanks.map((tank) => ({ label: `${tank.code} · ${tank.name}`, value: tank.id }))
  const lotOptions = [...lots.map((lot) => ({ label: lot.lot_code, value: lot.id })),
    ...(nc?.lots ?? []).filter((lot) => !lots.some((row) => row.id === lot.id)).map((lot) => ({ label: lot.lot_code, value: lot.id }))]
  const ticketOptions = [
    ...(nc?.tickets ?? []).map((ticket) => ({ label: t('haccp.ncs.ticket', { number: ticket.queue_number, campaign: ticket.campaign }), value: `id:${ticket.id}` })),
  ]
  const selectedTickets = [
    ...ticketOptions.filter((option) => ticketIds.includes(Number(option.value.slice(3)))),
    ...ticketNumbers.map((number) => ({ label: t('haccp.ncs.ticket_number', { number }), value: `n:${number}` })),
  ]
  const byValue = (options, values) => options.filter((option) => values.includes(option.value))

  const body = () => ({
    ...Object.fromEntries(TEXTS.map((name) => [name, form[name].trim()])),
    tank_ids: tankIds,
    lot_ids: lotIds,
    ticket_ids: ticketIds,
    ticket_numbers: ticketNumbers,
    ...(!nc ? { opened_at: instantOf(day, clock), entry_ids: proposal?.entry_ids ?? [] } : {}),
  })

  const run = async (request) => {
    setBusy(true)
    setError('')
    try {
      const data = await request()
      fill(data)
      onSaved?.(data)
    } catch (err) {
      setError(errorText(err, 'haccp.ncs.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const save = (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (descriptionMissing || future || busy) return
    run(() => (nc
      ? apiFetch(ncPath(nc.id), { method: 'PATCH', body: body() })
      : apiFetch(NCS_PATH, { method: 'POST', body: body() })))
  }
  const close = () => run(() => apiFetch(`${ncPath(nc.id)}close/`, { method: 'POST', body: { corrective_action: form.corrective_action.trim() } }))
  const verify = () => run(() => apiFetch(`${ncPath(nc.id)}verify/`, { method: 'POST', body: { verification: verification.trim() } }))

  const text = (name, rows = 3) => (
    <EuiFormRow fullWidth key={name} label={`${t(`haccp.ncs.fields.${name}`)}${name === 'description' ? ' *' : ''}`}
      helpText={name === 'corrective_action' ? t('haccp.ncs.corrective_help') : undefined}
      isInvalid={name === 'description' && submitted && descriptionMissing}
      error={name === 'description' && submitted && descriptionMissing ? t('haccp.entry.required') : undefined}>
      <EuiTextArea fullWidth rows={rows} maxLength={TEXT_MAX} value={form[name]} onChange={set(name)} readOnly={!editable}
        data-test-subj={`haccp-nc-${name.replace('_action', '').replace('_', '-')}`} />
    </EuiFormRow>
  )

  const traceColumns = [
    { name: t('haccp.ncs.trace.ddt'), render: (note) => `${note.number}/${note.year}` },
    { field: 'issued_on', name: t('haccp.ncs.trace.issued_on'), render: (value) => dayText(value) },
    { name: t('haccp.ncs.trace.recipient'), render: (note) => `${note.customer.customer_number} · ${note.customer.full_name}` },
    { field: 'units', name: t('haccp.ncs.trace.units') },
    { field: 'liters', name: t('haccp.ncs.trace.liters'), render: (value) => `${value} L` },
    {
      field: 'status',
      name: t('haccp.ncs.trace.status'),
      render: (value) => <EuiBadge color={value === 'issued' ? 'success' : 'default'}>{t(`haccp.ncs.trace.status_${value}`, { defaultValue: value })}</EuiBadge>,
    },
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="haccp-nc-title" data-test-subj="haccp-nc-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiFlexGroup alignItems="center" gutterSize="s" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiTitle size="m">
              <h2 id="haccp-nc-title" data-test-subj="haccp-nc-title">
                {nc ? t('haccp.ncs.title', { label: ncLabel(nc) }) : t('haccp.ncs.new_title')}
              </h2>
            </EuiTitle>
          </EuiFlexItem>
          {nc && (
            <EuiFlexItem grow={false}>
              <EuiBadge color={nc.status === 'open' ? 'warning' : 'success'} data-test-subj="haccp-nc-status">{t(`haccp.ncs.status_${nc.status}`)}</EuiBadge>
            </EuiFlexItem>
          )}
          {nc?.verified_at && (
            <EuiFlexItem grow={false}><EuiBadge color="success" data-test-subj="haccp-nc-verified">{t('haccp.ncs.verified')}</EuiBadge></EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="haccp-nc-load-error" />}
        {ncId && !nc && !loadError && <EuiSkeletonText lines={6} />}
        {(!ncId || nc) && (
          <EuiForm component="form" id="haccp-nc-form" onSubmit={save} noValidate>
            {proposal && !nc && (
              <>
                <EuiCallOut size="s" iconType="iInCircle" title={t('haccp.ncs.from_proposal', { count: proposal.entry_ids?.length ?? 0 })}
                  data-test-subj="haccp-nc-proposal" />
                <EuiSpacer size="m" />
              </>
            )}
            {nc ? (
              <EuiText size="xs" color="subdued" data-test-subj="haccp-nc-opened">
                <p>{t('haccp.ncs.opened', { when: formatDateTime(nc.opened_at), who: nc.opened_by || '—' })}</p>
                {nc.closed_at && <p>{t('haccp.ncs.closed', { when: formatDateTime(nc.closed_at), who: nc.closed_by || '—' })}</p>}
              </EuiText>
            ) : (
              <EuiFlexGroup gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label={t('haccp.ncs.opened_on')} isInvalid={submitted && future} error={submitted && future ? t('haccp.errors.future_date') : undefined}>
                    <EuiFieldText type="date" max={millToday()} value={day} onChange={(event) => setDay(event.target.value)} data-test-subj="haccp-nc-date" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('haccp.entry.time')}>
                    <EuiFieldText type="time" value={clock} onChange={(event) => setClock(event.target.value)} data-test-subj="haccp-nc-time" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
            )}
            <EuiSpacer size="s" />
            {TEXTS.map((name) => text(name, name === 'description' ? 4 : 3))}
            <EuiFormRow fullWidth label={t('haccp.ncs.fields.tanks')}>
              <EuiComboBox fullWidth isDisabled={!editable} options={tankOptions} selectedOptions={byValue(tankOptions, tankIds)}
                onChange={(selected) => setTankIds(selected.map((option) => option.value))} data-test-subj="haccp-nc-tanks" />
            </EuiFormRow>
            <EuiFormRow fullWidth label={t('haccp.ncs.fields.lots')}>
              <EuiComboBox fullWidth isDisabled={!editable} options={lotOptions} selectedOptions={byValue(lotOptions, lotIds)}
                onChange={(selected) => setLotIds(selected.map((option) => option.value))} data-test-subj="haccp-nc-lots" />
            </EuiFormRow>
            <EuiFormRow fullWidth label={t('haccp.ncs.fields.tickets')} helpText={t('haccp.ncs.tickets_help')}>
              <EuiComboBox fullWidth isDisabled={!editable} options={ticketOptions} selectedOptions={selectedTickets} noSuggestions={ticketOptions.length === 0}
                onCreateOption={(value) => {
                  const number = Number(String(value).trim())
                  if (Number.isInteger(number) && number > 0 && !ticketNumbers.includes(number)) setTicketNumbers([...ticketNumbers, number])
                }}
                customOptionText={t('haccp.ncs.ticket_add')}
                onChange={(selected) => {
                  setTicketIds(selected.filter((option) => option.value.startsWith('id:')).map((option) => Number(option.value.slice(3))))
                  setTicketNumbers(selected.filter((option) => option.value.startsWith('n:')).map((option) => Number(option.value.slice(2))))
                }}
                data-test-subj="haccp-nc-tickets" />
            </EuiFormRow>
          </EuiForm>
        )}

        {nc && nc.entries?.length > 0 && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('haccp.ncs.entries_title')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {nc.entries.map((entry) => (
              <EuiText size="xs" key={entry.id} data-test-subj={`haccp-nc-entry-${entry.id}`}>
                <p>
                  {formatDateTime(entry.occurred_at)} · {entry.register_name}{entry.area ? ` · ${entry.area}` : ''}{' '}
                  {entry.outcome && <EuiBadge color={OUTCOME_COLORS[entry.outcome] ?? 'hollow'}>{t(`haccp.outcomes.${entry.outcome}`)}</EuiBadge>}
                  {entry.voided && <EuiBadge color="default">{t('haccp.entries.voided')}</EuiBadge>}
                </p>
              </EuiText>
            ))}
          </>
        )}

        {nc && nc.history?.length > 1 && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiAccordion id={`haccp-nc-history-${nc.id}`} buttonContent={t('haccp.ncs.history.title', { count: nc.history.length })}
              data-test-subj="haccp-nc-history">
              <EuiSpacer size="s" />
              {[...nc.history].reverse().map((version) => (
                <EuiPanel key={version.version} hasBorder paddingSize="s" data-test-subj={`haccp-nc-version-${version.version}`}>
                  <EuiText size="xs">
                    <p>
                      <strong>{t('haccp.ncs.history.version', { version: version.version })}</strong>
                      {' · '}{t(`haccp.ncs.history.events.${version.event}`)}{' · '}{formatDateTime(version.recorded_at)}
                    </p>
                    {version.changed_fields.length > 0 && (
                      <p>{t('haccp.ncs.history.changed', { fields: version.changed_fields.map((field) => t(`haccp.ncs.fields.${field}`)).join(', ') })}</p>
                    )}
                    {TEXTS.filter((field) => version[field]).map((field) => (
                      <p key={field}><strong>{t(`haccp.ncs.fields.${field}`)}</strong>: {version[field]}</p>
                    ))}
                  </EuiText>
                  <EuiSpacer size="xs" />
                </EuiPanel>
              ))}
            </EuiAccordion>
          </>
        )}

        {nc && nc.traceability?.length > 0 && (
          <div data-test-subj="haccp-nc-trace">
            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('haccp.ncs.trace.title')}</h3></EuiTitle>
            <EuiText size="xs" color="subdued"><p>{t('haccp.ncs.trace.help')}</p></EuiText>
            {nc.traceability.map((item) => (
              <div key={item.lot_id} data-test-subj={`haccp-nc-trace-${item.lot_code}`}>
                <EuiSpacer size="s" />
                <EuiText size="s"><strong>{t('haccp.ncs.trace.lot', { code: item.lot_code })}</strong></EuiText>
                <EuiBasicTable items={item.delivery_notes} columns={traceColumns} noItemsMessage={t('haccp.ncs.trace.none')}
                  rowProps={(note) => ({ 'data-test-subj': `haccp-nc-ddt-${note.id}` })} />
              </div>
            ))}
          </div>
        )}

        {nc && nc.status === 'closed' && (
          <>
            <EuiHorizontalRule margin="m" />
            {nc.verified_at ? (
              <EuiText size="s" data-test-subj="haccp-nc-verification-text">
                <p><strong>{t('haccp.ncs.fields.verification')}</strong>: {nc.verification}</p>
                <p>{t('haccp.ncs.verified_by', { when: formatDateTime(nc.verified_at), who: nc.verified_by || '—' })}</p>
              </EuiText>
            ) : canWrite && (
              <EuiFormRow fullWidth label={t('haccp.ncs.fields.verification')} helpText={t('haccp.ncs.verification_help')}>
                <EuiTextArea fullWidth rows={2} maxLength={TEXT_MAX} value={verification} onChange={(event) => setVerification(event.target.value)}
                  data-test-subj="haccp-nc-verification" />
              </EuiFormRow>
            )}
          </>
        )}

        {error && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-nc-error" />
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="haccp-nc-cancel">{t('haccp.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFlexGroup gutterSize="s" responsive={false}>
              {nc && editable && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton color="success" onClick={close} isLoading={busy} data-test-subj="haccp-nc-close">{t('haccp.ncs.close')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
              {nc && nc.status === 'closed' && !nc.verified_at && canWrite && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton onClick={verify} isLoading={busy} isDisabled={!verification.trim()} data-test-subj="haccp-nc-verify">
                      {t('haccp.ncs.verify')}
                    </EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
              {editable && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton type="submit" form="haccp-nc-form" fill isLoading={busy} data-test-subj="haccp-nc-save">
                      {nc ? t('haccp.ncs.save') : t('haccp.ncs.open')}
                    </EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
