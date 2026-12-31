import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, NativeSelect, Paper, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { FOUR_DIGIT_YEAR, formatDate, formatDateTime, formatNumber, formatPercent } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, Notice, StatTile, StatusBadge, notify } from '../../ui'
import { loadCommitments, loadContributions, loadMembers, loadPrevalence, recordContribution, saveCommitment, updateCommitment } from './cooperativeApi'
import { cooperativeErrorText, cooperativeWarningText, decimalValue, euro, fieldRefusal, kg } from './cooperativeModel'

// The contributions of the campaign: the members' deliveries that became the cooperative's (an olive
// intake `contribution`, purchases.write), a validated own weighing recorded as a contribution; for the
// ADMINS the members' commitments with their shortfall and the mutual prevalence (informative).
export default function ContributionsTab({ user, campaign }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  // the read's error and an action's apart: a reload must not clear why an action was refused
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [weighing, setWeighing] = useState('')
  const [recording, setRecording] = useState(false)
  const controller = useRef(null)
  const admin = can(user, 'cooperative.members')
  const campaignId = campaign?.id

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setRows(await loadContributions(campaignId, { signal: request.signal }))
      setLoadError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setLoadError(cooperativeErrorText(t, failure, 'cooperative.contributions.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [campaignId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['cooperative.', 'purchases.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const weighingId = /^\d{1,10}$/.test(weighing.trim()) ? Number(weighing.trim()) : null
  const record = async (event) => {
    event?.preventDefault?.()
    if (!weighingId || recording) return
    setRecording(true)
    setError('')
    try {
      const intake = await recordContribution(weighingId)
      notify.success(t('cooperative.contributions.recorded', { kg: kg(intake.kg) }))
      setWeighing('')
      load()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.contributions.record_failed'))
    } finally {
      setRecording(false)
    }
  }

  const columns = [
    { field: 'received_at', name: t('cooperative.contributions.received_at'), render: (value) => formatDateTime(value) },
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => (member ? `${member.number} - ${member.full_name}` : '—'), sortable: (row) => row.member?.number ?? null },
    { field: 'kg', name: t('cooperative.contributions.kg'), align: 'right', render: (value) => kg(value), dataType: 'number' },
    { field: 'receipt_number', name: t('cooperative.contributions.receipt'), render: (value) => value ?? '—' },
    { field: 'queue_ticket_id', name: t('cooperative.contributions.partita'), render: (value) => (value ? `#${value}` : t('cooperative.contributions.not_milled')) },
    {
      field: 'pending_confirmations', name: t('cooperative.contributions.warnings'), sortable: false, render: (pending) => (pending?.length ? (
        <Group gap={4} wrap="wrap">
          {pending.map((warning) => <StatusBadge key={warning.code} tone="warning">{cooperativeWarningText(t, warning)}</StatusBadge>)}
        </Group>
      ) : '—'),
    },
    // what a contribution was settled at is the settlement's (cooperative.settlement): the others never get it
    ...(can(user, 'cooperative.settlement') ? [{ field: 'settled_value', name: t('cooperative.contributions.settled'), align: 'right', render: euro }] : []),
  ]

  return (
    <Stack gap="md">
      <form onSubmit={record} noValidate>
        <Group gap="sm" align="flex-end" wrap="wrap">
          <TextInput w={200} label={t('cooperative.contributions.weighing')} description={t('cooperative.contributions.weighing_help')} inputMode="numeric"
            value={weighing} onChange={(event) => setWeighing(event.currentTarget.value)} data-test-subj="cooperative-contribution-weighing" />
          <OnlineOnly>
            <Button type="submit" variant="default" loading={recording} disabled={!weighingId} data-test-subj="cooperative-contribution-record">
              {t('cooperative.contributions.record')}
            </Button>
          </OnlineOnly>
        </Group>
      </form>
      <ErrorAlert error={error || loadError} data-test-subj="cooperative-contributions-error" />
      <DataTable
        tableId="cooperative-contributions"
        items={rows}
        columns={columns}
        loading={loading}
        caption={t('cooperative.contributions.caption')}
        noItemsMessage={t('cooperative.contributions.empty')}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-contribution-row-${row.id}` })}
        data-test-subj="cooperative-contributions-table"
      />
      {admin && (
        <>
          <Prevalence campaignId={campaignId} />
          <Commitments campaignId={campaignId} />
        </>
      )}
    </Stack>
  )
}

function Prevalence({ campaignId }) {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const request = new AbortController()
    loadPrevalence(campaignId, { signal: request.signal }).then((value) => {
      setData(value)
      setError('')
    }).catch((failure) => {
      if (!request.signal.aborted) setError(cooperativeErrorText(t, failure, 'cooperative.prevalence.load_failed'))
    })
    return () => request.abort()
  }, [campaignId, t])
  const percent = (value) => (value ? formatPercent(value) : '—')
  return (
    <Paper withBorder p="md" data-test-subj="cooperative-prevalence">
      <Stack gap="sm">
        <Stack gap={4}>
          <Title order={3} size="h5">{t('cooperative.prevalence.title')}</Title>
          <Text size="xs" c="dimmed">{t('cooperative.prevalence.description')}</Text>
        </Stack>
        <ErrorAlert error={error} />
        {data && (
          <>
            <SimpleGrid cols={{ base: 2, sm: 4, lg: 7 }} spacing="md">
              <StatTile title={t('cooperative.prevalence.by_kg')} value={percent(data.kg_ratio_percent)} testSubj="cooperative-prevalence-kg"
                titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.by_value')} value={percent(data.value_ratio_percent)} testSubj="cooperative-prevalence-value"
                titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.members_kg')} value={kg(data.members_kg)} titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.purchases_kg')} value={kg(data.purchases_kg)}
                titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.own_kg')} value={kg(data.own_kg)} testSubj="cooperative-prevalence-own"
                titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.by_services')} value={percent(data.services_ratio_percent)} testSubj="cooperative-prevalence-services"
                titlePosition="bottom" withBorder={false} p={0} />
              <StatTile title={t('cooperative.prevalence.weighted')} value={percent(data.weighted_ratio_percent)} testSubj="cooperative-prevalence-weighted"
                titlePosition="bottom" withBorder={false} p={0} />
            </SimpleGrid>
            <Text size="xs" c="dimmed" data-test-subj="cooperative-prevalence-period">{t('cooperative.prevalence.period', { from: formatDate(data.period_start, FOUR_DIGIT_YEAR), to: formatDate(data.period_end, FOUR_DIGIT_YEAR) })}</Text>
            {data.warnings.map((warning) => (
              <Notice key={warning.basis} tone="warning" title={cooperativeWarningText(t, warning)} data-test-subj={`cooperative-prevalence-warning-${warning.basis}`} />
            ))}
          </>
        )}
      </Stack>
    </Paper>
  )
}

function Commitments({ campaignId }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const load = useCallback(async () => {
    try {
      setRows((await loadCommitments(campaignId))?.results ?? [])
      setError('')
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.commitments.load_failed'))
    }
  }, [campaignId, t])
  useEffect(() => { load() }, [load])
  return (
    <Paper withBorder p="md" data-test-subj="cooperative-commitments">
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Title order={3} size="h5">{t('cooperative.commitments.title')}</Title>
          <OnlineOnly>
            <Button variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)} data-test-subj="cooperative-commitment-new">{t('cooperative.commitments.new')}</Button>
          </OnlineOnly>
        </Group>
        <ErrorAlert error={error} />
        <DataTable
          items={rows}
          searchable={false}
          caption={t('cooperative.commitments.title')}
          noItemsMessage={t('cooperative.commitments.empty')}
          rowProps={(row) => ({ 'data-test-subj': `cooperative-commitment-row-${row.member.number}` })}
          actions={[{
            name: t('cooperative.commitments.edit'), icon: IconPencil, isPrimary: true, enabled: () => !offline.disabled,
            onClick: (row) => setEditing(row), 'data-test-subj': (row) => `cooperative-commitment-edit-${row.member.number}`,
          }]}
          columns={[
            { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
            { field: 'hectares', name: t('cooperative.commitments.hectares'), align: 'right', render: (value) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
            { field: 'expected_kg', name: t('cooperative.commitments.expected_kg'), align: 'right', render: (value) => kg(value) },
            { field: 'delivered_kg', name: t('cooperative.commitments.delivered_kg'), align: 'right', render: (value) => kg(value) },
            { field: 'effective_delivery_mode', name: t('cooperative.commitments.delivery_mode'), render: (mode) => t(`cooperative.delivery_modes.${mode}`) },
            { field: 'warnings', name: t('cooperative.contributions.warnings'), render: (warnings) => warnings.map((warning) => cooperativeWarningText(t, warning)).join(' ') || '—' },
          ]}
        />
      </Stack>
      {adding && <CommitmentModal campaignId={campaignId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
      {editing && <CommitmentModal campaignId={campaignId} commitment={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </Paper>
  )
}

// the commitment's fields as the form shows them: decimals as text, '' for none
const commitmentForm = (commitment) => ({
  member_id: commitment ? String(commitment.member.id) : '', hectares: commitment?.hectares ?? '', expected_kg: commitment?.expected_kg ?? '',
  obligation: commitment?.obligation ?? 'all_production', delivery_mode: commitment?.delivery_mode ?? '',
})
const EDITABLE = Object.freeze(['hectares', 'expected_kg', 'obligation', 'delivery_mode'])

// A member's commitment of the campaign: new (POST), or `commitment` changed (PATCH of the fields changed).
function CommitmentModal({ campaignId, commitment = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const [members, setMembers] = useState([])
  // a failed read of the members is said, never an empty choice
  const [membersError, setMembersError] = useState('')
  const [form, setForm] = useState(() => commitmentForm(commitment))
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const readMembers = useCallback(async (signal) => {
    setMembersError('')
    try {
      const list = await loadMembers({ status: 'active' }, { signal })
      setMembers(list)
      setForm((previous) => ({ ...previous, member_id: previous.member_id || String(list[0]?.id ?? '') }))
    } catch (failure) {
      if (failure?.name === 'AbortError' || signal?.aborted) return
      setMembersError(cooperativeErrorText(t, failure, 'cooperative.commitments.members_failed'))
    }
  }, [t])
  useEffect(() => {
    if (commitment) return undefined
    const request = new AbortController()
    readMembers(request.signal)
    return () => request.abort()
  }, [commitment, readMembers])
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setFieldErrors((previous) => ({ ...previous, [key]: null }))
  }
  const original = commitmentForm(commitment)
  const changed = commitment ? EDITABLE.filter((key) => String(form[key]) !== String(original[key])) : EDITABLE
  const hectares = form.hectares.trim() === '' ? '' : decimalValue(form.hectares, 2)
  const expected = form.expected_kg.trim() === '' ? '' : decimalValue(form.expected_kg, 3)
  const valid = form.member_id && hectares !== null && expected !== null && changed.length > 0
  const save = async () => {
    if (!valid || saving) return
    setSaving(true)
    setError('')
    setFieldErrors({})
    try {
      if (commitment) {
        const values = { hectares: hectares || null, expected_kg: expected || null, obligation: form.obligation, delivery_mode: form.delivery_mode }
        await updateCommitment(commitment.id, Object.fromEntries(changed.map((key) => [key, values[key]])))
      } else {
        const body = { member_id: Number(form.member_id), campaign_id: campaignId, obligation: form.obligation, delivery_mode: form.delivery_mode }
        if (hectares) body.hectares = hectares
        if (expected) body.expected_kg = expected
        await saveCommitment(body)
      }
      onSaved()
    } catch (failure) {
      const refusal = fieldRefusal(t, failure, 'cooperative.commitments.save_failed')
      if (refusal && Object.keys(refusal)[0] in form) setFieldErrors(refusal)
      else setError(cooperativeErrorText(t, failure, 'cooperative.commitments.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal opened onClose={saving ? () => {} : onClose}
      title={commitment ? t('cooperative.commitments.edit_title', { number: commitment.member.number }) : t('cooperative.commitments.new')}
      attributes={{ content: { 'data-test-subj': 'cooperative-commitment-modal' } }}>
      <Stack gap="md">
        {commitment ? (
          <Text size="sm" data-test-subj="cooperative-commitment-member">{`${commitment.member.number} - ${commitment.member.full_name}`}</Text>
        ) : (
          <>
            <NativeSelect label={t('cooperative.contributions.member')} data={members.map((member) => ({ value: String(member.id), label: `${member.number} - ${member.customer.full_name}` }))}
              value={form.member_id} onChange={(event) => set('member_id')(event.currentTarget.value)} data-test-subj="cooperative-commitment-member" />
            <ErrorAlert error={membersError} onRetry={() => readMembers()} data-test-subj="cooperative-commitment-members-error" />
          </>
        )}
        <DecimalInput label={t('cooperative.commitments.hectares')} error={fieldErrors.hectares ?? (hectares === null)} value={form.hectares} onChange={set('hectares')}
          data-test-subj="cooperative-commitment-hectares" />
        <DecimalInput label={t('cooperative.commitments.expected_kg')} unit="kg" error={fieldErrors.expected_kg ?? (expected === null)} value={form.expected_kg} onChange={set('expected_kg')}
          data-test-subj="cooperative-commitment-expected" />
        <NativeSelect label={t('cooperative.commitments.obligation')} data={['all_production', 'quota'].map((value) => ({ value, label: t(`cooperative.obligations.${value}`) }))}
          error={fieldErrors.obligation ?? null}
          value={form.obligation} onChange={(event) => set('obligation')(event.currentTarget.value)} data-test-subj="cooperative-commitment-obligation" />
        <NativeSelect label={t('cooperative.commitments.delivery_mode')}
          data={['', 'contribution', 'service'].map((value) => ({ value, label: t(`cooperative.delivery_modes.${value || 'default'}`) }))}
          error={fieldErrors.delivery_mode ?? null}
          value={form.delivery_mode} onChange={(event) => set('delivery_mode')(event.currentTarget.value)} data-test-subj="cooperative-commitment-mode" />
        <ErrorAlert error={error} data-test-subj="cooperative-commitment-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={saving} data-test-subj="cooperative-commitment-cancel">{t('cooperative.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" onClick={save} loading={saving} disabled={!valid} data-test-subj="cooperative-commitment-save">{t('cooperative.save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
