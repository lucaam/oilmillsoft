import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Anchor, Button, Group, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { onDataChanged } from '../../lib/api'
import { FOUR_DIGIT_YEAR, formatDate, formatNumber, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, StatusBadge, notify, useConfirmation } from '../../ui'
import { allocateRistorno, approveRistorno, createRistorno, deleteRistorno, loadRistorni } from './cooperativeApi'
import ConfirmationFields from './ConfirmationFields'
import { RISTORNO_BASES, amountValue, confirmationWarnings, cooperativeErrorText, cooperativeWarningText, euro, percentValue, reasonValid, withholdingReferenceText } from './cooperativeModel'

// The ristorni (cooperative.settlement): the meeting's resolution with its total, basis and part to
// capital, its allocation by the basis (never above the resolution), its approval (the shares to
// capital and the cash to pay, the withholding when the policy says so) and the deduction's reference.
export default function RistorniTab({ campaign }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([])
  // the read's error and an action's apart: the reload after a refused action must not clear why
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notes, setNotes] = useState({})
  const [busy, setBusy] = useState(null)
  // the approval's warnings to confirm with a reason (409 confirmation_required): { id, warnings }
  const [confirming, setConfirming] = useState(null)
  const confirmation = useConfirmation(confirming)
  const [reason, setReason] = useState('')
  const controller = useRef(null)
  const campaignId = campaign?.id

  const load = useCallback(async () => {
    // a reload stops the one before: an earlier answer never replaces a later one
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const data = await loadRistorni(campaignId, { signal: request.signal })
      if (request.signal.aborted) return
      setRows(data?.results ?? [])
      setLoadError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setLoadError(cooperativeErrorText(t, failure, 'cooperative.ristorni.load_failed'))
    }
  }, [campaignId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['cooperative.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const act = async (ristorno, name, call, successKey) => {
    if (busy) return
    setBusy(`${name}-${ristorno.id}`)
    setError('')
    try {
      const result = await call()
      setNotes((previous) => ({ ...previous, [ristorno.id]: result?.result_warnings ?? [] }))
      if (name === 'approve') {
        setConfirming(null)
        setReason('')
      }
      notify.success(t(successKey))
    } catch (failure) {
      const pending = name === 'approve' ? confirmationWarnings(failure) : null
      if (pending) confirmation.ask(() => setConfirming({ id: ristorno.id, warnings: pending }))
      else setError(cooperativeErrorText(t, failure, 'cooperative.request_failed'))
    } finally {
      setBusy(null)
      load()
    }
  }

  // the approval sends again, confirmed, the warnings it was asked to confirm
  const approvalBody = (ristorno) => (confirming?.id === ristorno.id
    ? { acknowledge: confirming.warnings.map((warning) => warning.code), reason: reason.trim() }
    : {})

  const allocationColumns = [
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
    { field: 'amount', name: t('cooperative.ristorni.amount'), align: 'right', render: euro },
    { field: 'capital_amount', name: t('cooperative.ristorni.capital'), align: 'right', render: euro },
    { field: 'cash_amount', name: t('cooperative.ristorni.cash'), align: 'right', render: euro },
    { field: 'withholding_amount', name: t('cooperative.ristorni.withholding'), align: 'right', render: euro },
    // the capital the member gets, net of the withholding: what the share movement records
    { field: 'capital_credited', name: t('cooperative.ristorni.capital_credited'), align: 'right', render: euro },
  ]

  return (
    <Stack gap="md">
      <RistornoForm campaignId={campaignId} onSaved={load} />
      <ErrorAlert error={error || loadError} data-test-subj="cooperative-ristorni-error" />
      {rows.map((ristorno) => (
        <Paper key={ristorno.id} withBorder p="md" data-test-subj={`cooperative-ristorno-${ristorno.id}`}>
          <Stack gap="sm">
            <Group justify="space-between" align="center" wrap="wrap">
              <Title order={3} size="h5">{t('cooperative.ristorni.title', { ref: ristorno.resolution_ref, date: formatDate(ristorno.resolution_date, FOUR_DIGIT_YEAR) })}</Title>
              <StatusBadge tone={ristorno.status === 'approved' ? 'success' : 'warning'}>{t(`cooperative.plan_statuses.${ristorno.status}`)}</StatusBadge>
            </Group>
            <Text size="sm">{t('cooperative.ristorni.summary', { total: euro(ristorno.total_amount), allocated: euro(ristorno.allocated),
              basis: t(`cooperative.ristorni.basis_${ristorno.basis}`), capital: formatNumber(ristorno.capital_percent, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</Text>
            {ristorno.legal_note && <Text size="sm" data-test-subj={`cooperative-ristorno-note-${ristorno.id}`}>{t('cooperative.ristorni.legal_note', { reference: ristorno.legal_note })}</Text>}
            {ristorno.withholding_total && (
              <Text size="sm" data-test-subj={`cooperative-ristorno-withholding-${ristorno.id}`}>
                {t('cooperative.ristorni.withholding_due', { amount: euro(ristorno.withholding_total), date: formatDate(ristorno.withholding_due_on, FOUR_DIGIT_YEAR) })}
              </Text>
            )}
            {(ristorno.withholding || ristorno.withholding_total) && ristorno.withholding_reference && (
              <Text size="xs" c="dimmed" data-test-subj={`cooperative-ristorno-reference-${ristorno.id}`}>
                {withholdingReferenceText(t, ristorno.withholding_reference)}
                {ristorno.withholding_reference.source_url && (
                  <> · <Anchor href={ristorno.withholding_reference.source_url} target="_blank" rel="noopener noreferrer" size="xs"
                    data-test-subj={`cooperative-ristorno-source-${ristorno.id}`}>{t('cooperative.ristorni.source')}</Anchor></>
                )}
              </Text>
            )}
            <DataTable items={ristorno.allocations} columns={allocationColumns} searchable={false} caption={t('cooperative.ristorni.allocations')}
              noItemsMessage={t('cooperative.ristorni.no_allocations')} />
            {(notes[ristorno.id] ?? []).map((warning) => <Text key={warning.code} size="xs" c="dimmed">{cooperativeWarningText(t, warning)}</Text>)}
            {ristorno.status === 'draft' && (
              <Group gap="sm" wrap="wrap">
                <OnlineOnly>
                  <Button variant="default" size="xs" loading={busy === `allocate-${ristorno.id}`}
                    onClick={() => act(ristorno, 'allocate', () => allocateRistorno(ristorno.id, {}), 'cooperative.ristorni.allocated_ok')}
                    data-test-subj={`cooperative-ristorno-allocate-${ristorno.id}`}>{t('cooperative.ristorni.allocate')}</Button>
                </OnlineOnly>
                <OnlineOnly>
                  <Button variant="light" size="xs" loading={busy === `approve-${ristorno.id}`}
                    disabled={!ristorno.allocations.length || (confirming?.id === ristorno.id && (!reasonValid(reason) || !confirmation.armed))}
                    onClick={() => act(ristorno, 'approve', () => approveRistorno(ristorno.id, approvalBody(ristorno)), 'cooperative.ristorni.approved_ok')}
                    data-test-subj={`cooperative-ristorno-approve-${ristorno.id}`}>{t('cooperative.ristorni.approve')}</Button>
                </OnlineOnly>
                <OnlineOnly>
                  <Button variant="light" color="red" size="xs" loading={busy === `delete-${ristorno.id}`}
                    onClick={() => act(ristorno, 'delete', () => deleteRistorno(ristorno.id), 'cooperative.ristorni.deleted_ok')}
                    data-test-subj={`cooperative-ristorno-delete-${ristorno.id}`}>{t('cooperative.ristorni.delete')}</Button>
                </OnlineOnly>
              </Group>
            )}
            {ristorno.status === 'draft' && confirming?.id === ristorno.id && (
              <ConfirmationFields warnings={confirming.warnings} confirmation={confirmation} reason={reason} onReason={setReason}
                testSubj={`cooperative-ristorno-confirm-${ristorno.id}`} />
            )}
          </Stack>
        </Paper>
      ))}
    </Stack>
  )
}

function RistornoForm({ campaignId, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ resolution_date: millToday(), resolution_ref: '', total_amount: '', basis: 'value', capital_percent: '0' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const total = amountValue(form.total_amount)
  const capital = percentValue(form.capital_percent)
  const valid = form.resolution_date && form.resolution_ref.trim() && total && capital !== null
  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid || saving) return
    setSaving(true)
    setError('')
    try {
      await createRistorno({ campaign_id: campaignId, resolution_date: form.resolution_date, resolution_ref: form.resolution_ref.trim(),
        total_amount: total, basis: form.basis, capital_percent: capital })
      setForm((previous) => ({ ...previous, resolution_ref: '', total_amount: '' }))
      onSaved()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.ristorni.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Paper withBorder p="md" data-test-subj="cooperative-ristorno-form">
      <form onSubmit={save} noValidate>
        <Stack gap="sm">
          <Title order={3} size="h5">{t('cooperative.ristorni.new')}</Title>
          <Group gap="sm" align="flex-end" wrap="wrap">
            <DateField label={t('cooperative.ristorni.resolution_date')} max={millToday()} value={form.resolution_date} onChange={set('resolution_date')}
              data-test-subj="cooperative-ristorno-date" />
            <TextInput label={t('cooperative.ristorni.resolution_ref')} maxLength={120} value={form.resolution_ref}
              onChange={(event) => set('resolution_ref')(event.currentTarget.value)} data-test-subj="cooperative-ristorno-ref" />
            <DecimalInput w={150} label={t('cooperative.ristorni.total')} unit="€" error={form.total_amount !== '' && !total}
              value={form.total_amount} onChange={set('total_amount')} data-test-subj="cooperative-ristorno-total" />
            <NativeSelect label={t('cooperative.ristorni.basis')} data={RISTORNO_BASES.map((value) => ({ value, label: t(`cooperative.ristorni.basis_${value}`) }))}
              value={form.basis} onChange={(event) => set('basis')(event.currentTarget.value)} data-test-subj="cooperative-ristorno-basis" />
            <DecimalInput w={130} label={t('cooperative.ristorni.capital_percent')} unit="%" error={capital === null}
              value={form.capital_percent} onChange={set('capital_percent')} data-test-subj="cooperative-ristorno-capital" />
            <OnlineOnly>
              <Button variant="filled" type="submit" loading={saving} disabled={!valid} data-test-subj="cooperative-ristorno-save">{t('cooperative.ristorni.create')}</Button>
            </OnlineOnly>
          </Group>
          <ErrorAlert error={error} data-test-subj="cooperative-ristorno-form-error" />
        </Stack>
      </form>
    </Paper>
  )
}
