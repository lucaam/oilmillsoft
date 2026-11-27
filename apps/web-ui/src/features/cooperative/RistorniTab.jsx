import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiCallOut,
  EuiDatePicker,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'
import { onDataChanged } from '../../lib/api'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { allocateRistorno, approveRistorno, createRistorno, deleteRistorno, loadRistorni } from './cooperativeApi'
import { RISTORNO_BASES, amountValue, cooperativeErrorText, cooperativeWarningText, dayText, euro, percentValue } from './cooperativeModel'

// The ristorni (WH-C §2.2 point 6, cooperative.settlement): the meeting's resolution with its total,
// basis and part to capital (`cooperative-ristorno-form`), its allocation by the basis (never above
// the resolution: `ristorno_exceeds_resolution`), its approval (the shares to capital and the cash to
// pay, the withholding when the policy says so) and the deduction's reference of its date
// (`legal_note`). Contract: { campaign }.
export default function RistorniTab({ campaign }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const [notes, setNotes] = useState({})
  const campaignId = campaign?.id

  const load = useCallback(async () => {
    try {
      setRows((await loadRistorni(campaignId))?.results ?? [])
      setError('')
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.ristorni.load_failed'))
    }
  }, [campaignId, t])

  useEffect(() => {
    load()
    return onDataChanged(['cooperative.'], () => load())
  }, [load])

  const act = async (ristorno, call, successKey) => {
    setError('')
    try {
      const result = await call()
      setNotes((previous) => ({ ...previous, [ristorno.id]: result?.result_warnings ?? [] }))
      addToast({ title: t(successKey), color: 'success' })
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.request_failed'))
    } finally {
      load()
    }
  }

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('cooperative.ristorni.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <RistornoForm campaignId={campaignId} onSaved={load} />
      {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-ristorni-error" /></>}
      {rows.map((ristorno) => (
        <div key={ristorno.id}>
          <EuiSpacer size="m" />
          <EuiPanel hasBorder data-test-subj={`cooperative-ristorno-${ristorno.id}`}>
            <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <EuiTitle size="xs"><h3>{t('cooperative.ristorni.title', { ref: ristorno.resolution_ref, date: dayText(ristorno.resolution_date) })}</h3></EuiTitle>
              </EuiFlexItem>
              <EuiFlexItem grow={false}><EuiBadge color={ristorno.status === 'approved' ? 'success' : 'warning'}>{t(`cooperative.plan_statuses.${ristorno.status}`)}</EuiBadge></EuiFlexItem>
            </EuiFlexGroup>
            <EuiText size="s">
              <p>{t('cooperative.ristorni.summary', { total: euro(ristorno.total_amount), allocated: euro(ristorno.allocated),
                basis: t(`cooperative.ristorni.basis_${ristorno.basis}`), capital: ristorno.capital_percent })}</p>
              {ristorno.legal_note && <p data-test-subj={`cooperative-ristorno-note-${ristorno.id}`}>{t('cooperative.ristorni.legal_note', { reference: ristorno.legal_note })}</p>}
            </EuiText>
            <EuiBasicTable
              tableCaption={t('cooperative.ristorni.allocations')}
              items={ristorno.allocations}
              noItemsMessage={t('cooperative.ristorni.no_allocations')}
              columns={[
                { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
                { field: 'amount', name: t('cooperative.ristorni.amount'), render: euro },
                { field: 'capital_amount', name: t('cooperative.ristorni.capital'), render: euro },
                { field: 'cash_amount', name: t('cooperative.ristorni.cash'), render: euro },
                { field: 'withholding_amount', name: t('cooperative.ristorni.withholding'), render: euro },
              ]}
            />
            {(notes[ristorno.id] ?? []).map((warning) => (
              <EuiText key={warning.code} size="xs" color="subdued"><p>{cooperativeWarningText(t, warning)}</p></EuiText>
            ))}
            {ristorno.status === 'draft' && (
              <>
                <EuiSpacer size="s" />
                <EuiFlexGroup gutterSize="s" responsive={false} wrap>
                  <EuiFlexItem grow={false}>
                    <OnlineOnly><EuiButton size="s" onClick={() => act(ristorno, () => allocateRistorno(ristorno.id, {}), 'cooperative.ristorni.allocated_ok')}
                      data-test-subj={`cooperative-ristorno-allocate-${ristorno.id}`}>{t('cooperative.ristorni.allocate')}</EuiButton></OnlineOnly>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <OnlineOnly><EuiButton size="s" fill color="success" isDisabled={!ristorno.allocations.length}
                      onClick={() => act(ristorno, () => approveRistorno(ristorno.id, {}), 'cooperative.ristorni.approved_ok')}
                      data-test-subj={`cooperative-ristorno-approve-${ristorno.id}`}>{t('cooperative.ristorni.approve')}</EuiButton></OnlineOnly>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <OnlineOnly><EuiButton size="s" color="danger" onClick={() => act(ristorno, () => deleteRistorno(ristorno.id), 'cooperative.ristorni.deleted_ok')}
                      data-test-subj={`cooperative-ristorno-delete-${ristorno.id}`}>{t('cooperative.ristorni.delete')}</EuiButton></OnlineOnly>
                  </EuiFlexItem>
                </EuiFlexGroup>
              </>
            )}
          </EuiPanel>
        </div>
      ))}
    </>
  )
}

function RistornoForm({ campaignId, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ resolution_date: moment(millToday()), resolution_ref: '', total_amount: '', basis: 'value', capital_percent: '0' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))
  const total = amountValue(form.total_amount)
  const capital = percentValue(form.capital_percent)
  const valid = form.resolution_date && form.resolution_ref.trim() && total && capital !== null
  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    setSaving(true)
    setError('')
    try {
      await createRistorno({ campaign_id: campaignId, resolution_date: form.resolution_date.format('YYYY-MM-DD'), resolution_ref: form.resolution_ref.trim(),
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
    <EuiPanel hasBorder data-test-subj="cooperative-ristorno-form">
      <EuiTitle size="xs"><h3>{t('cooperative.ristorni.new')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiForm component="form" onSubmit={save}>
        <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.ristorni.resolution_date')}>
              <EuiDatePicker selected={form.resolution_date} onChange={(value) => setForm((previous) => ({ ...previous, resolution_date: value }))}
                maxDate={moment(millToday())} dateFormat="DD/MM/YYYY" data-test-subj="cooperative-ristorno-date" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.ristorni.resolution_ref')}>
              <EuiFieldText value={form.resolution_ref} maxLength={120} onChange={set('resolution_ref')} data-test-subj="cooperative-ristorno-ref" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.ristorni.total')} isInvalid={form.total_amount !== '' && !total}>
              <EuiFieldText value={form.total_amount} inputMode="decimal" append="€" onChange={set('total_amount')} data-test-subj="cooperative-ristorno-total" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.ristorni.basis')}>
              <EuiSelect options={RISTORNO_BASES.map((value) => ({ value, text: t(`cooperative.ristorni.basis_${value}`) }))} value={form.basis}
                onChange={set('basis')} data-test-subj="cooperative-ristorno-basis" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.ristorni.capital_percent')} isInvalid={capital === null}>
              <EuiFieldText value={form.capital_percent} inputMode="decimal" append="%" onChange={set('capital_percent')} data-test-subj="cooperative-ristorno-capital" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace>
              <OnlineOnly><EuiButton fill type="submit" isLoading={saving} isDisabled={!valid} data-test-subj="cooperative-ristorno-save">{t('cooperative.ristorni.create')}</EuiButton></OnlineOnly>
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-ristorno-form-error" /></>}
      </EuiForm>
    </EuiPanel>
  )
}
