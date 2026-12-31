import { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Button, Checkbox, Group, NativeSelect, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconExternalLink, IconPlus } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { can } from '../../capabilities'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import OtherDocumentFields, { otherDocumentError } from './OtherDocumentFields'
import VoidModal from './VoidModal'
import { DOCUMENT_KINDS, errorText, loadAccount, newIdempotencyKey, parseAmount, useSubmissionKeys } from './creditsApi'

// The fiscal documents of the credits page (`fiscal-row-<id>`): a new document (kind, number, RT
// serial, date, amount, customer and its links to the customer's credits), the void (ADMINS, with
// its kind and reason) and the confirmation of an "other" document of subtype "other" by an
// administrator. Documents never change: a mistake is voided and issued again. An e-invoice of the
// SdI is never voided here: its row leads to the e-invoices, where its credit note is issued. A
// credit note, a self-invoice, an RT void or return certify nothing (`linkable` false).
// The list is the newest documents, a block at a time; the search and the filters go to the server.
const BLOCK = 200
const SPLIT_FIELDS = Object.freeze([['amount_cash', 'cash'], ['amount_electronic', 'electronic'], ['amount_not_collected', 'not_collected']])

function NewDocumentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState('invoice')
  const [number, setNumber] = useState('')
  const [rtSerial, setRtSerial] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [amount, setAmount] = useState('')
  const [otherKind, setOtherKind] = useState('')
  const [notes, setNotes] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [credits, setCredits] = useState([])
  const [creditsError, setCreditsError] = useState(null)
  const [creditsRead, setCreditsRead] = useState(0)
  const [links, setLinks] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  const chooseCustomer = (id) => {
    setCustomerId(id)
    setLinks({})
    setCredits([])
    setCreditsError(null)
  }
  const retryCredits = () => {
    setCreditsError(null)
    setCreditsRead((count) => count + 1)
  }

  useEffect(() => {
    if (!customerId) return undefined
    let cancelled = false
    // without the customer's credits the document is still recorded, only unlinked: the failure says so
    loadAccount(customerId)
      .then((account) => !cancelled && setCredits(account.credits.filter((credit) => credit.status !== 'cancelled')))
      .catch((err) => !cancelled && setCreditsError(err))
    return () => { cancelled = true }
  }, [customerId, creditsRead])

  const save = async () => {
    if (busy) return
    const value = parseAmount(amount)
    if (!number.trim() || !value) {
      setError(t('credits.fiscal.incomplete'))
      return
    }
    const otherError = kind === 'other' ? otherDocumentError(t, otherKind, notes) : ''
    if (otherError) {
      setError(otherError)
      return
    }
    const linkBody = Object.entries(links).filter(([, share]) => String(share).trim())
      .map(([creditId, share]) => ({ credit_id: Number(creditId), amount: parseAmount(share) }))
    if (linkBody.some((link) => !link.amount)) {
      setError(t('credits.payment.invalid_allocation'))
      return
    }
    setBusy(true)
    setError('')
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    try {
      await apiFetch('/fiscal-documents/', {
        method: 'POST',
        idempotencyKey: keyRef.current,
        body: {
          kind, number: number.trim(), issued_on: issuedOn, amount: value,
          ...(rtSerial.trim() ? { rt_serial: rtSerial.trim() } : {}),
          ...(kind === 'other' ? { other_kind: otherKind, notes: notes.trim() } : {}),
          ...(customerId ? { customer_id: Number(customerId) } : {}),
          credits: linkBody,
        },
      })
      keyRef.current = null
      notify.success(t('credits.fiscal.saved'))
      onSaved?.()
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'credits.fiscal.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      title={t('credits.fiscal.new_title')}
      onClose={onClose}
      busy={busy}
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} data-test-subj="fiscal-cancel">{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} onClick={save} data-test-subj="fiscal-save">{t('credits.fiscal.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
      data-test-subj="fiscal-new"
    >
      <Group grow align="flex-start">
        <NativeSelect label={t('credits.fiscal.kind')} data={DOCUMENT_KINDS.map((value) => ({ value, label: t(`credits.document_kinds.${value}`) }))}
          value={kind} onChange={(event) => setKind(event.currentTarget.value)} data-test-subj="fiscal-kind" />
        <TextInput label={t('credits.payment.document_number')} value={number} maxLength={40}
          onChange={(event) => setNumber(event.currentTarget.value)} data-test-subj="fiscal-number" />
        <TextInput label={t('credits.payment.document_rt')} value={rtSerial} maxLength={20}
          onChange={(event) => setRtSerial(event.currentTarget.value)} data-test-subj="fiscal-rt" />
      </Group>
      {kind === 'other' && (
        <OtherDocumentFields otherKind={otherKind} notes={notes} testSubj="fiscal"
          onChange={(change) => { if ('otherKind' in change) setOtherKind(change.otherKind); if ('notes' in change) setNotes(change.notes) }} />
      )}
      <Group grow align="flex-start">
        <DateField label={t('credits.payment.document_date')} value={issuedOn} max={millToday()} onChange={setIssuedOn} data-test-subj="fiscal-date" />
        <DecimalInput label={t('credits.payment.document_amount')} value={amount} unit="€" onChange={setAmount} data-test-subj="fiscal-amount" />
      </Group>
      <CustomerPicker label={t('credits.fiscal.customer')} value={customerId} onChange={chooseCustomer} data-test-subj="fiscal-customer" />
      <ErrorAlert error={creditsError} title={t('credits.payment.load_failed')} onRetry={retryCredits} data-test-subj="fiscal-link-credit-error" />
      {credits.length > 0 && (
        <Stack gap="xs" data-test-subj="fiscal-link-credit">
          <Title order={3} size="h5">{t('credits.fiscal.links')}</Title>
          {credits.map((credit) => (
            <DecimalInput
              key={credit.id}
              label={t('credits.fiscal.link_row', { number: credit.queue_number, amount: formatEuro(credit.amount_due) })}
              value={links[credit.id] ?? ''}
              unit="€"
              onChange={(share) => setLinks((previous) => ({ ...previous, [credit.id]: share }))}
              data-test-subj={`fiscal-link-credit-${credit.id}`}
            />
          ))}
        </Stack>
      )}
      <ErrorAlert error={error} data-test-subj="fiscal-error" />
    </FormDrawer>
  )
}

export default function FiscalDocumentsTab({ user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [blocks, setBlocks] = useState(1)
  const [kind, setKind] = useState('')
  const [unlinked, setUnlinked] = useState(false)
  const [toConfirm, setToConfirm] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [confirming, setConfirming] = useState(null)
  const submissions = useSubmissionKeys()

  const load = useCallback(async () => {
    setLoading(true)
    const query = new URLSearchParams({ page_size: String(BLOCK) })
    if (kind) query.set('kind', kind)
    if (unlinked) query.set('unlinked', '1')
    if (toConfirm) query.set('to_confirm', '1')
    if (search.trim()) query.set('q', search.trim())
    try {
      const loaded = []
      let total = 0
      for (let page = 1; page <= blocks; page += 1) {
        query.set('page', String(page))
        const data = await apiFetch(`/fiscal-documents/?${query}`)
        loaded.push(...(data.results ?? []))
        total = data.count ?? loaded.length
        if (loaded.length >= total || !(data.results ?? []).length) break
      }
      setRows(loaded)
      setCount(total)
      setError('')
    } catch (err) {
      setError(errorText(err, 'credits.fiscal.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [blocks, kind, unlinked, toConfirm, search])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['payment.', 'credit.', 'reconciliation.'], () => load()), [load])

  const filter = (setter) => (value) => {
    setter(value)
    setBlocks(1)
  }

  const voidDocument = async (fields) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${voiding.id}/void/`, {
        method: 'POST', body: fields, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'credits.fiscal.void_failed'), { cause: err })
    }
    notify.success(t('credits.fiscal.voided'))
    setVoiding(null)
    load()
  }

  // an "other" document of subtype "other" certifies only once an administrator confirms it
  const confirmDocument = async () => {
    const row = confirming
    setConfirming(null)
    try {
      await submissions.send(`confirm:${row.id}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${row.id}/confirm/`, {
        method: 'POST', idempotencyKey,
      }))
      notify.success(t('credits.fiscal.confirmed_toast'))
      load()
    } catch (err) {
      notify.error(errorText(err, 'credits.fiscal.confirm_failed'))
    }
  }

  const columns = [
    { field: 'kind', name: t('credits.fiscal.kind'), render: (value, row) => (
      <Stack gap={2} align="flex-start">
        <Group gap={4} wrap="wrap">
          <span>{t(`credits.document_kinds.${value}`)}{row.other_kind ? ` · ${t(`credits.other_kinds.${row.other_kind}`)}` : ''}</span>
          {row.source === 'sdi' && <StatusBadge tone="info" data-test-subj="fiscal-badge-sdi">{t('credits.fiscal.sdi_badge')}</StatusBadge>}
          {['void', 'return'].includes(row.rt_document_kind) && (
            <StatusBadge tone="neutral" data-test-subj={`fiscal-badge-rt-${row.rt_document_kind}`}>{t(`einvoicing.rt.kinds.${row.rt_document_kind}`)}</StatusBadge>
          )}
          {row.linkable === false && (
            <StatusBadge tone="neutral" title={t('credits.errors.document_not_linkable')} data-test-subj="fiscal-badge-not-linkable">{t('credits.fiscal.not_linkable')}</StatusBadge>
          )}
        </Group>
        {row.einvoice_id && (
          <Text size="xs">
            <EInvoiceLink id={row.einvoice_id} data-test-subj="fiscal-einvoice-open">{t('credits.fiscal.open_einvoice')}</EInvoiceLink>
          </Text>
        )}
      </Stack>
    ) },
    { field: 'number', name: t('credits.payment.document_number'), render: (value, row) => `${value}${row.rt_serial ? ` (${row.rt_serial})` : ''}` },
    { field: 'issued_on', name: t('credits.payment.document_date'), render: (day) => formatDate(day) },
    { field: 'amount', name: t('credits.columns.amount'), align: 'right', render: (value, row) => {
      // the cash register's split by payment (decimal strings, or null when not recorded)
      const split = SPLIT_FIELDS.filter(([field]) => row[field] !== null && row[field] !== undefined)
      return (
        <>
          {formatEuro(value)}
          {split.length > 0 && (
            <Text size="xs" c="dimmed" data-test-subj="fiscal-amount-split">
              {split.map(([field, key]) => t(`credits.fiscal.split.${key}`, { amount: formatEuro(row[field]) })).join(' · ')}
            </Text>
          )}
        </>
      )
    } },
    { field: 'customer', name: t('credits.columns.customer'), render: (value) => (value ? `${value.customer_number} · ${value.full_name}` : '—') },
    { field: 'paid_amount', name: t('credits.fiscal.paid'), align: 'right', defaultHidden: true, render: (value) => formatEuro(value) },
    { field: 'linked_amount', name: t('credits.fiscal.linked'), align: 'right', defaultHidden: true, render: (value) => formatEuro(value) },
    { field: 'voided', name: t('credits.columns.status'), render: (voided, row) => {
      if (voided) {
        // why it was voided, with the corrective document of a fiscal cancellation
        const why = row.void_kind === 'fiscal_cancellation'
          ? t('credits.void.badge_fiscal', { number: row.corrective_number, date: formatDate(row.corrective_date) })
          : row.void_kind ? t('credits.void.badge_entry') : ''
        return (
          <StatusBadge tone="neutral" title={[why, row.void_reason].filter(Boolean).join(' · ')} data-test-subj="fiscal-badge-voided">
            {t('credits.voided')}{why ? ` · ${why}` : ''}
          </StatusBadge>
        )
      }
      if (row.needs_confirmation && !row.confirmed_at) {
        return <StatusBadge tone="warning" data-test-subj="fiscal-badge-to-confirm">{t('credits.fiscal.to_confirm')}</StatusBadge>
      }
      return <StatusBadge tone="success">{row.needs_confirmation ? t('credits.fiscal.confirmed') : t('credits.fiscal.active')}</StatusBadge>
    } },
  ]

  const actions = [
    ...(can(user, 'fiscal_documents.confirm') ? [{
      name: t('credits.fiscal.confirm'),
      available: (row) => !row.voided && row.needs_confirmation && !row.confirmed_at,
      render: (row) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" onClick={() => setConfirming(row)} data-test-subj="fiscal-confirm">{t('credits.fiscal.confirm')}</Button>
        </OnlineOnly>
      ),
    }] : []),
    ...(can(user, 'fiscal_documents.void') ? [{
      name: t('credits.fiscal.void'),
      available: (row) => !row.voided,
      render: (row) => {
        // a counter sale's document, of any state of the sale: its fiscal cancellation is the
        // counter's (409 use_source_action); here only the void of a document recorded wrong
        if (row.retail_sale_id != null) {
          return (
            <Group gap={4} wrap="wrap">
              <OnlineOnly showReason={false}>
                <Button variant="subtle" color="red" onClick={() => setVoiding({ ...row, counter: true })} data-test-subj="fiscal-void">{t('credits.fiscal.void')}</Button>
              </OnlineOnly>
              <Button variant="subtle" leftSection={<IconExternalLink size={16} />} title={t('credits.fiscal.counter_void_help')}
                onClick={() => navigate(`/retail?tab=sales&date=${row.sold_on ?? row.issued_on}`)} data-test-subj="fiscal-counter-void">
                {t('credits.fiscal.counter_void')}
              </Button>
            </Group>
          )
        }
        // an e-invoice is voided by its credit note (TD04), issued from the e-invoices
        if (row.source === 'sdi') {
          return (
            <Button variant="subtle" leftSection={<IconExternalLink size={16} />} title={t('credits.fiscal.sdi_void_help')}
              onClick={() => navigate(row.einvoice_id ? `/einvoices?tab=issued&einvoice=${row.einvoice_id}` : '/einvoices?tab=issued')}
              data-test-subj="fiscal-einvoice-credit-note">
              {t('credits.fiscal.sdi_credit_note')}
            </Button>
          )
        }
        return (
          <OnlineOnly showReason={false}>
            <Button variant="subtle" color="red" onClick={() => setVoiding(row)} data-test-subj="fiscal-void">{t('credits.fiscal.void')}</Button>
          </OnlineOnly>
        )
      },
    }] : []),
  ]

  return (
    <Stack gap="md" data-test-subj="fiscal-documents">
      <Box data-test-subj="fiscal-table">
        <DataTable
          tableId="fiscal-documents"
          items={rows}
          columns={columns}
          actions={actions}
          searchMode="server"
          searchProps={{ placeholder: t('credits.fiscal.search'), 'aria-label': t('credits.fiscal.search'), 'data-test-subj': 'fiscal-filter-search' }}
          onQueryChange={({ text }) => filter(setSearch)(text)}
          toolbar={(
            <Group gap="md" align="flex-end" wrap="wrap">
              <NativeSelect
                aria-label={t('credits.fiscal.kind')}
                data={[{ value: '', label: t('credits.fiscal.all_kinds') }, ...DOCUMENT_KINDS.map((value) => ({ value, label: t(`credits.document_kinds.${value}`) }))]}
                value={kind}
                onChange={(event) => filter(setKind)(event.currentTarget.value)}
                data-test-subj="fiscal-filter-kind"
              />
              <Checkbox label={t('credits.fiscal.unlinked')} checked={unlinked} onChange={(event) => filter(setUnlinked)(event.currentTarget.checked)}
                data-test-subj="fiscal-filter-unlinked" />
              <Checkbox label={t('credits.fiscal.filter_to_confirm')} checked={toConfirm} onChange={(event) => filter(setToConfirm)(event.currentTarget.checked)}
                data-test-subj="fiscal-filter-to-confirm" />
              <Box flex={1} />
              {can(user, 'fiscal_documents.write') && (
                <OnlineOnly>
                  <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="fiscal-new-open">{t('credits.fiscal.new')}</Button>
                </OnlineOnly>
              )}
            </Group>
          )}
          loading={loading}
          error={error ? <span data-test-subj="fiscal-load-error">{error}</span> : null}
          onRetry={load}
          rowProps={(row) => ({ 'data-test-subj': `fiscal-row-${row.id}` })}
          noItemsMessage={t('credits.fiscal.empty')}
          caption={t('credits.page.tab_documents')}
        />
      </Box>
      {rows.length < count && (
        <Group justify="center">
          <Button variant="default" loading={loading} onClick={() => setBlocks((previous) => previous + 1)} data-test-subj="fiscal-load-more">
            {t('credits.fiscal.load_more', { shown: rows.length, total: count })}
          </Button>
        </Group>
      )}
      {creating && <NewDocumentFlyout onClose={() => setCreating(false)} onSaved={load} />}
      {voiding && (
        <VoidModal
          title={t('credits.fiscal.void_title', { number: voiding.number })}
          description={t(voiding.counter ? 'credits.fiscal.void_counter_help' : 'credits.fiscal.void_help')}
          confirmText={t('credits.fiscal.void')}
          minDate={voiding.issued_on}
          kinds={voiding.counter ? ['entry_error'] : undefined}
          testSubj="fiscal-void"
          onConfirm={voidDocument}
          onCancel={() => setVoiding(null)}
        />
      )}
      {confirming && (
        <ConfirmModal
          title={t('credits.fiscal.confirm_title', { number: confirming.number })}
          confirmLabel={t('credits.fiscal.confirm')}
          onConfirm={confirmDocument}
          onClose={() => setConfirming(null)}
        >
          {t('credits.fiscal.confirm_text')}
        </ConfirmModal>
      )}
    </Stack>
  )
}
