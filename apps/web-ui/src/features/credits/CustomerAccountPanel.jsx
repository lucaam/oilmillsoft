import { useCallback, useEffect, useState } from 'react'
import { ActionIcon, Box, Button, Group, NativeSelect, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconCash, IconLink, IconX } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDate, formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, DataTable, DateField, DecimalInput, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import PaymentReminderAction from '../notifications/PaymentReminderAction'
import AllocateModal from './AllocateModal'
import LinkCreditDocumentModal from './LinkCreditDocumentModal'
import LinkDocumentFlyout from './LinkDocumentFlyout'
import PaymentFlyout from './PaymentFlyout'
import ReminderHistoryModal from './ReminderHistoryModal'
import { VAT_REGIMES, VOID_REASON_MIN, documentLabel, errorText, loadAccount, useSubmissionKeys } from './creditsApi'
import VoidModal from './VoidModal'

const TOTALS = [['charged', 'credits-account-charged'], ['paid', 'credits-account-paid'], ['residual', 'credits-account-residual'],
  ['advances', 'credits-account-advances'], ['overdue', 'credits-account-overdue']]

// The "Contabilità" tab of the customer edit flyout, and the expanded row of CreditsPage
// (`compact`: no terms form): campaign, totals, credits and payments with their actions (record a
// payment, allocate an advance, link the document issued later, void a payment and agree a due
// date for the ADMINS, the reminder), the payment terms and the VAT regime (an attribute: no VAT
// is computed).
//   customerAccountTab({ user, customer }) -> the tab for can(user, 'credits.read'), else null
export function customerAccountTab({ user, customer } = {}) {
  if (!customer?.id || !can(user, 'credits.read')) return null
  return { id: 'account', labelKey: 'credits.account_tab', 'data-test-subj': 'credits-account-tab' }
}

// The agreed due date of a credit: the new date and the note of the agreement.
function AgreeDueModal({ credit, onConfirm, onClose }) {
  const { t } = useTranslation()
  const [date, setDate] = useState(credit.due_date || '')
  return (
    <ReasonModal
      title={t('credits.account.agree_due_title', { number: credit.queue_number })}
      label={t('credits.account.agreement_note')}
      minLength={VOID_REASON_MIN}
      confirmLabel={t('credits.account.agree_due')}
      danger={false}
      canConfirm={Boolean(date)}
      testSubj="credits-due"
      onConfirm={(reason) => onConfirm({ reason, date })}
      onClose={onClose}
    >
      {({ submitted }) => (
        <DateField label={t('credits.columns.due_date')} value={date} onChange={setDate} required
          error={submitted && !date ? t('credits.account.due_date_required') : undefined} data-test-subj="credits-due-date" />
      )}
    </ReasonModal>
  )
}

function TermsForm({ customer, terms, onSaved }) {
  const { t } = useTranslation()
  const [days, setDays] = useState(terms.payment_terms_days == null ? '' : String(terms.payment_terms_days))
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
      notify.success(t('credits.terms.saved'))
      onSaved?.()
    } catch (err) {
      setError(errorText(err, 'credits.terms.save_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Paper withBorder p="md" data-test-subj="credits-terms">
      <Stack gap="sm">
        <Title order={4} size="h5">{t('credits.terms.title')}</Title>
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
          <DecimalInput label={t('credits.terms.days')} description={t('credits.terms.days_help')} value={days}
            onChange={setDays} data-test-subj="credits-terms-days" />
          <TextInput label={t('credits.terms.agreement')} description={t('credits.no_personal_data')} value={agreement} maxLength={200}
            onChange={(event) => setAgreement(event.currentTarget.value)} data-test-subj="credits-terms-agreement" />
          <NativeSelect label={t('credits.terms.vat_regime')} description={t('credits.terms.vat_regime_help')}
            data={VAT_REGIMES.map((value) => ({ value, label: t(`credits.vat_regimes.${value}`) }))} value={regime}
            onChange={(event) => setRegime(event.currentTarget.value)} data-test-subj="credits-terms-vat-regime" />
        </SimpleGrid>
        <ErrorAlert error={error} data-test-subj="credits-terms-error" />
        <Group>
          <OnlineOnly>
            <Button variant="light" loading={busy} onClick={save} data-test-subj="credits-terms-save">{t('credits.terms.save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Paper>
  )
}

export default function CustomerAccountPanel({ customer, user, onChanged, compact = false }) {
  const { t } = useTranslation()
  const [campaign, setCampaign] = useState('')
  const [account, setAccount] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [paying, setPaying] = useState(false)
  const [linking, setLinking] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [agreeing, setAgreeing] = useState(null)
  const [allocating, setAllocating] = useState(null) // the payment whose advance is allocated
  const [linkingCredit, setLinkingCredit] = useState(null) // the credit a recorded document is linked to
  const [unallocating, setUnallocating] = useState(null) // { payment, allocation }
  const [unlinking, setUnlinking] = useState(null) // { credit, document }
  const [reminders, setReminders] = useState(null) // the credit whose summaries are shown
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
  if (loadError) return <ErrorAlert error={loadError} data-test-subj="credits-account-error" />
  if (!account) return <Stack gap="xs">{[0, 1, 2, 3, 4, 5].map((line) => <Skeleton key={line} height={14} radius="sm" />)}</Stack>

  // { void_kind, reason, corrective_number?, corrective_date? } from VoidModal
  const voidPayment = async (fields) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`/payments/${voiding.id}/void/`, {
        method: 'POST', body: fields, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'credits.account.void_failed'), { cause: err })
    }
    notify.success(t('credits.account.voided'))
    setVoiding(null)
    changed()
  }

  const agreeDue = async ({ reason, date }) => {
    try {
      await submissions.send(`due:${agreeing.id}:${date}:${reason}`, (idempotencyKey) => apiFetch(`/credits/${agreeing.id}/`, {
        method: 'PATCH', body: { due_date: date, agreement_note: reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'credits.account.due_failed')
    }
    notify.success(t('credits.account.due_saved'))
    setAgreeing(null)
    changed()
  }

  // the undo of an allocation: the amount goes back to the payment (DELETE, replayed on a retry)
  const unallocate = async () => {
    const { payment, allocation } = unallocating
    setUnallocating(null)
    try {
      await submissions.send(`unallocate:${allocation.id}`, (idempotencyKey) => apiFetch(`/payments/${payment.id}/allocations/${allocation.id}/`, {
        method: 'DELETE', idempotencyKey,
      }))
      notify.success(t('credits.account.unallocated'))
      changed()
    } catch (err) {
      notify.error(errorText(err, 'credits.account.unallocate_failed'))
    }
  }

  // a partita unlinked from a document: the document stays, the partita is no longer certified by it
  const unlink = async () => {
    const { document } = unlinking
    setUnlinking(null)
    try {
      await submissions.send(`unlink:${document.link_id}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${document.id}/credits/${document.link_id}/`, {
        method: 'DELETE', idempotencyKey,
      }))
      notify.success(t('credits.account.unlinked'))
      changed()
    } catch (err) {
      notify.error(errorText(err, 'credits.account.unlink_failed'))
    }
  }

  const canUnlink = can(user, 'fiscal_documents.write')
  const canUnallocate = can(user, 'payments.write')
  const allocationLabel = (allocation) => (allocation.queue_number != null
    ? t('credits.account.allocation_row', { number: allocation.queue_number, amount: formatEuro(allocation.amount) })
    : t('credits.account.allocation_bulk_sale', { amount: formatEuro(allocation.amount) }))

  const openCredits = account.credits.filter((credit) => credit.status === 'open' && Number(credit.residual) > 0)
  const creditColumns = [
    { field: 'queue_number', name: t('credits.columns.partita'), render: (number, credit) => `${number} · ${credit.campaign.label}` },
    { field: 'created_at', name: t('credits.columns.date'), render: (value) => formatDate(value) },
    { field: 'amount_due', name: t('credits.columns.amount_due'), align: 'right', render: (value, credit) => (
      <Group gap={4} justify="flex-end" wrap="nowrap">{formatEuro(value)}{credit.is_provisional && <StatusBadge tone="neutral">{t('credits.provisional')}</StatusBadge>}</Group>
    ) },
    { field: 'residual', name: t('credits.columns.residual'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'due_date', name: t('credits.columns.due_date'), render: (value, credit) => (
      <Group gap={4} wrap="nowrap">{formatDate(value)}{credit.overdue_days > 0 && <StatusBadge tone="danger">{t('credits.badge.overdue', { count: credit.overdue_days })}</StatusBadge>}</Group>
    ) },
    { field: 'documents', name: t('credits.columns.documents'), render: (documents, credit) => (
      <Stack gap={2} align="flex-start">
        {documents.length === 0 && '—'}
        {documents.map((document) => (
          <Group key={document.link_id} gap={4} wrap="nowrap">
            <span>{documentLabel(t, document)}{document.voided ? ` (${t('credits.voided')})` : ''}</span>
            {canUnlink && !document.voided && (
              <OnlineOnly showReason={false}>
                <ActionIcon variant="subtle" color="gray" aria-label={t('credits.account.unlink')} title={t('credits.account.unlink')}
                  onClick={() => setUnlinking({ credit, document })} data-test-subj={`credits-account-unlink-${document.link_id}`}>
                  <IconX size={14} />
                </ActionIcon>
              </OnlineOnly>
            )}
          </Group>
        ))}
        {canUnlink && credit.status !== 'cancelled' && (
          <OnlineOnly showReason={false}>
            <Button variant="subtle" leftSection={<IconLink size={14} />} onClick={() => setLinkingCredit(credit)}
              data-test-subj={`credits-account-link-existing-${credit.id}`}>
              {t('credits.link_existing.open')}
            </Button>
          </OnlineOnly>
        )}
      </Stack>
    ) },
    // the amount to certify is the delivery's total (cash and the molenda's value)
    { field: 'certification', name: t('credits.certification.title'), render: (certification, credit) => (certification ? (
      <span data-test-subj={`credits-account-certification-${credit.id}`}>
        {t('credits.certification.summary', {
          total: formatEuro(certification.amount_to_certify), oil: formatEuro(certification.oil_value), certified: formatEuro(certification.certified),
        })}
        {Number(certification.missing) > 0 && <> <StatusBadge tone="warning">{t('credits.certification.missing', { amount: formatEuro(certification.missing) })}</StatusBadge></>}
      </span>
    ) : '—') },
    { field: 'status', name: t('credits.columns.status'), render: (value) => t(`credits.statuses.${value}`) },
    {
      name: t('credits.reminders.open'),
      render: (credit) => (
        <Button variant="subtle" onClick={() => setReminders(credit)} data-test-subj={`credits-account-reminders-${credit.id}`}>{t('credits.reminders.open')}</Button>
      ),
    },
    ...(can(user, 'credits.agree_due') ? [{
      name: t('credits.columns.actions'),
      render: (credit) => (credit.status === 'open' ? (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" onClick={() => setAgreeing(credit)} data-test-subj={`credits-agree-due-${credit.id}`}>{t('credits.account.agree_due')}</Button>
        </OnlineOnly>
      ) : null),
    }] : []),
  ]
  const paymentColumns = [
    { field: 'received_on', name: t('credits.columns.date'), render: (day) => formatDate(day) },
    { field: 'method', name: t('credits.columns.method'), render: (value) => t(`credits.methods.${value}`) },
    { field: 'amount', name: t('credits.columns.amount'), align: 'right', render: (value, payment) => (
      <Group gap={4} justify="flex-end" wrap="nowrap">
        {formatEuro(value)}
        {Number(payment.unallocated) > 0 && !payment.voided_at && <StatusBadge tone="neutral">{t('credits.account.advance', { amount: formatEuro(payment.unallocated) })}</StatusBadge>}
      </Group>
    ) },
    { field: 'allocations', name: t('credits.columns.allocations'), render: (allocations, payment) => (allocations?.length
      ? allocations.map((allocation) => (
        <Group key={allocation.id} gap={4} wrap="nowrap">
          <span>{allocationLabel(allocation)}</span>
          {canUnallocate && !payment.voided_at && (
            <OnlineOnly showReason={false}>
              <ActionIcon variant="subtle" color="gray" aria-label={t('credits.account.unallocate')} title={t('credits.account.unallocate')}
                onClick={() => setUnallocating({ payment, allocation })} data-test-subj={`credits-account-unallocate-${allocation.id}`}>
                <IconX size={14} />
              </ActionIcon>
            </OnlineOnly>
          )}
        </Group>
      ))
      : '—') },
    { field: 'recorded_by_username', name: t('credits.columns.operator') },
    { field: 'fiscal_document', name: t('credits.columns.document'), render: (document, payment) => {
      if (document && !document.voided) {
        return (
          <Group gap={4} wrap="wrap">
            {documentLabel(t, document)}
            {/* an "other" document that still waits for an administrator */}
            {document.needs_confirmation && !document.confirmed_at && <StatusBadge tone="warning">{t('credits.fiscal.to_confirm')}</StatusBadge>}
            {/* the document issued after the payment */}
            {payment.certification_delay_days > 0 && (
              <StatusBadge tone="neutral" data-test-subj={`credits-account-delay-${payment.id}`}>
                {t('credits.certification.delay', { count: payment.certification_delay_days })}
              </StatusBadge>
            )}
          </Group>
        )
      }
      return <StatusBadge tone="warning">{t('credits.account.without_document')}</StatusBadge>
    } },
    { field: 'voided_at', name: t('credits.columns.voided'), render: (value, payment) => {
      if (!value) return ''
      // why it was voided, with the corrective document of a fiscal cancellation
      const why = payment.void_kind === 'fiscal_cancellation'
        ? t('credits.void.badge_fiscal', { number: payment.corrective_number, date: formatDate(payment.corrective_date) })
        : payment.void_kind ? t('credits.void.badge_entry') : ''
      return <StatusBadge tone="neutral" title={payment.void_reason || undefined}>{t('credits.voided')}{why ? ` · ${why}` : ''}</StatusBadge>
    } },
    {
      name: t('credits.columns.actions'),
      render: (payment) => (payment.voided_at ? null : (
        <Group gap={4} wrap="wrap">
          {Number(payment.unallocated) > 0 && can(user, 'payments.write') && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" onClick={() => setAllocating(payment)} data-test-subj={`credits-account-allocate-${payment.id}`}>
                {t('credits.account.allocate')}
              </Button>
            </OnlineOnly>
          )}
          {!payment.has_document && can(user, 'fiscal_documents.write') && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" onClick={() => setLinking(payment)} data-test-subj={`credits-account-link-document-${payment.id}`}>
                {t('credits.account.link_document')}
              </Button>
            </OnlineOnly>
          )}
          {can(user, 'payments.void') && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" color="red" onClick={() => setVoiding(payment)} data-test-subj={`credits-account-void-${payment.id}`}>
                {t('credits.account.void')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
      )),
    },
  ]

  const totals = account.totals
  return (
    <Stack gap="md" data-test-subj="credits-account">
      <Group align="flex-end" gap="md" wrap="wrap">
        <NativeSelect
          label={t('credits.campaign')}
          data={[{ value: '', label: t('credits.all_campaigns') }, ...account.campaigns.map((item) => ({ value: String(item.id), label: item.label }))]}
          value={campaign}
          onChange={(event) => setCampaign(event.currentTarget.value)}
          data-test-subj="credits-account-campaign"
        />
        <Box flex={1} />
        {can(user, 'payments.write') && (
          <OnlineOnly>
            <Button variant={compact ? 'light' : 'filled'} leftSection={<IconCash size={16} />} onClick={() => setPaying(true)} data-test-subj="credits-account-record-payment">{t('credits.record_payment')}</Button>
          </OnlineOnly>
        )}
        {openCredits.length > 0 && (
          <PaymentReminderAction credits={openCredits.map((credit) => ({ ...credit, customer_id: customer.id }))} user={user} onSent={changed} />
        )}
      </Group>
      <Stack gap={4}>
        <SimpleGrid component="dl" cols={{ base: 2, sm: 5 }} spacing="sm" m={0}>
          {TOTALS.map(([key, testSubj]) => (
            <div key={key} data-test-subj={testSubj}>
              <Text component="dt" size="xs" c="dimmed">{t(`credits.account.totals.${key}`)}</Text>
              <Text component="dd" fw={600} m={0} c={key === 'overdue' && Number(totals[key]) > 0 ? 'red' : undefined}>{formatEuro(totals[key])}</Text>
            </div>
          ))}
        </SimpleGrid>
        <Text size="xs" c="dimmed" data-test-subj="credits-account-vat-note">{t('credits.amounts_vat_included')}</Text>
      </Stack>
      <Stack gap="xs">
        <Title order={4} size="h5">{t('credits.account.credits')}</Title>
        <Box data-test-subj="credits-account-credits">
          <DataTable
            items={account.credits}
            columns={creditColumns}
            searchable={false}
            caption={t('credits.account.credits')}
            rowProps={(credit) => ({ 'data-test-subj': `credits-account-credit-${credit.id}` })}
            noItemsMessage={t('credits.account.no_credits')}
          />
        </Box>
      </Stack>
      <Stack gap="xs">
        <Title order={4} size="h5">{t('credits.account.payments')}</Title>
        <Box data-test-subj="credits-account-payments">
          <DataTable
            items={account.payments}
            columns={paymentColumns}
            searchable={false}
            caption={t('credits.account.payments')}
            rowProps={(payment) => ({ 'data-test-subj': `credits-account-payment-${payment.id}` })}
            noItemsMessage={t('credits.account.no_payments')}
          />
        </Box>
      </Stack>
      {!compact && <TermsForm key={JSON.stringify(account.terms)} customer={customer} terms={account.terms} onSaved={changed} />}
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
      {allocating && (
        <AllocateModal
          payment={allocating}
          credits={openCredits}
          submissions={submissions}
          onClose={() => setAllocating(null)}
          onAllocated={() => {
            setAllocating(null)
            notify.success(t('credits.account.allocated'))
            changed()
          }}
        />
      )}
      {linkingCredit && (
        <LinkCreditDocumentModal
          credit={linkingCredit}
          customerId={customer.id}
          submissions={submissions}
          onClose={() => setLinkingCredit(null)}
          onLinked={() => {
            setLinkingCredit(null)
            notify.success(t('credits.link_existing.saved'))
            changed()
          }}
        />
      )}
      {unallocating && (
        <ConfirmModal
          title={unallocating.allocation.bulk_sale_id
            ? t('credits.account.unallocate_sale_title', { amount: formatEuro(unallocating.allocation.amount), id: unallocating.allocation.bulk_sale_id })
            : t('credits.account.unallocate_title', { amount: formatEuro(unallocating.allocation.amount), number: unallocating.allocation.queue_number ?? '—' })}
          confirmLabel={t('credits.account.unallocate')}
          onlineOnly
          onConfirm={unallocate}
          onClose={() => setUnallocating(null)}
          data-test-subj="credits-unallocate-modal"
        >
          {t('credits.account.unallocate_text')}
        </ConfirmModal>
      )}
      {unlinking && (
        <ConfirmModal
          title={t('credits.account.unlink_title', { document: documentLabel(t, unlinking.document), number: unlinking.credit.queue_number })}
          confirmLabel={t('credits.account.unlink')}
          onlineOnly
          onConfirm={unlink}
          onClose={() => setUnlinking(null)}
          data-test-subj="credits-unlink-modal"
        >
          {t('credits.account.unlink_text')}
        </ConfirmModal>
      )}
      {reminders && <ReminderHistoryModal credit={reminders} onClose={() => setReminders(null)} />}
      {agreeing && (
        <AgreeDueModal credit={agreeing} onConfirm={agreeDue} onClose={() => setAgreeing(null)} />
      )}
    </Stack>
  )
}
