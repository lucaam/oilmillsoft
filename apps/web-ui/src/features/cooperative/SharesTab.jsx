import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDatePicker,
  EuiFieldText,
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
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ConfirmationFields from './ConfirmationFields'
import ReasonModal from './ReasonModal'
import { loadMember, loadMembers, recordShares, voidShareMovement } from './cooperativeApi'
import { SHARE_KINDS, amountValue, confirmationWarnings, cooperativeErrorText, dayText, euro, reasonValid } from './cooperativeModel'

// The shares (WH-C §2.2 point 2, cooperative.members): each member's shares, subscribed, paid and
// outstanding (`cooperative-shares-row-<number>`), a movement recorded (`cooperative-shares-record-<number>`
// → `cooperative-shares-modal`: subscription by shares × the statute's nominal value, payment, refund,
// revaluation; outside the statute's values a confirmation with a reason), the movements of a member
// (`cooperative-shares-movements`) with their void. Contract: { user, overview }.
export default function SharesTab({ user, overview }) {
  const { t } = useTranslation()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(null)
  const [selected, setSelected] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const controller = useRef(null)
  const editable = can(user, 'cooperative.members')

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setMembers(await loadMembers({}, { signal: request.signal }))
      setError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(cooperativeErrorText(t, failure, 'cooperative.shares.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  const loadSelected = useCallback(async (id) => {
    if (!id) return
    try {
      setSelected(await loadMember(id))
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.shares.load_failed'))
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['cooperative.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const statute = [overview?.share_nominal_value, overview?.share_value_min, overview?.share_value_max]
  const columns = [
    { field: 'number', name: t('cooperative.members.number'), width: '90px' },
    { field: 'customer', name: t('cooperative.members.name'), render: (customer) => customer.full_name },
    { field: 'shares', name: t('cooperative.shares.count'), render: (shares) => shares.shares },
    { field: 'shares', name: t('cooperative.shares.subscribed'), render: (shares) => euro(shares.subscribed) },
    { field: 'shares', name: t('cooperative.shares.paid'), render: (shares) => euro(shares.paid) },
    { field: 'shares', name: t('cooperative.shares.outstanding'), render: (shares) => euro(shares.outstanding) },
    {
      name: t('cooperative.actions'), render: (member) => (
        <>
          <EuiButtonEmpty size="s" iconType="list" onClick={() => loadSelected(member.id)} data-test-subj={`cooperative-shares-show-${member.number}`}>
            {t('cooperative.shares.movements')}
          </EuiButtonEmpty>
          {editable && (
            <OnlineOnly showReason={false}>
              <EuiButtonEmpty size="s" iconType="plusInCircle" onClick={() => setRecording(member)} data-test-subj={`cooperative-shares-record-${member.number}`}>
                {t('cooperative.shares.record')}
              </EuiButtonEmpty>
            </OnlineOnly>
          )}
        </>
      ),
    },
  ]

  const voidMovement = async (reason) => {
    setSelected(await voidShareMovement(voiding.id, { reason }))
    setVoiding(null)
    load()
  }

  return (
    <>
      <EuiText size="s" color="subdued">
        <p>{t('cooperative.shares.description')}</p>
        <p data-test-subj="cooperative-shares-statute">{t('cooperative.shares.statute', {
          nominal: euro(statute[0]), min: euro(statute[1]), max: euro(statute[2]),
        })}</p>
      </EuiText>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-shares-error" /><EuiSpacer size="m" /></>}
      <EuiBasicTable
        tableCaption={t('cooperative.shares.caption')}
        items={members.filter((member) => member.status === 'active' || Number(member.shares.paid) !== 0)}
        columns={columns}
        loading={loading}
        noItemsMessage={t('cooperative.members.empty')}
        rowProps={(member) => ({ 'data-test-subj': `cooperative-shares-row-${member.number}` })}
        data-test-subj="cooperative-shares-table"
      />
      {selected && (
        <>
          <EuiSpacer size="l" />
          <EuiPanel hasBorder data-test-subj="cooperative-shares-movements">
            <EuiTitle size="xs"><h3>{t('cooperative.shares.movements_of', { number: selected.number })}</h3></EuiTitle>
            <EuiSpacer size="s" />
            <EuiBasicTable
              tableCaption={t('cooperative.shares.movements')}
              items={selected.share_movements}
              rowProps={(movement) => ({ 'data-test-subj': `cooperative-share-movement-${movement.id}` })}
              columns={[
                { field: 'occurred_on', name: t('cooperative.shares.date'), render: dayText },
                { field: 'kind', name: t('cooperative.shares.kind'), render: (kind) => t(`cooperative.share_kinds.${kind}`) },
                { field: 'shares', name: t('cooperative.shares.count'), render: (value) => value ?? '—' },
                { field: 'amount', name: t('cooperative.shares.amount'), render: euro },
                { field: 'voided_at', name: t('cooperative.shares.state'), render: (voided) => (voided ? t('cooperative.voided') : t('cooperative.live')) },
                {
                  name: t('cooperative.actions'), render: (movement) => (editable && !movement.voided_at && movement.kind !== 'ristorno_capital' ? (
                    <OnlineOnly showReason={false}>
                      <EuiButtonEmpty size="s" color="danger" onClick={() => setVoiding(movement)} data-test-subj={`cooperative-share-void-${movement.id}`}>
                        {t('cooperative.void')}
                      </EuiButtonEmpty>
                    </OnlineOnly>
                  ) : null),
                },
              ]}
            />
          </EuiPanel>
        </>
      )}
      {voiding && (
        <ReasonModal title={t('cooperative.shares.void_title')} testSubj="cooperative-share-void-modal" onConfirm={voidMovement}
          onClose={() => setVoiding(null)} />
      )}
      {recording && (
        <ShareModal member={recording} nominal={statute[0]} onClose={() => setRecording(null)}
          onSaved={(member) => { setRecording(null); setSelected(member); load() }} />
      )}
    </>
  )
}

function ShareModal({ member, nominal, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [form, setForm] = useState({ kind: 'subscription', occurred_on: moment(millToday()), shares: '', amount: '', reference: '' })
  const [warnings, setWarnings] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }))
    setWarnings(null)
  }
  const shares = form.shares.trim() === '' ? null : (/^\d{1,6}$/.test(form.shares.trim()) && Number(form.shares) > 0 ? Number(form.shares) : NaN)
  const amount = form.amount.trim() === '' ? null : amountValue(form.amount)
  const bySharesOnly = form.kind === 'subscription' && nominal
  const valid = !Number.isNaN(shares) && amount !== undefined && (form.amount.trim() === '' || amount !== null)
    && (bySharesOnly ? (shares !== null || amount !== null) : amount !== null) && form.occurred_on
    && (!warnings || reasonValid(reason))

  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    setSaving(true)
    setError('')
    const body = { kind: form.kind, occurred_on: form.occurred_on.format('YYYY-MM-DD') }
    if (shares) body.shares = shares
    if (amount) body.amount = amount
    if (form.reference.trim()) body.reference = form.reference.trim()
    if (warnings) {
      body.acknowledge = warnings.map((warning) => warning.code)
      body.reason = reason.trim()
    }
    try {
      const saved = await recordShares(member.id, body)
      addToast({ title: t('cooperative.shares.saved'), color: 'success' })
      onSaved(saved)
    } catch (failure) {
      const pending = confirmationWarnings(failure)
      if (pending) setWarnings(pending)
      else setError(cooperativeErrorText(t, failure, 'cooperative.shares.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <EuiModal onClose={onClose} data-test-subj="cooperative-shares-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('cooperative.shares.record_title', { number: member.number })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiForm component="form" id="cooperative-shares-form" onSubmit={save}>
          <EuiFormRow label={t('cooperative.shares.kind')}>
            <EuiSelect options={SHARE_KINDS.map((value) => ({ value, text: t(`cooperative.share_kinds.${value}`) }))} value={form.kind}
              onChange={set('kind')} data-test-subj="cooperative-shares-kind" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.shares.date')}>
            <EuiDatePicker selected={form.occurred_on} onChange={(value) => setForm((previous) => ({ ...previous, occurred_on: value }))}
              maxDate={moment(millToday())} dateFormat="DD/MM/YYYY" data-test-subj="cooperative-shares-date" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.shares.count')} helpText={bySharesOnly ? t('cooperative.shares.count_help', { nominal: euro(nominal) }) : undefined}
            isInvalid={Number.isNaN(shares)}>
            <EuiFieldText value={form.shares} inputMode="numeric" onChange={set('shares')} data-test-subj="cooperative-shares-count" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.shares.amount')} isInvalid={form.amount.trim() !== '' && amount === null}
            error={t('cooperative.invalid_amount')}>
            <EuiFieldText value={form.amount} inputMode="decimal" append="€" onChange={set('amount')} data-test-subj="cooperative-shares-amount" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.shares.reference')}>
            <EuiFieldText value={form.reference} maxLength={64} onChange={set('reference')} data-test-subj="cooperative-shares-reference" />
          </EuiFormRow>
          <ConfirmationFields warnings={warnings} reason={reason} onReason={setReason} testSubj="cooperative-shares-confirm" />
          {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-shares-save-error" /></>}
        </EuiForm>
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-shares-cancel">{t('cooperative.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill type="submit" form="cooperative-shares-form" isLoading={saving} isDisabled={!valid} data-test-subj="cooperative-shares-save">
            {warnings ? t('cooperative.confirm.save') : t('cooperative.save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
