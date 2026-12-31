import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Box, Button, Group, List, Modal, NativeSelect, Skeleton, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconCircleCheck, IconFileExport, IconLock, IconRefresh, IconSearch } from '@tabler/icons-react'
import { can } from '../capabilities'
import SaleDocumentFlyout from '../features/byproducts/SaleDocumentFlyout'
import { SianReconCell, SIAN_RECON_ACTIONS, useSianReconActions } from '../features/sian/reconciliationSian'
import LinkDocumentFlyout from '../features/credits/LinkDocumentFlyout'
import PartitaDocumentFlyout from '../features/credits/PartitaDocumentFlyout'
import VoidModal from '../features/credits/VoidModal'
import EInvoiceLink from '../features/einvoicing/EInvoiceLink'
import { REASON_MIN, RECON_CODES, documentLabel, downloadCsv, errorText, loadAccount, parseAmount, useSubmissionKeys } from '../features/credits/creditsApi'
import { apiFetch, fetchAll, fetchPage, onDataChanged } from '../lib/api'
import { formatDate, formatEuro, formatKg, formatNumber } from '../lib/format'
import OnlineOnly from '../offline/OnlineOnly'
import { ConfirmModal, DataTable, DecimalInput, EmptyState, ErrorAlert, FormDrawer, Page, ReasonModal, StatusBadge, notify, useTabParam } from '../ui'

// The reconciliation, route /reconciliation for the STAFF. "Per partita": olives and oil measured
// (corrected or not), the SIAN, due, paid and certified (every amount gross), the amount to
// certify, the molenda's value, the certification delay and the open items of each partita.
// "Punti aperti": the items with the actions allowed to the user; "Chiudi" with a reason only for
// can(user, 'reconciliation.close'). No rule here ties the SIAN to the fiscal documents: every
// difference is shown to be fixed by hand, or closed with a reason.
const SEVERITY_TONES = { block: 'danger', high: 'danger', warning: 'warning' }
const severityTone = (severity) => SEVERITY_TONES[severity] || 'warning'
const TABS = ['partite', 'items']
const PAGE_SIZE = 25
const STATUSES = ['open', 'resolved', 'closed', 'all']
const EVENTS = ['payment.', 'credit.', 'reconciliation.', 'queue.']

function PartiteTab({ user }) {
  const { t } = useTranslation()
  const [filters, setFilters] = useState({ campaign: '', with_items: false, code: '', q: '' })
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const params = useCallback(() => {
    const query = new URLSearchParams()
    if (filters.campaign) query.set('campaign', filters.campaign)
    if (filters.with_items) query.set('with_items', '1')
    if (filters.code) query.set('code', filters.code)
    if (filters.q.trim()) query.set('q', filters.q.trim())
    return query
  }, [filters])

  const load = useCallback(async () => {
    setLoading(true)
    const query = params().toString()
    try {
      const answer = await fetchPage(`/reconciliation/partite/${query ? `?${query}` : ''}`, { page: page + 1, pageSize })
      setData(answer)
      // the list shrank under the page shown: its first page came instead
      if (answer.page !== page + 1) setPage(answer.page - 1)
      setError('')
    } catch (err) {
      setError(errorText(err, 'reconciliation.load_failed', 'reconciliation'))
    } finally {
      setLoading(false)
    }
  }, [params, page, pageSize])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(EVENTS, () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
  }
  const exportCsv = async () => {
    try {
      await downloadCsv(`/reconciliation/partite/export.csv?${params()}`, 'riconciliazione.csv')
    } catch (err) {
      notify.error(errorText(err, 'reconciliation.export_failed', 'reconciliation'))
    }
  }

  const sianAvailable = data?.sian_available === true
  const columns = [
    { field: 'queue_number', name: t('reconciliation.columns.partita'), render: (number, row) => `${number} · ${row.campaign.label}` },
    { field: 'customer', name: t('reconciliation.columns.customer'), render: (customer) => `${customer.customer_number} · ${customer.full_name}` },
    { field: 'milling_date', name: t('reconciliation.columns.milling_date'), defaultHidden: true, render: (day) => formatDate(day) },
    { field: 'olives_kg', name: t('reconciliation.columns.olives'), defaultHidden: true, render: (value) => formatKg(value) },
    { field: 'oil_kg', name: t('reconciliation.columns.oil'), render: (value, row) => (
      <>{value ? formatKg(value) : '—'}{row.oil_corrected && <> <StatusBadge tone="neutral" data-test-subj="recon-badge-corrected">{t('reconciliation.corrected')}</StatusBadge></>}</>
    ) },
    { field: 'sian', name: t('reconciliation.columns.sian'), render: (sian, row) => (
      <SianReconCell sian={sian} available={sianAvailable} ticketId={row.ticket_id} user={user} />
    ) },
    { field: 'amount_due', name: t('reconciliation.columns.due'), render: (value, row) => (
      <span data-test-subj="recon-cell-due">{formatEuro(value)}{row.amount_estimated && <> <StatusBadge variant="outline">{t('reconciliation.estimate')}</StatusBadge></>}</span>
    ) },
    { field: 'paid', name: t('reconciliation.columns.paid'), render: (value) => <span data-test-subj="recon-cell-paid">{formatEuro(value)}</span> },
    { field: 'amount_to_certify', name: t('reconciliation.columns.to_certify'), defaultHidden: true, render: (value, row) => (
      <span data-test-subj="recon-cell-to-certify">
        {value == null ? '—' : formatEuro(value)}
        {Number(row.oil_value) > 0 && (
          <Text size="xs" c="dimmed" data-test-subj="recon-cell-oil-value">{t('reconciliation.columns.oil_value')} {formatEuro(row.oil_value)}</Text>
        )}
      </span>
    ) },
    { field: 'certified', name: t('reconciliation.columns.certified'), render: (value, row) => (
      <span data-test-subj="recon-cell-certified">
        {formatEuro(value)}
        {Number(row.certification_missing) > 0 && <> <StatusBadge tone="warning">{t('reconciliation.missing', { amount: formatEuro(row.certification_missing) })}</StatusBadge></>}
      </span>
    ) },
    { field: 'certification_delay_days', name: t('reconciliation.columns.delay'), defaultHidden: true, render: (days) => (
      <span data-test-subj="recon-cell-delay">{days > 0 ? t('reconciliation.delay_days', { days }) : '—'}</span>
    ) },
    { field: 'items', name: t('reconciliation.columns.items'), render: (items) => (
      <Group gap={4} wrap="wrap">
        {items.map((item) => (
          <StatusBadge key={item.id} tone={severityTone(item.severity)} data-test-subj={`recon-item-badge-${item.code}`}>
            {t(`reconciliation.codes.${item.code}`)}
          </StatusBadge>
        ))}
      </Group>
    ) },
  ]

  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap" align="center">
        <NativeSelect aria-label={t('reconciliation.current_campaign')}
          data={[{ value: '', label: t('reconciliation.current_campaign') }, ...(data?.campaigns || []).map((item) => ({ value: String(item.id), label: item.label }))]}
          value={filters.campaign} onChange={(event) => set('campaign', event.currentTarget.value)} data-test-subj="recon-filter-campaign" />
        <Switch label={t('reconciliation.with_items')} checked={filters.with_items} onChange={(event) => set('with_items', event.currentTarget.checked)} data-test-subj="recon-filter-with-items" />
        <NativeSelect aria-label={t('reconciliation.all_codes')}
          data={[{ value: '', label: t('reconciliation.all_codes') }, ...RECON_CODES.map((code) => ({ value: code, label: t(`reconciliation.codes.${code}`) }))]}
          value={filters.code} onChange={(event) => set('code', event.currentTarget.value)} data-test-subj="recon-filter-partite-code" />
        <TextInput flex={1} miw={200} leftSection={<IconSearch size={16} />} placeholder={t('reconciliation.search')} aria-label={t('reconciliation.search')}
          type="search" value={filters.q} onChange={(event) => set('q', event.currentTarget.value)} data-test-subj="recon-filter-search" />
        <Button variant="default" leftSection={<IconFileExport size={16} />} onClick={exportCsv} data-test-subj="recon-export">{t('reconciliation.export')}</Button>
      </Group>
      <Text size="xs" c="dimmed" data-test-subj="recon-vat-note">{t('reconciliation.vat_included')}</Text>
      <ErrorAlert error={error} onRetry={load} data-test-subj="recon-partite-error" />
      <DataTable
        tableId="reconciliation-partite"
        items={data?.results || []}
        columns={columns}
        loading={loading}
        searchable={false}
        pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
        rowProps={(row) => ({ 'data-test-subj': `recon-partita-row-${row.ticket_id}` })}
        noItemsMessage={error ? t('reconciliation.load_failed') : t('reconciliation.no_partite')}
        data-test-subj="recon-partite-table"
      />
    </Stack>
  )
}

// The document of an item (DOCUMENT_AMOUNT_MISMATCH, RT_POS_MISMATCH): its amount, its payments
// with their method (the POS ones against the RT's electronic part), its by-product sales and its
// partite. A failed read says so (`recon-document-error`), it is never an empty document.
function DocumentFlyout({ documentId, onClose }) {
  const { t } = useTranslation()
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async (signal) => {
    setError('')
    try {
      setDocument(await apiFetch(`/fiscal-documents/${documentId}/`, { signal }))
    } catch (err) {
      if (err?.name === 'AbortError') return
      setDocument(null)
      setError(errorText(err, 'reconciliation.document.load_failed', 'reconciliation'))
    }
  }, [documentId])
  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    return () => request.abort()
  }, [load])
  return (
    <FormDrawer size="sm" title={document ? documentLabel(t, document) : t('reconciliation.document.title')} onClose={onClose} data-test-subj="recon-document-flyout">
      {error && (
        <ErrorAlert error={error} data-test-subj="recon-document-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="recon-document-retry">{t('table.retry')}</Button>
        </ErrorAlert>
      )}
      {!document && !error && <Stack gap="xs">{[0, 1, 2].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>}
      {document && (
        <Stack gap="xs">
          <Text size="sm">{t('reconciliation.document.amount', { amount: formatEuro(document.amount), paid: formatEuro(document.paid_amount), linked: formatEuro(document.linked_amount) })}</Text>
          {/* the e-invoice the document is (its partite are those it bills) */}
          {document.einvoice_id && (
            <Text size="sm"><EInvoiceLink id={document.einvoice_id} onNavigate={onClose} data-test-subj="recon-document-einvoice">{t('credits.fiscal.open_einvoice')}</EInvoiceLink></Text>
          )}
          <Title order={4} size="h6">{t('reconciliation.document.payments')}</Title>
          <List size="sm">{document.payments.map((payment) => <List.Item key={payment.id}>{formatDate(payment.received_on)} · {t(`credits.methods.${payment.method}`)} · {formatEuro(payment.amount)}{payment.voided ? ` (${t('credits.voided')})` : ''}</List.Item>)}</List>
          {/* the by-product and the counter sales it pays count in its paid amount */}
          {document.sales?.length > 0 && (
            <>
              <Title order={4} size="h6">{t('reconciliation.document.sales')}</Title>
              <List size="sm" data-test-subj="recon-document-sales">{document.sales.map((sale) => <List.Item key={sale.id}>{formatDate(sale.sold_on)} · {t(`credits.methods.${sale.method}`)} · {formatEuro(sale.amount)}{sale.voided ? ` (${t('credits.voided')})` : ''}</List.Item>)}</List>
            </>
          )}
          {document.retail_sales?.length > 0 && (
            <>
              <Title order={4} size="h6">{t('reconciliation.document.retail_sales')}</Title>
              <List size="sm" data-test-subj="recon-document-retail-sales">
                {document.retail_sales.map((sale) => (
                  <List.Item key={sale.id}>
                    {t('reconciliation.document.retail_sale', { id: sale.id, date: formatDate(sale.sold_on), amount: formatEuro(sale.amount) })}
                    {sale.status !== 'confirmed' ? ` (${t(`retail.statuses.${sale.status}`)})` : ''}
                  </List.Item>
                ))}
              </List>
            </>
          )}
          <Title order={4} size="h6">{t('reconciliation.document.credits')}</Title>
          <List size="sm">{document.credits.map((link) => <List.Item key={link.link_id}>{t('reconciliation.document.credit', { number: link.queue_number, amount: formatEuro(link.amount) })}</List.Item>)}</List>
        </Stack>
      )}
    </FormDrawer>
  )
}

// link a document to one of its customer's credits, or to one of its payments without a document
function LinkTargetModal({ item, kind, onClose, onDone }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState(null)
  const [selected, setSelected] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const submissions = useSubmissionKeys()
  const customerId = item.customer?.id

  useEffect(() => {
    if (!customerId) {
      setOptions([])
      return
    }
    const request = kind === 'credit'
      ? loadAccount(customerId).then((account) => account.credits.filter((credit) => credit.status !== 'cancelled').map((credit) => ({
        value: String(credit.id), label: t('reconciliation.link.credit_option', { number: credit.queue_number, amount: formatEuro(credit.amount_due) }),
      })))
      // every page of the customer's payments
      : fetchAll(`/payments/?customer_id=${customerId}&without_document=1`).then((rows) => rows.filter((payment) => !payment.voided_at).map((payment) => ({
        value: String(payment.id), label: t('reconciliation.link.payment_option', { date: formatDate(payment.received_on), amount: formatEuro(payment.amount) }),
      })))
    setLoadError('')
    request.then((list) => {
      setOptions(list)
      setSelected(list[0]?.value ?? '')
    }).catch((err) => {
      // a failed read is no "nothing to link": it says so, with the reason
      setOptions(null)
      setLoadError(errorText(err, 'reconciliation.link.load_failed', 'credits'))
    })
  }, [customerId, kind, t])

  const save = async () => {
    if (!selected) return
    setBusy(true)
    setError('')
    try {
      if (kind === 'credit') {
        const value = parseAmount(amount || item.document?.amount)
        await submissions.send(`credit:${selected}:${value}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${item.document.id}/credits/`, {
          method: 'POST', body: { credit_id: Number(selected), amount: value }, idempotencyKey,
        }))
      } else {
        await submissions.send(`payment:${selected}`, (idempotencyKey) => apiFetch(`/payments/${selected}/fiscal-document/`, {
          method: 'POST', body: { fiscal_document_id: item.document.id }, idempotencyKey,
        }))
      }
      onDone()
    } catch (err) {
      setError(errorText(err, 'reconciliation.link.failed', 'credits'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened onClose={onClose} title={t(`reconciliation.link.${kind}_title`)} attributes={{ content: { 'data-test-subj': `recon-link-${kind}-modal` } }}>
      <Stack gap="sm">
        <ErrorAlert error={loadError} data-test-subj={`recon-link-${kind}-load-error`} />
        {!options && !loadError && <Skeleton height={36} radius="sm" />}
        {options && options.length === 0 && <Text size="sm" c="dimmed">{t(`reconciliation.link.no_${kind}`)}</Text>}
        {options && options.length > 0 && (
          <>
            <NativeSelect label={t(`reconciliation.link.${kind}`)} data={options} value={selected} onChange={(event) => setSelected(event.currentTarget.value)}
              data-test-subj={`recon-link-${kind}-select`} />
            {kind === 'credit' && (
              <DecimalInput label={t('reconciliation.link.amount')} description={t('reconciliation.link.amount_help')} unit="€" value={amount}
                placeholder={item.document?.amount ? formatNumber(item.document.amount, { minimumFractionDigits: 2 }) : undefined} onChange={setAmount}
                data-test-subj="recon-link-credit-amount" />
            )}
          </>
        )}
        <ErrorAlert error={error} data-test-subj="recon-link-target-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj={`recon-link-${kind}-cancel`}>{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={!selected} onClick={save} data-test-subj={`recon-link-${kind}-save`}>{t('reconciliation.link.save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

function ItemsTab({ user }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [filters, setFilters] = useState({ status: 'open', code: '', older: '' })
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [action, setAction] = useState(null) // { name, item }
  const submissions = useSubmissionKeys()
  const [confirmingDocument, setConfirmingDocument] = useState(null)
  const canClose = can(user, 'reconciliation.close')
  // the registry's actions of MILLING_WITHOUT_SIAN and SIAN_OIL_MISMATCH
  const sian = useSianReconActions({
    user,
    onDone: (message) => done(message),
    onError: (message) => notify.error(message),
  })

  const load = useCallback(async () => {
    setLoading(true)
    const query = new URLSearchParams({ status: filters.status })
    if (filters.code) query.set('code', filters.code)
    if (String(filters.older).trim()) query.set('older_than_days', String(filters.older).trim())
    try {
      const answer = await fetchPage(`/reconciliation/items/?${query}`, { page: page + 1, pageSize })
      setData(answer)
      if (answer.page !== page + 1) setPage(answer.page - 1)
      setError('')
    } catch (err) {
      setError(errorText(err, 'reconciliation.load_failed', 'reconciliation'))
    } finally {
      setLoading(false)
    }
  }, [filters, page, pageSize])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(EVENTS, () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
  }
  const done = (message) => {
    setAction(null)
    if (message) notify.success(message)
    load()
  }
  const closeItem = async (reason) => {
    try {
      await submissions.send(`close:${action.item.id}`, (idempotencyKey) => apiFetch(`/reconciliation/items/${action.item.id}/close/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      // a payment without its document is closed only by resolving it: the row loses "Chiudi"
      if (err?.code === 'item_not_closable') load()
      throw errorText(err, 'reconciliation.close_failed', 'reconciliation')
    }
    done(t('reconciliation.closed'))
  }
  // {void_kind, reason, corrective_number?, corrective_date?} from VoidModal
  const voidSubject = async (fields) => {
    const { name, item } = action
    const path = name === 'void_payment' ? `/payments/${item.payment.id}/void/` : `/fiscal-documents/${item.document.id}/void/`
    try {
      await submissions.send(`${name}:${item.id}`, (idempotencyKey) => apiFetch(path, { method: 'POST', body: fields, idempotencyKey }))
    } catch (err) {
      throw new Error(errorText(err, 'reconciliation.action_failed', 'credits'), { cause: err })
    }
    done(t('reconciliation.voided'))
  }

  // the "other" document of the payment, confirmed by an administrator
  const askConfirmDocument = (item) => {
    setAction(null)
    if (item.payment?.fiscal_document_id) setConfirmingDocument(item)
  }
  const confirmDocument = async (item) => {
    const documentId = item.payment?.fiscal_document_id
    try {
      await submissions.send(`confirm:${documentId}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${documentId}/confirm/`, {
        method: 'POST', idempotencyKey,
      }))
      done(t('credits.fiscal.confirmed_toast'))
    } catch (err) {
      notify.error(errorText(err, 'credits.fiscal.confirm_failed'))
    }
  }

  const scan = async () => {
    try {
      const counts = await apiFetch('/reconciliation/scan/', { method: 'POST' })
      done(t('reconciliation.scanned', { opened: counts.opened, resolved: counts.resolved, open: counts.open }))
    } catch (err) {
      notify.error(errorText(err, 'reconciliation.action_failed', 'reconciliation'))
    }
  }

  const subject = (item) => {
    const cause = item.details?.cause && i18n.exists(`reconciliation.causes.${item.details.cause}`) ? ` · ${t(`reconciliation.causes.${item.details.cause}`)}` : ''
    if (item.payment) return `${t('reconciliation.subject.payment', { date: formatDate(item.payment.received_on), amount: formatEuro(item.payment.amount), method: t(`credits.methods.${item.payment.method}`) })}${cause}`
    // a counter sale with the amount it did not collect (details.amount), a sale without its commercial document
    if (item.code === 'RETAIL_NOT_COLLECTED' && item.retail_sale) {
      return t('reconciliation.subject.retail_sale_not_collected', { id: item.retail_sale.id, date: formatDate(item.retail_sale.sold_on), amount: formatEuro(item.details?.amount) })
    }
    if (item.retail_sale) return `${t('reconciliation.subject.retail_sale', { id: item.retail_sale.id, date: formatDate(item.retail_sale.sold_on), amount: formatEuro(item.retail_sale.total_amount) })}${cause}`
    // a daily close of the register
    if (item.rt_daily_close) {
      return `${t('reconciliation.subject.rt_daily_close', { z: item.rt_daily_close.z_number, serial: item.rt_daily_close.rt_serial, date: formatDate(item.rt_daily_close.closed_on) })} · ${formatEuro(item.details?.difference_total)}`
    }
    // a by-product sale without its document
    if (item.sale) return `${t('byproducts.recon_subject', { date: formatDate(item.sale.sold_on), amount: formatEuro(item.sale.amount), method: t(`credits.methods.${item.sale.method}`) })}${cause}`
    if (item.code === 'MILLING_NOT_CERTIFIED' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.missing', { amount: formatEuro(item.details?.missing) })}`
    }
    // the milling's oil and what the registry has of it
    if (item.code === 'SIAN_OIL_MISMATCH' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.sian_mismatch', { oil: formatKg(item.details?.oil_kg), registered: formatKg(item.details?.registered_kg) })}`
    }
    if (item.code === 'MILLING_WITHOUT_SIAN' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.sian_missing', { oil: formatKg(item.details?.oil_kg) })}`
    }
    // the RT's electronic part against the POS payments of the document
    if (item.code === 'RT_POS_MISMATCH' && item.document) {
      return `${t('reconciliation.subject.document', { document: documentLabel(t, item.document), amount: formatEuro(item.document.amount) })} · ${t('reconciliation.rt_pos_mismatch', {
        electronic: formatEuro(item.details?.amount_electronic), pos: formatEuro(item.details?.pos_payments), difference: formatEuro(item.details?.difference),
      })}`
    }
    // the vegetation water stored beyond the limit (L. 574/1996 art. 6)
    if (item.vegetation_water_container) {
      return t('pomace.water.recon_subject', { code: item.vegetation_water_container.code, days: item.details?.age_days })
    }
    if (item.document) return `${t('reconciliation.subject.document', { document: documentLabel(t, item.document), amount: formatEuro(item.document.amount) })}${cause}`
    if (item.ticket) return t('reconciliation.subject.ticket', { number: item.ticket.queue_number })
    return item.subject_key
  }

  const actionButtons = (item) => (
    <Group gap={4} wrap="wrap">
      {item.actions.filter((name) => name !== 'close' && (!SIAN_RECON_ACTIONS.includes(name) || sian.allowed(name))).map((name) => (
        <OnlineOnly key={name} showReason={false}>
          <Button
            variant="subtle"
            size="xs"
            loading={name === 'create_sian_draft' && sian.busy === item.id}
            onClick={() => {
              if (SIAN_RECON_ACTIONS.includes(name)) sian.run(name, item)
              else if (name === 'confirm_document') askConfirmDocument(item)
              // the water of the container is spread, sent away or moved from its tab
              else if (name === 'open_vegetation_water') navigate('/byproducts?tab=vegetation_water')
              // the sales of the counter sale's day, the daily close of the register
              else if (name === 'open_retail_sale') navigate(`/retail?tab=sales${item.retail_sale?.sold_on ? `&date=${item.retail_sale.sold_on}` : ''}`)
              else if (name === 'open_retail_close') navigate('/retail?tab=close')
              else setAction({ name, item })
            }}
            data-test-subj={`recon-action-${name}`}
          >
            {t(`reconciliation.actions.${name}`)}
          </Button>
        </OnlineOnly>
      ))}
      {canClose && item.actions.includes('close') && (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" color="gray" onClick={() => setAction({ name: 'close', item })} data-test-subj="recon-close">
            {t('reconciliation.actions.close')}
          </Button>
        </OnlineOnly>
      )}
    </Group>
  )

  const columns = [
    { field: 'code', name: t('reconciliation.columns.code'), render: (code, item) => (
      <StatusBadge tone={severityTone(item.severity)} title={t(`reconciliation.severities.${item.severity}`, { defaultValue: item.severity })}
        leftSection={item.severity === 'block' ? <IconLock size={12} /> : undefined} data-severity={item.severity} data-test-subj={`recon-severity-${item.id}`}>
        {t(`reconciliation.codes.${code}`)}
      </StatusBadge>
    ) },
    { field: 'customer', name: t('reconciliation.columns.customer'), render: (customer) => (customer ? `${customer.customer_number} · ${customer.full_name}` : '—') },
    // an e-invoice changes its partite, and is voided, only with its credit note: the server
    // offers neither here, and it opens from the row
    { id: 'subject', name: t('reconciliation.columns.subject'), render: (item) => (
      <>
        {subject(item)}
        {item.document?.einvoice_id && (
          <> · <EInvoiceLink id={item.document.einvoice_id} data-test-subj={`recon-item-einvoice-${item.id}`}>{t('credits.fiscal.open_einvoice')}</EInvoiceLink></>
        )}
      </>
    ) },
    { field: 'age_days', name: t('reconciliation.columns.age'), render: (days) => t('reconciliation.age', { count: days }) },
    { field: 'status', name: t('reconciliation.columns.status'), defaultHidden: true, render: (value, item) => (
      <span title={item.close_reason || undefined}>{t(`reconciliation.statuses.${value}`)}</span>
    ) },
    { id: 'actions', name: t('reconciliation.columns.actions'), hideable: false, render: (item) => actionButtons(item) },
  ]

  const rows = data?.results || []
  const name = action?.name
  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap" align="flex-end">
        <NativeSelect label={t('reconciliation.columns.status')} data={STATUSES.map((value) => ({ value, label: t(`reconciliation.statuses.${value}`) }))}
          value={filters.status} onChange={(event) => set('status', event.currentTarget.value)} data-test-subj="recon-filter-status" />
        <NativeSelect label={t('reconciliation.columns.code')}
          data={[{ value: '', label: t('reconciliation.all_codes') }, ...RECON_CODES.map((code) => ({ value: code, label: t(`reconciliation.codes.${code}`) }))]}
          value={filters.code} onChange={(event) => set('code', event.currentTarget.value)} data-test-subj="recon-filter-code" />
        <TextInput label={t('reconciliation.older_than')} w={160} type="number" min={0} value={filters.older}
          onChange={(event) => set('older', event.currentTarget.value)} data-test-subj="recon-filter-age" />
        <Box flex={1} />
        {can(user, 'reconciliation.scan') && (
          <OnlineOnly>
            <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={scan} data-test-subj="recon-scan">{t('reconciliation.scan')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <ErrorAlert error={error} onRetry={load} data-test-subj="recon-items-error" />
      {!loading && !error && rows.length === 0 ? (
        <EmptyState icon={<IconCircleCheck size={40} stroke={1.5} aria-hidden />} title={t('reconciliation.empty')} data-test-subj="recon-empty" />
      ) : (
        <DataTable
          tableId="reconciliation-items"
          items={rows}
          columns={columns}
          loading={loading}
          searchable={false}
          pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
          rowProps={(item) => ({ 'data-test-subj': `recon-item-row-${item.id}` })}
          data-test-subj="recon-items-table"
        />
      )}
      {name === 'link_document' && action.item.sale && (
        <SaleDocumentFlyout
          sale={{ ...action.item.sale, customer_id: action.item.customer?.id ?? null }}
          customerLabel={action.item.customer?.customer_number}
          onClose={() => setAction(null)}
          onLinked={() => done()}
        />
      )}
      {(name === 'link_document' || name === 'create_document') && !action.item.sale && (
        <LinkDocumentFlyout
          payment={{ ...action.item.payment, customer_id: action.item.customer?.id }}
          customerLabel={action.item.customer?.customer_number}
          onClose={() => setAction(null)}
          onLinked={() => done()}
        />
      )}
      {name === 'open_document' && <DocumentFlyout documentId={action.item.document.id} onClose={() => setAction(null)} />}
      {(name === 'link_credit' || name === 'link_payment') && (
        <LinkTargetModal item={action.item} kind={name === 'link_credit' ? 'credit' : 'payment'} onClose={() => setAction(null)} onDone={() => done(t('reconciliation.linked'))} />
      )}
      {(name === 'void_payment' || name === 'void_document') && (
        <VoidModal
          title={t(`reconciliation.actions.${name}`)}
          description={subject(action.item)}
          confirmText={t(`reconciliation.actions.${name}`)}
          minDate={name === 'void_payment' ? action.item.payment?.received_on : action.item.document?.issued_on}
          testSubj="recon-void"
          onConfirm={voidSubject}
          onCancel={() => setAction(null)}
        />
      )}
      {name === 'link_partita_document' && (
        <PartitaDocumentFlyout
          ticket={action.item.ticket}
          customer={action.item.customer}
          details={action.item.details}
          onClose={() => setAction(null)}
          onLinked={() => done()}
        />
      )}
      {confirmingDocument && (
        <ConfirmModal
          title={t('reconciliation.actions.confirm_document')}
          confirmLabel={t('reconciliation.actions.confirm_document')}
          onClose={() => setConfirmingDocument(null)}
          onConfirm={() => {
            const item = confirmingDocument
            setConfirmingDocument(null)
            confirmDocument(item)
          }}
        >
          {t('credits.fiscal.confirm_text')}
        </ConfirmModal>
      )}
      {sian.modal}
      {name === 'close' && (
        <ReasonModal
          title={t('reconciliation.close_title', { code: t(`reconciliation.codes.${action.item.code}`) })}
          description={t(i18n.exists(`reconciliation.close_helps.${action.item.code}`) ? `reconciliation.close_helps.${action.item.code}` : 'reconciliation.close_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          danger={false}
          confirmLabel={t('reconciliation.actions.close')}
          testSubj="recon-close"
          onConfirm={closeItem}
          onClose={() => setAction(null)}
        />
      )}
    </Stack>
  )
}

export default function ReconciliationPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.reconciliation')}
      description={t('reconciliation.description')}
      tabs={[
        { value: 'partite', label: t('reconciliation.tab_partite'), 'data-test-subj': 'recon-tab-partite' },
        { value: 'items', label: t('reconciliation.tab_items'), 'data-test-subj': 'recon-tab-items' },
      ]}
      tab={tab}
      onTabChange={setTab}
      help="reconciliation"
      data-test-subj="recon-page"
    >
      {tab === 'items' ? <ItemsTab user={user} /> : <PartiteTab user={user} />}
    </Page>
  )
}
