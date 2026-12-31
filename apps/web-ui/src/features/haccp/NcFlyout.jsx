import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Accordion, Box, Button, Divider, Group, MultiSelect, Paper, Skeleton, Stack, TagsInput, Text, TextInput, Textarea, Title } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDate, formatDateTime, millTimeNow, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, ErrorAlert, FormDrawer, Notice, StatusBadge } from '../../ui'
import { NCS_PATH, OUTCOME_TONES, errorText, instantOf, isFuture, loadLots, loadTanks, ncLabel, ncPath, useChoices } from './haccpApi'

const TEXT_MAX = 4000
const TEXTS = Object.freeze(['description', 'immediate_action', 'cause', 'corrective_action'])
const textSubject = (name) => `haccp-nc-${name.replace('_action', '').replace('_', '-')}`

// A non-conformity (haccp.write): new (`proposal` pre-fills it from a KO entry) or the existing
// `ncId`. What happened, the immediate action, the cause, the corrective action, the tanks, lots
// and partite of the opening's campaign by number. Edited while open; closed only with its
// corrective action, then verified once. The versions of its texts, newest first (never who), and
// the DDT that gave its lots back with their recipients. Props: { user, ncId?, proposal?, onClose, onSaved(nc) }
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
  const tanks = useChoices(loadTanks)
  const lots = useChoices(loadLots)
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
    if (!ncId) return undefined
    let alive = true
    apiFetch(ncPath(ncId)).then((data) => { if (alive) fill(data) }).catch((err) => { if (alive) setLoadError(errorText(err, 'haccp.ncs.load_failed')) })
    return () => { alive = false }
  }, [ncId, fill])

  const open = !nc || nc.status === 'open'
  const editable = canWrite && open
  // the value read in the handler: React 19 runs the updater later, without the event's target
  const set = (name) => (event) => {
    const { value } = event.currentTarget
    setForm((previous) => ({ ...previous, [name]: value }))
  }
  const future = !nc && isFuture(day, clock)
  const descriptionMissing = !form.description.trim()

  // the tanks and lots read, plus those the non-conformity already names (unread, or not offered any more)
  const tankOptions = [...tanks.rows, ...(nc?.tanks ?? []).filter((tank) => !tanks.rows.some((row) => row.id === tank.id))]
    .map((tank) => ({ label: `${tank.code} · ${tank.name}`, value: String(tank.id) }))
  const lotOptions = [...lots.rows, ...(nc?.lots ?? []).filter((lot) => !lots.rows.some((row) => row.id === lot.id))]
    .map((lot) => ({ label: lot.lot_code, value: String(lot.id) }))
  // the partite: the ones the non-conformity names, and the numbers typed in (of the opening's campaign)
  const ticketLabel = (ticket) => t('haccp.ncs.ticket', { number: ticket.queue_number, campaign: ticket.campaign })
  const ticketsByLabel = new Map([
    ...(nc?.tickets ?? []).map((ticket) => [ticketLabel(ticket), { id: ticket.id }]),
    ...ticketNumbers.map((number) => [t('haccp.ncs.ticket_number', { number }), { number }]),
  ])
  const selectedTickets = [
    ...(nc?.tickets ?? []).filter((ticket) => ticketIds.includes(ticket.id)).map(ticketLabel),
    ...ticketNumbers.map((number) => t('haccp.ncs.ticket_number', { number })),
  ]
  const changeTickets = (labels) => {
    const ids = []
    const numbers = []
    for (const label of labels) {
      const known = ticketsByLabel.get(label)
      if (known?.id) ids.push(known.id)
      else if (known?.number) numbers.push(known.number)
      else {
        const number = Number(String(label).trim())
        if (Number.isInteger(number) && number > 0 && !numbers.includes(number)) numbers.push(number)
      }
    }
    setTicketIds(ids)
    setTicketNumbers(numbers)
  }

  const body = () => ({
    ...Object.fromEntries(TEXTS.map((name) => [name, form[name].trim()])),
    tank_ids: tankIds,
    lot_ids: lotIds,
    ticket_ids: ticketIds,
    ticket_numbers: ticketNumbers,
    ...(!nc ? { opened_at: instantOf(day, clock), entry_ids: proposal?.entry_ids ?? [] } : {}),
  })

  const run = async (request) => {
    if (busy) return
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

  const save = () => {
    setSubmitted(true)
    if (descriptionMissing || future || busy) return
    run(() => (nc
      ? apiFetch(ncPath(nc.id), { method: 'PATCH', body: body() })
      : apiFetch(NCS_PATH, { method: 'POST', body: body() })))
  }
  const close = () => run(() => apiFetch(`${ncPath(nc.id)}close/`, { method: 'POST', body: { corrective_action: form.corrective_action.trim() } }))
  const verify = () => run(() => apiFetch(`${ncPath(nc.id)}verify/`, { method: 'POST', body: { verification: verification.trim() } }))

  const traceColumns = [
    { name: t('haccp.ncs.trace.ddt'), render: (note) => `${note.number}/${note.year}` },
    { field: 'issued_on', name: t('haccp.ncs.trace.issued_on'), render: (value) => formatDate(value) },
    { name: t('haccp.ncs.trace.recipient'), render: (note) => `${note.customer.customer_number} · ${note.customer.full_name}` },
    { field: 'units', name: t('haccp.ncs.trace.units'), align: 'right' },
    { field: 'liters', name: t('haccp.ncs.trace.liters'), align: 'right', render: (value) => `${value} L` },
    {
      field: 'status',
      name: t('haccp.ncs.trace.status'),
      render: (value) => <StatusBadge tone={value === 'issued' ? 'success' : 'neutral'}>{t(`haccp.ncs.trace.status_${value}`, { defaultValue: value })}</StatusBadge>,
    },
  ]

  const footer = (
    <Group justify="space-between" gap="sm" wrap="wrap">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="haccp-nc-cancel">{t('haccp.close')}</Button>
      <Group gap="sm" wrap="wrap">
        {nc && editable && (
          <OnlineOnly>
            <Button variant="light" onClick={close} loading={busy} data-test-subj="haccp-nc-close">{t('haccp.ncs.close')}</Button>
          </OnlineOnly>
        )}
        {nc && nc.status === 'closed' && !nc.verified_at && canWrite && (
          <OnlineOnly>
            <Button variant="filled" onClick={verify} loading={busy} disabled={!verification.trim()} data-test-subj="haccp-nc-verify">{t('haccp.ncs.verify')}</Button>
          </OnlineOnly>
        )}
        {editable && (
          <OnlineOnly>
            <Button variant="filled" onClick={save} loading={busy} data-test-subj="haccp-nc-save">{nc ? t('haccp.ncs.save') : t('haccp.ncs.open')}</Button>
          </OnlineOnly>
        )}
      </Group>
    </Group>
  )

  return (
    <FormDrawer
      title={<span data-test-subj="haccp-nc-title">{nc ? t('haccp.ncs.title', { label: ncLabel(nc) }) : t('haccp.ncs.new_title')}</span>}
      size="md"
      onClose={onClose}
      busy={busy}
      footer={footer}
      data-test-subj="haccp-nc-flyout"
    >
      {nc && (
        <Group gap="xs">
          <StatusBadge tone={nc.status === 'open' ? 'warning' : 'success'} data-test-subj="haccp-nc-status">{t(`haccp.ncs.status_${nc.status}`)}</StatusBadge>
          {nc.verified_at && <StatusBadge tone="success" data-test-subj="haccp-nc-verified">{t('haccp.ncs.verified')}</StatusBadge>}
        </Group>
      )}
      <ErrorAlert error={loadError || null} data-test-subj="haccp-nc-load-error" />
      {ncId && !nc && !loadError && <Stack gap="xs">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>}
      {(!ncId || nc) && (
        <Stack gap="sm">
          {proposal && !nc && (
            <Notice tone="info" title={t('haccp.ncs.from_proposal', { count: proposal.entry_ids?.length ?? 0 })} data-test-subj="haccp-nc-proposal" />
          )}
          {nc ? (
            <Stack gap={2} data-test-subj="haccp-nc-opened">
              <Text size="xs" c="dimmed">{t('haccp.ncs.opened', { when: formatDateTime(nc.opened_at), who: nc.opened_by || '—' })}</Text>
              {nc.closed_at && <Text size="xs" c="dimmed">{t('haccp.ncs.closed', { when: formatDateTime(nc.closed_at), who: nc.closed_by || '—' })}</Text>}
            </Stack>
          ) : (
            <Group grow align="flex-start" gap="sm">
              <DateField label={t('haccp.ncs.opened_on')} max={millToday()} value={day} onChange={setDay}
                error={submitted && future ? t('haccp.errors.date_in_future') : undefined} data-test-subj="haccp-nc-date" />
              <TextInput type="time" label={t('haccp.entry.time')} value={clock} onChange={(event) => setClock(event.currentTarget.value)} data-test-subj="haccp-nc-time" />
            </Group>
          )}
          {TEXTS.map((name) => (
            <Textarea key={name} label={t(`haccp.ncs.fields.${name}`)} required={name === 'description'} autosize minRows={name === 'description' ? 4 : 3}
              maxLength={TEXT_MAX} value={form[name]} onChange={set(name)} readOnly={!editable}
              description={name === 'corrective_action' ? t('haccp.ncs.corrective_help') : undefined}
              error={name === 'description' && submitted && descriptionMissing ? t('haccp.entry.required') : undefined}
              data-test-subj={textSubject(name)} />
          ))}
          <MultiSelect label={t('haccp.ncs.fields.tanks')} searchable disabled={!editable} data={tankOptions} value={tankIds.map(String)}
            onChange={(values) => setTankIds(values.map(Number))} wrapperProps={{ 'data-test-subj': 'haccp-nc-tanks' }} data-test-subj="haccp-nc-tanks-search" />
          {editable && <ErrorAlert error={tanks.error} title={t('haccp.tanks_failed')} onRetry={tanks.retry} data-test-subj="haccp-nc-tanks-error" />}
          <MultiSelect label={t('haccp.ncs.fields.lots')} searchable disabled={!editable} data={lotOptions} value={lotIds.map(String)}
            onChange={(values) => setLotIds(values.map(Number))} wrapperProps={{ 'data-test-subj': 'haccp-nc-lots' }} data-test-subj="haccp-nc-lots-search" />
          {editable && <ErrorAlert error={lots.error} title={t('haccp.lots_failed')} onRetry={lots.retry} data-test-subj="haccp-nc-lots-error" />}
          <TagsInput label={t('haccp.ncs.fields.tickets')} description={t('haccp.ncs.tickets_help')} disabled={!editable} data={[...ticketsByLabel.keys()]}
            value={selectedTickets} onChange={changeTickets} wrapperProps={{ 'data-test-subj': 'haccp-nc-tickets' }} data-test-subj="haccp-nc-tickets-search" />
        </Stack>
      )}

      {nc && nc.entries?.length > 0 && (
        <Stack gap="xs">
          <Divider />
          <Title order={4}>{t('haccp.ncs.entries_title')}</Title>
          {nc.entries.map((entry) => (
            <Group key={entry.id} gap={6} wrap="wrap" data-test-subj={`haccp-nc-entry-${entry.id}`}>
              <Text size="xs">{formatDateTime(entry.occurred_at)} · {entry.register_name}{entry.area ? ` · ${entry.area}` : ''}</Text>
              {entry.outcome && <StatusBadge tone={OUTCOME_TONES[entry.outcome] ?? 'neutral'}>{t(`haccp.outcomes.${entry.outcome}`)}</StatusBadge>}
              {entry.voided && <StatusBadge>{t('haccp.entries.voided')}</StatusBadge>}
            </Group>
          ))}
        </Stack>
      )}

      {nc && nc.history?.length > 1 && (
        <Accordion variant="contained" data-test-subj="haccp-nc-history">
          <Accordion.Item value="history">
            <Accordion.Control data-test-subj="haccp-nc-history-toggle">{t('haccp.ncs.history.title', { count: nc.history.length })}</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="xs">
                {[...nc.history].reverse().map((version) => (
                  <Paper key={version.version} withBorder p="xs" data-test-subj={`haccp-nc-version-${version.version}`}>
                    <Text size="xs">
                      <Text span size="xs" fw={700}>{t('haccp.ncs.history.version', { version: version.version })}</Text>
                      {' · '}{t(`haccp.ncs.history.events.${version.event}`)}{' · '}{formatDateTime(version.recorded_at)}
                    </Text>
                    {version.changed_fields.length > 0 && (
                      <Text size="xs">{t('haccp.ncs.history.changed', { fields: version.changed_fields.map((field) => t(`haccp.ncs.fields.${field}`)).join(', ') })}</Text>
                    )}
                    {TEXTS.filter((field) => version[field]).map((field) => (
                      <Text key={field} size="xs"><Text span size="xs" fw={700}>{t(`haccp.ncs.fields.${field}`)}</Text>: {version[field]}</Text>
                    ))}
                  </Paper>
                ))}
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      )}

      {nc && nc.traceability?.length > 0 && (
        <Stack gap="xs" data-test-subj="haccp-nc-trace">
          <Divider />
          <Title order={4}>{t('haccp.ncs.trace.title')}</Title>
          <Text size="xs" c="dimmed">{t('haccp.ncs.trace.help')}</Text>
          {nc.traceability.map((item) => (
            <Box key={item.lot_id} data-test-subj={`haccp-nc-trace-${item.lot_code}`}>
              <Text size="sm" fw={700}>{t('haccp.ncs.trace.lot', { code: item.lot_code })}</Text>
              <DataTable items={item.delivery_notes} columns={traceColumns} searchable={false} stickyHeader={false}
                noItemsMessage={t('haccp.ncs.trace.none')} rowProps={(note) => ({ 'data-test-subj': `haccp-nc-ddt-${note.id}` })} />
            </Box>
          ))}
        </Stack>
      )}

      {nc && nc.status === 'closed' && (
        <>
          <Divider />
          {nc.verified_at ? (
            <Stack gap={2} data-test-subj="haccp-nc-verification-text">
              <Text size="sm"><Text span fw={700}>{t('haccp.ncs.fields.verification')}</Text>: {nc.verification}</Text>
              <Text size="sm">{t('haccp.ncs.verified_by', { when: formatDateTime(nc.verified_at), who: nc.verified_by || '—' })}</Text>
            </Stack>
          ) : canWrite && (
            <Textarea label={t('haccp.ncs.fields.verification')} description={t('haccp.ncs.verification_help')} autosize minRows={2} maxLength={TEXT_MAX}
              value={verification} onChange={(event) => setVerification(event.currentTarget.value)} data-test-subj="haccp-nc-verification" />
          )}
        </>
      )}

      <ErrorAlert error={error || null} data-test-subj="haccp-nc-error" />
    </FormDrawer>
  )
}
