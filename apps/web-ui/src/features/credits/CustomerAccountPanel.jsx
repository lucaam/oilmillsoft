import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import PaymentReminderAction from '../notifications/PaymentReminderAction'
import { apiFetch } from '../../lib/api'
import { formatDateTime, formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import LinkDocumentFlyout from './LinkDocumentFlyout'
import PaymentFlyout from './PaymentFlyout'
import ReasonModal from './ReasonModal'
import { VAT_REGIMES, VOID_REASON_MIN, documentLabel, errorText, loadAccount, useSubmissionKeys } from './creditsApi'
import VoidModal from './VoidModal'

// The "Contabilità" tab of the customer edit flyout (docs/specs/fase-2-pagamenti-e-limiti.md
// §2.8): campaign selector, totals, credits and payments, and their actions. Owner: WP-PAG.
//   customerAccountTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     whether the flyout of this customer gets the tab, for this user (can(user, 'credits.read')):
//     { id: 'account', labelKey: 'credits.account_tab', 'data-test-subj': 'credits-account-tab' }.
//   <CustomerAccountPanel customer user onChanged />: the content of the tab while it is selected
//     (the form's footer, save included, is hidden meanwhile). Also the expanded row of
//     CreditsPage (`compact`: no terms form).
// Actions: record a payment, allocate an advance, link the document issued later, void a
// payment (ADMINS), agree a due date (ADMINS), the reminder (WP-NOT's PaymentReminderAction),
// the payment terms and the VAT regime (an attribute: no VAT is computed).
export function customerAccountTab({ user, customer } = {}) {
  if (!customer?.id || !can(user, 'credits.read')) return null
  return { id: 'account', labelKey: 'credits.account_tab', 'data-test-subj': 'credits-account-tab' }
}

function TermsForm({ customer, terms, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [days, setDays] = useState(terms.payment_terms_days ?? '')
  const [agreement, setAgreement] = useState(terms.payment_terms_agreement || '')
  const [regime, setRegime] = useState(terms.vat_regime || 'unknown')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submissions = useSubmissionKeys()
  const save = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const body = { payment_terms_days: days === '' ? null : Number(days), payment_terms_agreement: agreement.trim(), vat_regime: regime }
    try {
      // a retry after no answer is replayed by the server, never applied twice
      await submissions.send(`terms:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(`/customers/${customer.id}/payment-terms/`, {
        method: 'PATCH', body, idempotencyKey,
      }))
      addToast({ title: t('credits.terms.saved'), color: 'success' })
      onSaved?.()
    } catch (err) {
      setError(errorText(err, 'credits.terms.save_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiPanel hasBorder paddingSize="m" data-test-subj="credits-terms">
      <EuiTitle size="xxs"><h4>{t('credits.terms.title')}</h4></EuiTitle>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="m" wrap>
        <EuiFlexItem>
          <EuiFormRow label={t('credits.terms.days')} helpText={t('credits.terms.days_help')}>
            <EuiFieldNumber min={0} max={365} value={days} onChange={(event) => setDays(event.target.value)} data-test-subj="credits-terms-days" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('credits.terms.agreement')} helpText={t('credits.no_personal_data')}>
            <EuiFieldText value={agreement} maxLength={200} onChange={(event) => setAgreement(event.target.value)} data-test-subj="credits-terms-agreement" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('credits.terms.vat_regime')} helpText={t('credits.terms.vat_regime_help')}>
            <EuiSelect
              options={VAT_REGIMES.map((value) => ({ value, text: t(`credits.vat_regimes.${value}`) }))}
              value={regime}
              onChange={(event) => setRegime(event.target.value)}
              data-test-subj="credits-terms-vat-regime"
            />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="credits-terms-error" />}
      <EuiSpacer size="s" />
      <OnlineOnly>
        <EuiButton size="s" isLoading={busy} onClick={save} data-test-subj="credits-terms-save">{t('credits.terms.save')}</EuiButton>
      </OnlineOnly>
    </EuiPanel>
  )
}

export default function CustomerAccountPanel({ customer, user, onChanged, compact = false }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [campaign, setCampaign] = useState('')
  const [account, setAccount] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [paying, setPaying] = useState(false)
  const [linking, setLinking] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [agreeing, setAgreeing] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const submissions = useSubmissionKeys()

  const load = useCallback(async () => {
    try {
      setAccount(await loadAccount(customer.id, campaign))
      setLoadError('')
    } catch (err) {
      setLoadError(errorText(err, 'credits.account.load_failed'))
    }
  }, [customer.id, campaign])

  useEffect(() => { load() }, [load])

  const changed = () => {
    load()
    onChanged?.()
  }

  if (!can(user, 'credits.read') || !customer?.id) return null
  if (loadError) return <EuiCallOut color="danger" title={loadError} data-test-subj="credits-account-error" />
  if (!account) return <EuiSkeletonText lines={6} />

  const allocate = async (payment) => {
    setBusyId(payment.id)
    try {
      await submissions.send(`allocate:${payment.id}`, (idempotencyKey) => apiFetch(`/payments/${payment.id}/allocations/`, {
        method: 'POST', body: { auto: true }, idempotencyKey,
      }))
      addToast({ title: t('credits.account.allocated'), color: 'success' })
      changed()
    } catch (err) {
      addToast({ title: errorText(err, 'credits.account.allocate_failed'), color: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  // review C4: {void_kind, reason, corrective_number?, corrective_date?} from VoidModal
  const voidPayment = async (fields) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`/payments/${voiding.id}/void/`, {
        method: 'POST', body: fields, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'credits.account.void_failed'))
    }
    addToast({ title: t('credits.account.voided'), color: 'success' })
    setVoiding(null)
    changed()
  }

  const agreeDue = async ({ reason, date }) => {
    try {
      await submissions.send(`due:${agreeing.id}:${date}:${reason}`, (idempotencyKey) => apiFetch(`/credits/${agreeing.id}/`, {
        method: 'PATCH', body: { due_date: date, agreement_note: reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'credits.account.due_failed'))
    }
    addToast({ title: t('credits.account.due_saved'), color: 'success' })
    setAgreeing(null)
    changed()
  }

  const openCredits = account.credits.filter((credit) => credit.status === 'open' && Number(credit.residual) > 0)
  const creditColumns = [
    { field: 'queue_number', name: t('credits.columns.partita'), render: (number, credit) => `${number} · ${credit.campaign.label}` },
    { field: 'created_at', name: t('credits.columns.date'), render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'amount_due', name: t('credits.columns.amount_due'), render: (value, credit) => (
      <>{formatEuro(value)}{credit.is_provisional && <> <EuiBadge color="hollow">{t('credits.provisional')}</EuiBadge></>}</>
    ) },
    { field: 'residual', name: t('credits.columns.residual'), render: (value) => formatEuro(value) },
    { field: 'due_date', name: t('credits.columns.due_date'), render: (value, credit) => (
      <>{value || '—'}{credit.overdue_days > 0 && <> <EuiBadge color="danger">{t('credits.badge.overdue', { count: credit.overdue_days })}</EuiBadge></>}</>
    ) },
    { field: 'documents', name: t('credits.columns.documents'), render: (documents) => (documents.length
      ? documents.map((document) => <div key={document.link_id}>{documentLabel(t, document)}{document.voided ? ` (${t('credits.voided')})` : ''}</div>)
      : '—') },
    // review C1: the amount to certify is the delivery's total (cash and the molenda's value)
    { field: 'certification', name: t('credits.certification.title'), render: (certification, credit) => (certification ? (
      <span data-test-subj={`credits-account-certification-${credit.id}`}>
        {t('credits.certification.summary', {
          total: formatEuro(certification.amount_to_certify), oil: formatEuro(certification.oil_value), certified: formatEuro(certification.certified),
        })}
        {Number(certification.missing) > 0 && <> <EuiBadge color="warning">{t('credits.certification.missing', { amount: formatEuro(certification.missing) })}</EuiBadge></>}
      </span>
    ) : '—') },
    { field: 'status', name: t('credits.columns.status'), render: (value) => t(`credits.statuses.${value}`) },
    ...(can(user, 'credits.agree_due') ? [{
      name: t('credits.columns.actions'),
      render: (credit) => (credit.status === 'open' ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" onClick={() => setAgreeing(credit)} data-test-subj={`credits-agree-due-${credit.id}`}>{t('credits.account.agree_due')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    }] : []),
  ]
  const paymentColumns = [
    { field: 'received_on', name: t('credits.columns.date') },
    { field: 'method', name: t('credits.columns.method'), render: (value) => t(`credits.methods.${value}`) },
    { field: 'amount', name: t('credits.columns.amount'), render: (value, payment) => (
      <>{formatEuro(value)}{Number(payment.unallocated) > 0 && !payment.voided_at && <> <EuiBadge color="hollow">{t('credits.account.advance', { amount: formatEuro(payment.unallocated) })}</EuiBadge></>}</>
    ) },
    { field: 'recorded_by_username', name: t('credits.columns.operator') },
    { field: 'fiscal_document', name: t('credits.columns.document'), render: (document, payment) => {
      if (document && !document.voided) {
        return (
          <>
            {documentLabel(t, document)}
            {/* C3: an "other" document that still waits for an administrator */}
            {document.needs_confirmation && !document.confirmed_at && <> <EuiBadge color="warning">{t('credits.fiscal.to_confirm')}</EuiBadge></>}
            {/* C5: the document issued after the payment */}
            {payment.certification_delay_days > 0 && (
              <> <EuiBadge color="hollow" data-test-subj={`credits-account-delay-${payment.id}`}>
                {t('credits.certification.delay', { days: payment.certification_delay_days })}
              </EuiBadge></>
            )}
          </>
        )
      }
      return <EuiBadge color="warning">{t('credits.account.without_document')}</EuiBadge>
    } },
    { field: 'voided_at', name: t('credits.columns.voided'), render: (value, payment) => {
      if (!value) return ''
      // C4: why it was voided, with the corrective document of a fiscal cancellation
      const why = payment.void_kind === 'fiscal_cancellation'
        ? t('credits.void.badge_fiscal', { number: payment.corrective_number, date: payment.corrective_date })
        : payment.void_kind ? t('credits.void.badge_entry') : ''
      return <EuiBadge color="default" title={payment.void_reason || undefined}>{t('credits.voided')}{why ? ` · ${why}` : ''}</EuiBadge>
    } },
    {
      name: t('credits.columns.actions'),
      render: (payment) => (payment.voided_at ? null : (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {Number(payment.unallocated) > 0 && openCredits.length > 0 && can(user, 'payments.write') && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" isLoading={busyId === payment.id} onClick={() => allocate(payment)} data-test-subj={`credits-account-allocate-${payment.id}`}>
                  {t('credits.account.allocate')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {!payment.has_document && can(user, 'fiscal_documents.write') && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" onClick={() => setLinking(payment)} data-test-subj={`credits-account-link-document-${payment.id}`}>
                  {t('credits.account.link_document')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {can(user, 'payments.void') && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" color="danger" onClick={() => setVoiding(payment)} data-test-subj={`credits-account-void-${payment.id}`}>
                  {t('credits.account.void')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      )),
    },
  ]

  const totals = account.totals
  return (
    <div data-test-subj="credits-account">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('credits.campaign')}>
            <EuiSelect
              options={[{ value: '', text: t('credits.all_campaigns') }, ...account.campaigns.map((item) => ({ value: String(item.id), text: item.label }))]}
              value={campaign}
              onChange={(event) => setCampaign(event.target.value)}
              data-test-subj="credits-account-campaign"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem />
        {can(user, 'payments.write') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="money" onClick={() => setPaying(true)} data-test-subj="credits-account-record-payment">{t('credits.record_payment')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
        {openCredits.length > 0 && (
          <EuiFlexItem grow={false}>
            <PaymentReminderAction credits={openCredits.map((credit) => ({ ...credit, customer_id: customer.id }))} user={user} onSent={changed} />
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="m" wrap>
        {[['charged', 'credits-account-charged'], ['paid', 'credits-account-paid'], ['residual', 'credits-account-residual'],
          ['advances', 'credits-account-advances'], ['overdue', 'credits-account-overdue']].map(([key, testSubj]) => (
          <EuiFlexItem key={key} grow={false}>
            <EuiStat title={formatEuro(totals[key])} description={t(`credits.account.totals.${key}`)} titleSize="xs"
              titleColor={key === 'overdue' && Number(totals[key]) > 0 ? 'danger' : 'default'} data-test-subj={testSubj} />
          </EuiFlexItem>
        ))}
      </EuiFlexGroup>
      <EuiText size="xs" color="subdued" data-test-subj="credits-account-vat-note"><p>{t('credits.amounts_vat_included')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiTitle size="xxs"><h4>{t('credits.account.credits')}</h4></EuiTitle>
      <EuiBasicTable
        items={account.credits}
        columns={creditColumns}
        rowProps={(credit) => ({ 'data-test-subj': `credits-account-credit-${credit.id}` })}
        noItemsMessage={t('credits.account.no_credits')}
        data-test-subj="credits-account-credits"
      />
      <EuiSpacer size="m" />
      <EuiTitle size="xxs"><h4>{t('credits.account.payments')}</h4></EuiTitle>
      <EuiBasicTable
        items={account.payments}
        columns={paymentColumns}
        rowProps={(payment) => ({ 'data-test-subj': `credits-account-payment-${payment.id}` })}
        noItemsMessage={t('credits.account.no_payments')}
        data-test-subj="credits-account-payments"
      />
      {!compact && (
        <>
          <EuiSpacer size="m" />
          <TermsForm key={JSON.stringify(account.terms)} customer={customer} terms={account.terms} onSaved={changed} />
        </>
      )}
      {paying && (
        <PaymentFlyout customer={{ ...customer, ...account.customer }} onClose={() => setPaying(false)} onSaved={changed} />
      )}
      {linking && (
        <LinkDocumentFlyout payment={linking} customerLabel={account.customer.customer_number} onClose={() => setLinking(null)} onLinked={changed} />
      )}
      {voiding && (
        <VoidModal
          title={t('credits.account.void_title', { amount: formatEuro(voiding.amount) })}
          description={t('credits.account.void_help')}
          confirmText={t('credits.account.void')}
          minDate={voiding.received_on}
          testSubj="credits-void"
          onConfirm={voidPayment}
          onCancel={() => setVoiding(null)}
        />
      )}
      {agreeing && (
        <ReasonModal
          title={t('credits.account.agree_due_title', { number: agreeing.queue_number })}
          label={t('credits.account.agreement_note')}
          minLength={VOID_REASON_MIN}
          confirmText={t('credits.account.agree_due')}
          withDate
          dateLabel={t('credits.columns.due_date')}
          initialDate={agreeing.due_date || ''}
          testSubj="credits-due"
          onConfirm={agreeDue}
          onCancel={() => setAgreeing(null)}
        />
      )}
    </div>
  )
}
