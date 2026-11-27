import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { formatDateTime, formatPercent } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { loadCommitments, loadContributions, loadMembers, loadPrevalence, recordContribution, saveCommitment } from './cooperativeApi'
import { cooperativeErrorText, cooperativeWarningText, dayText, decimalValue, euro, kg } from './cooperativeModel'

// The contributions of the campaign (WH-C §2.2 points 1, 3, 7): the members' deliveries that became the
// cooperative's (OliveIntake `contribution`, with their A1 and later the B3 of WH-P: purchases.write,
// STAFF) in `cooperative-contributions-table`, a validated own weighing recorded as a contribution
// (`cooperative-contribution-weighing`, `cooperative-contribution-record`); for the ADMINS the members'
// commitments (`cooperative-commitments`, `cooperative-commitment-new`) with their shortfall, and the
// mutual prevalence (`cooperative-prevalence`, informative). Contract: { user, campaign }.
export default function ContributionsTab({ user, campaign }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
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
      setError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(cooperativeErrorText(t, failure, 'cooperative.contributions.load_failed'))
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
    if (!weighingId) return
    setRecording(true)
    setError('')
    try {
      const intake = await recordContribution(weighingId)
      addToast({ title: t('cooperative.contributions.recorded', { kg: kg(intake.kg) }), color: 'success' })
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
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => (member ? `${member.number} - ${member.full_name}` : '—') },
    { field: 'kg', name: t('cooperative.contributions.kg'), render: (value) => kg(value) },
    { field: 'receipt_number', name: t('cooperative.contributions.receipt'), render: (value) => value ?? '—' },
    { field: 'queue_ticket_id', name: t('cooperative.contributions.partita'), render: (value) => (value ? `#${value}` : t('cooperative.contributions.not_milled')) },
    {
      field: 'pending_confirmations', name: t('cooperative.contributions.warnings'), render: (pending) => (pending?.length ? (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          {pending.map((warning) => <EuiFlexItem grow={false} key={warning.code}><EuiBadge color="warning">{cooperativeWarningText(t, warning)}</EuiBadge></EuiFlexItem>)}
        </EuiFlexGroup>
      ) : '—'),
    },
    // what a contribution was settled at is the settlement's (cooperative.settlement): the others never get it
    ...(can(user, 'cooperative.settlement') ? [{ field: 'settled_value', name: t('cooperative.contributions.settled'), render: euro }] : []),
  ]

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('cooperative.contributions.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiForm component="form" onSubmit={record}>
        <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.contributions.weighing')} helpText={t('cooperative.contributions.weighing_help')}>
              <EuiFieldText value={weighing} inputMode="numeric" onChange={(event) => setWeighing(event.target.value)} data-test-subj="cooperative-contribution-weighing" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace>
              <OnlineOnly>
                <EuiButton type="submit" isLoading={recording} isDisabled={!weighingId} data-test-subj="cooperative-contribution-record">
                  {t('cooperative.contributions.record')}
                </EuiButton>
              </OnlineOnly>
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiForm>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-contributions-error" /><EuiSpacer size="m" /></>}
      <EuiBasicTable
        tableCaption={t('cooperative.contributions.caption')}
        items={rows}
        columns={columns}
        loading={loading}
        noItemsMessage={t('cooperative.contributions.empty')}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-contribution-row-${row.id}` })}
        data-test-subj="cooperative-contributions-table"
      />
      {admin && (
        <>
          <EuiSpacer size="l" />
          <Prevalence campaignId={campaignId} />
          <EuiSpacer size="l" />
          <Commitments campaignId={campaignId} />
        </>
      )}
    </>
  )
}

function Prevalence({ campaignId }) {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const request = new AbortController()
    loadPrevalence(campaignId, { signal: request.signal }).then(setData).catch((failure) => {
      if (!request.signal.aborted) setError(cooperativeErrorText(t, failure, 'cooperative.prevalence.load_failed'))
    })
    return () => request.abort()
  }, [campaignId, t])
  return (
    <EuiPanel hasBorder data-test-subj="cooperative-prevalence">
      <EuiTitle size="xs"><h3>{t('cooperative.prevalence.title')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('cooperative.prevalence.description')}</p></EuiText>
      <EuiSpacer size="s" />
      {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} />}
      {data && (
        <>
          <EuiFlexGroup responsive={false} wrap>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={data.kg_ratio_percent ? formatPercent(data.kg_ratio_percent) : '—'} description={t('cooperative.prevalence.by_kg')} data-test-subj="cooperative-prevalence-kg" /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={data.value_ratio_percent ? formatPercent(data.value_ratio_percent) : '—'} description={t('cooperative.prevalence.by_value')} data-test-subj="cooperative-prevalence-value" /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={kg(data.members_kg)} description={t('cooperative.prevalence.members_kg')} /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={kg(data.purchases_kg)} description={t('cooperative.prevalence.purchases_kg')} /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={kg(data.own_kg)} description={t('cooperative.prevalence.own_kg')} data-test-subj="cooperative-prevalence-own" /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={data.services_ratio_percent ? formatPercent(data.services_ratio_percent) : '—'} description={t('cooperative.prevalence.by_services')} data-test-subj="cooperative-prevalence-services" /></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiStat titleSize="s" title={data.weighted_ratio_percent ? formatPercent(data.weighted_ratio_percent) : '—'} description={t('cooperative.prevalence.weighted')} data-test-subj="cooperative-prevalence-weighted" /></EuiFlexItem>
          </EuiFlexGroup>
          <EuiText size="xs" color="subdued"><p data-test-subj="cooperative-prevalence-period">{t('cooperative.prevalence.period', { from: dayText(data.period_start), to: dayText(data.period_end) })}</p></EuiText>
          {data.warnings.map((warning) => (
            <EuiCallOut key={warning.basis} size="s" color="warning" iconType="warning" title={cooperativeWarningText(t, warning)}
              data-test-subj={`cooperative-prevalence-warning-${warning.basis}`} />
          ))}
        </>
      )}
    </EuiPanel>
  )
}

function Commitments({ campaignId }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const load = useCallback(async () => {
    try {
      setRows((await loadCommitments(campaignId))?.results ?? [])
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.commitments.load_failed'))
    }
  }, [campaignId, t])
  useEffect(() => { load() }, [load])
  return (
    <EuiPanel hasBorder data-test-subj="cooperative-commitments">
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false}>
        <EuiFlexItem><EuiTitle size="xs"><h3>{t('cooperative.commitments.title')}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <OnlineOnly>
            <EuiButtonEmpty size="s" iconType="plus" onClick={() => setAdding(true)} data-test-subj="cooperative-commitment-new">{t('cooperative.commitments.new')}</EuiButtonEmpty>
          </OnlineOnly>
        </EuiFlexItem>
      </EuiFlexGroup>
      {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} />}
      <EuiBasicTable
        tableCaption={t('cooperative.commitments.title')}
        items={rows}
        noItemsMessage={t('cooperative.commitments.empty')}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-commitment-row-${row.member.number}` })}
        columns={[
          { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
          { field: 'hectares', name: t('cooperative.commitments.hectares'), render: (value) => value ?? '—' },
          { field: 'expected_kg', name: t('cooperative.commitments.expected_kg'), render: (value) => kg(value) },
          { field: 'delivered_kg', name: t('cooperative.commitments.delivered_kg'), render: (value) => kg(value) },
          { field: 'effective_delivery_mode', name: t('cooperative.commitments.delivery_mode'), render: (mode) => t(`cooperative.delivery_modes.${mode}`) },
          { field: 'warnings', name: t('cooperative.contributions.warnings'), render: (warnings) => warnings.map((warning) => cooperativeWarningText(t, warning)).join(' ') || '—' },
        ]}
      />
      {adding && <CommitmentModal campaignId={campaignId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </EuiPanel>
  )
}

function CommitmentModal({ campaignId, onClose, onSaved }) {
  const { t } = useTranslation()
  const [members, setMembers] = useState([])
  const [form, setForm] = useState({ member_id: '', hectares: '', expected_kg: '', obligation: 'all_production', delivery_mode: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    loadMembers({ status: 'active' }).then((list) => {
      setMembers(list)
      setForm((previous) => ({ ...previous, member_id: previous.member_id || String(list[0]?.id ?? '') }))
    }).catch(() => setMembers([]))
  }, [])
  const set = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))
  const hectares = form.hectares.trim() === '' ? '' : decimalValue(form.hectares, 2)
  const expected = form.expected_kg.trim() === '' ? '' : decimalValue(form.expected_kg, 3)
  const valid = form.member_id && hectares !== null && expected !== null
  const save = async () => {
    if (!valid) return
    setSaving(true)
    setError('')
    try {
      const body = { member_id: Number(form.member_id), campaign_id: campaignId, obligation: form.obligation, delivery_mode: form.delivery_mode }
      if (hectares) body.hectares = hectares
      if (expected) body.expected_kg = expected
      await saveCommitment(body)
      onSaved()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.commitments.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <EuiModal onClose={onClose} data-test-subj="cooperative-commitment-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('cooperative.commitments.new')}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiFormRow label={t('cooperative.contributions.member')}>
          <EuiSelect options={members.map((member) => ({ value: member.id, text: `${member.number} - ${member.customer.full_name}` }))} value={form.member_id}
            onChange={set('member_id')} data-test-subj="cooperative-commitment-member" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.commitments.hectares')} isInvalid={hectares === null}>
          <EuiFieldText value={form.hectares} inputMode="decimal" onChange={set('hectares')} data-test-subj="cooperative-commitment-hectares" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.commitments.expected_kg')} isInvalid={expected === null}>
          <EuiFieldText value={form.expected_kg} inputMode="decimal" append="kg" onChange={set('expected_kg')} data-test-subj="cooperative-commitment-expected" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.commitments.obligation')}>
          <EuiSelect options={['all_production', 'quota'].map((value) => ({ value, text: t(`cooperative.obligations.${value}`) }))} value={form.obligation}
            onChange={set('obligation')} data-test-subj="cooperative-commitment-obligation" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.commitments.delivery_mode')}>
          <EuiSelect options={['', 'contribution', 'service'].map((value) => ({ value, text: t(`cooperative.delivery_modes.${value || 'default'}`) }))}
            value={form.delivery_mode} onChange={set('delivery_mode')} data-test-subj="cooperative-commitment-mode" />
        </EuiFormRow>
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-commitment-error" /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-commitment-cancel">{t('cooperative.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill onClick={save} isLoading={saving} isDisabled={!valid} data-test-subj="cooperative-commitment-save">{t('cooperative.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
