import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldSearch,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPageTemplate,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiTab,
  EuiTabs,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../capabilities'
import SaleDocumentFlyout from '../features/byproducts/SaleDocumentFlyout'
import { SianReconCell, SIAN_RECON_ACTIONS, useSianReconActions } from '../features/sian/reconciliationSian'
import LinkDocumentFlyout from '../features/credits/LinkDocumentFlyout'
import PartitaDocumentFlyout from '../features/credits/PartitaDocumentFlyout'
import ReasonModal from '../features/credits/ReasonModal'
import VoidModal from '../features/credits/VoidModal'
import EInvoiceLink from '../features/einvoicing/EInvoiceLink'
import useDialog from '../hooks/useDialog'
import {
  RECON_CODES, REASON_MIN, documentLabel, downloadCsv, errorText, fetchCounted, loadAccount, parseAmount, useSubmissionKeys,
} from '../features/credits/creditsApi'
import { apiFetch, onDataChanged } from '../lib/api'
import { formatEuro, formatKg } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import OnlineOnly from '../offline/OnlineOnly'

// The reconciliation (docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.5), route
// /reconciliation for the STAFF. Tab "Per partita" (`recon-tab-partite`): olives and oil
// measured (corrected or not), the SIAN (unavailable until the register of wave F), due, paid and
// certified, the open items of each partita. Tab "Punti aperti" (`recon-tab-items`, also
// `?tab=items`): the items with the actions allowed to the user; "Chiudi" with a reason only for
// can(user, 'reconciliation.close'). No rule here ties the SIAN to the fiscal documents: every
// difference is shown to be fixed by hand, or closed with a reason.
// Review of wave E (amministrazione-revisione-ondata-e.md): every amount is gross (C2,
// `recon-vat-note`); a partita shows its amount to certify, the molenda's value and the
// certification delay (C1, C5); MILLING_NOT_CERTIFIED has the partita's document
// (`link_partita_document`); an "other" document is confirmed by an administrator
// (`confirm_document`, C3); a POS payment without a document is `high` (C6); a void says why (C4).
const SEVERITY_COLORS = { block: 'danger', high: 'danger', warning: 'warning' }
const severityColor = (severity) => SEVERITY_COLORS[severity] || 'warning'
const PAGE_SIZE = 25
const STATUSES = ['open', 'resolved', 'closed', 'all']
const EVENTS = ['payment.', 'credit.', 'reconciliation.', 'queue.']

function PartiteTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [filters, setFilters] = useState({ campaign: '', with_items: false, code: '', q: '' })
  const [page, setPage] = useState(0)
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
    const query = params()
    query.set('page', String(page + 1))
    query.set('page_size', String(PAGE_SIZE))
    try {
      setData(await apiFetch(`/reconciliation/partite/?${query}`))
      setError('')
    } catch (err) {
      setError(errorText(err, 'reconciliation.load_failed', 'reconciliation'))
    } finally {
      setLoading(false)
    }
  }, [params, page])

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
      addToast({ title: errorText(err, 'reconciliation.export_failed', 'reconciliation'), color: 'danger' })
    }
  }

  const sianAvailable = data?.sian_available === true
  const columns = [
    { field: 'queue_number', name: t('reconciliation.columns.partita'), render: (number, row) => `${number} · ${row.campaign.label}` },
    { field: 'customer', name: t('reconciliation.columns.customer'), render: (customer) => `${customer.customer_number} · ${customer.full_name}` },
    { field: 'milling_date', name: t('reconciliation.columns.milling_date') },
    { field: 'olives_kg', name: t('reconciliation.columns.olives'), render: (value) => formatKg(value) },
    { field: 'oil_kg', name: t('reconciliation.columns.oil'), render: (value, row) => (
      <>{value ? formatKg(value) : '—'}{row.oil_corrected && <> <EuiBadge color="accent" data-test-subj="recon-badge-corrected">{t('reconciliation.corrected')}</EuiBadge></>}</>
    ) },
    // wave F (ADM-4): the registry's kg and state of the partita, with its link
    { field: 'sian', name: t('reconciliation.columns.sian'), render: (sian, row) => (
      <SianReconCell sian={sian} available={sianAvailable} ticketId={row.ticket_id} user={user} />
    ) },
    { field: 'amount_due', name: t('reconciliation.columns.due'), render: (value, row) => (
      <span data-test-subj="recon-cell-due">{formatEuro(value)}{row.amount_estimated && <> <EuiBadge color="hollow">{t('reconciliation.estimate')}</EuiBadge></>}</span>
    ) },
    { field: 'paid', name: t('reconciliation.columns.paid'), render: (value) => <span data-test-subj="recon-cell-paid">{formatEuro(value)}</span> },
    { field: 'amount_to_certify', name: t('reconciliation.columns.to_certify'), render: (value, row) => (
      <span data-test-subj="recon-cell-to-certify">
        {value == null ? '—' : formatEuro(value)}
        {Number(row.oil_value) > 0 && (
          <EuiText size="xs" color="subdued" data-test-subj="recon-cell-oil-value">{t('reconciliation.columns.oil_value')} {formatEuro(row.oil_value)}</EuiText>
        )}
      </span>
    ) },
    { field: 'certified', name: t('reconciliation.columns.certified'), render: (value, row) => (
      <span data-test-subj="recon-cell-certified">
        {formatEuro(value)}
        {Number(row.certification_missing) > 0 && <> <EuiBadge color="warning">{t('reconciliation.missing', { amount: formatEuro(row.certification_missing) })}</EuiBadge></>}
      </span>
    ) },
    { field: 'certification_delay_days', name: t('reconciliation.columns.delay'), render: (days) => (
      <span data-test-subj="recon-cell-delay">{days > 0 ? t('reconciliation.delay_days', { days }) : '—'}</span>
    ) },
    { field: 'items', name: t('reconciliation.columns.items'), render: (items) => items.map((item) => (
      <EuiBadge key={item.id} color={severityColor(item.severity)} data-test-subj={`recon-item-badge-${item.code}`}>
        {t(`reconciliation.codes.${item.code}`)}
      </EuiBadge>
    )) },
  ]

  return (
    <>
      <EuiFlexGroup gutterSize="s" wrap alignItems="center">
        <EuiFlexItem grow={false}>
          <EuiSelect
            compressed
            options={[{ value: '', text: t('reconciliation.current_campaign') }, ...(data?.campaigns || []).map((item) => ({ value: String(item.id), text: item.label }))]}
            value={filters.campaign}
            onChange={(event) => set('campaign', event.target.value)}
            data-test-subj="recon-filter-campaign"
          />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch compressed label={t('reconciliation.with_items')} checked={filters.with_items} onChange={(event) => set('with_items', event.target.checked)} data-test-subj="recon-filter-with-items" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSelect compressed options={[{ value: '', text: t('reconciliation.all_codes') }, ...RECON_CODES.map((code) => ({ value: code, text: t(`reconciliation.codes.${code}`) }))]}
            value={filters.code} onChange={(event) => set('code', event.target.value)} data-test-subj="recon-filter-partite-code" />
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFieldSearch compressed placeholder={t('reconciliation.search')} value={filters.q} onChange={(event) => set('q', event.target.value)} data-test-subj="recon-filter-search" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButton size="s" iconType="exportAction" onClick={exportCsv} data-test-subj="recon-export">{t('reconciliation.export')}</EuiButton>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <EuiText size="xs" color="subdued" data-test-subj="recon-vat-note"><p>{t('reconciliation.vat_included')}</p></EuiText>
      <EuiSpacer size="s" />
      {error && <EuiCallOut color="danger" title={error} data-test-subj="recon-partite-error" />}
      <EuiBasicTable
        items={data?.results || []}
        columns={columns}
        loading={loading}
        rowProps={(row) => ({ 'data-test-subj': `recon-partita-row-${row.ticket_id}` })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
        onChange={({ page: next }) => next && setPage(next.index)}
        noItemsMessage={t('reconciliation.no_partite')}
        data-test-subj="recon-partite-table"
      />
    </>
  )
}

// The document of an item (DOCUMENT_AMOUNT_MISMATCH, RT_POS_MISMATCH): its amount, its payments
// with their method (the POS ones against the RT's electronic part), its sales and its partite. A
// failed read says so (`recon-document-error`), it is never an empty document.
function DocumentFlyout({ documentId, onClose }) {
  const { t } = useTranslation()
  const [document, setDocument] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const request = new AbortController()
    setError('')
    apiFetch(`/fiscal-documents/${documentId}/`, { signal: request.signal }).then(setDocument).catch((err) => {
      if (err?.name === 'AbortError') return
      setDocument(null)
      setError(errorText(err, 'reconciliation.document.load_failed', 'reconciliation'))
    })
    return () => request.abort()
  }, [documentId])
  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="recon-document-title" data-test-subj="recon-document-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="s"><h2 id="recon-document-title">{document ? documentLabel(t, document) : '…'}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="recon-document-error" />}
        {document && (
          <EuiText size="s">
            <p>{t('reconciliation.document.amount', { amount: formatEuro(document.amount), paid: formatEuro(document.paid_amount), linked: formatEuro(document.linked_amount) })}</p>
            {/* wave G: the e-invoice the document is (its partite are those it bills) */}
            {document.einvoice_id && (
              <p><EInvoiceLink id={document.einvoice_id} onNavigate={onClose} data-test-subj="recon-document-einvoice">{t('credits.fiscal.open_einvoice')}</EInvoiceLink></p>
            )}
            <h4>{t('reconciliation.document.payments')}</h4>
            <ul>{document.payments.map((payment) => <li key={payment.id}>{payment.received_on} · {t(`credits.methods.${payment.method}`)} · {formatEuro(payment.amount)}{payment.voided ? ` (${t('credits.voided')})` : ''}</li>)}</ul>
            {/* wave F (ADM-6): the by-product sales it pays count in its paid amount */}
            {document.sales?.length > 0 && (
              <>
                <h4>{t('reconciliation.document.sales')}</h4>
                <ul data-test-subj="recon-document-sales">{document.sales.map((sale) => <li key={sale.id}>{sale.sold_on} · {t(`credits.methods.${sale.method}`)} · {formatEuro(sale.amount)}{sale.voided ? ` (${t('credits.voided')})` : ''}</li>)}</ul>
              </>
            )}
            <h4>{t('reconciliation.document.credits')}</h4>
            <ul>{document.credits.map((link) => <li key={link.link_id}>{t('reconciliation.document.credit', { number: link.queue_number, amount: formatEuro(link.amount) })}</li>)}</ul>
          </EuiText>
        )}
      </EuiFlyoutBody>
    </EuiFlyout>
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
        value: String(credit.id), text: t('reconciliation.link.credit_option', { number: credit.queue_number, amount: formatEuro(credit.amount_due) }),
      })))
      // every page: the payments are paginated in the database (count = the real total)
      : fetchCounted(`/payments/?customer_id=${customerId}&without_document=1`).then((rows) => rows.filter((payment) => !payment.voided_at).map((payment) => ({
        value: String(payment.id), text: t('reconciliation.link.payment_option', { date: payment.received_on, amount: formatEuro(payment.amount) }),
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
    <EuiModal onClose={onClose} data-test-subj={`recon-link-${kind}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{t(`reconciliation.link.${kind}_title`)}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {loadError && <EuiCallOut size="s" color="danger" title={loadError} data-test-subj={`recon-link-${kind}-load-error`} />}
        {options && options.length === 0 && <EuiCallOut size="s" color="warning" title={t(`reconciliation.link.no_${kind}`)} />}
        {options && options.length > 0 && (
          <>
            <EuiFormRow label={t(`reconciliation.link.${kind}`)}>
              <EuiSelect options={options} value={selected} onChange={(event) => setSelected(event.target.value)} data-test-subj={`recon-link-${kind}-select`} />
            </EuiFormRow>
            {kind === 'credit' && (
              <EuiFormRow label={t('reconciliation.link.amount')} helpText={t('reconciliation.link.amount_help')}>
                <EuiFieldNumber min={0} step={0.01} value={amount} placeholder={item.document?.amount} onChange={(event) => setAmount(event.target.value)} data-test-subj="recon-link-credit-amount" />
              </EuiFormRow>
            )}
          </>
        )}
        {error && <EuiCallOut size="s" color="danger" title={error} data-test-subj="recon-link-target-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj={`recon-link-${kind}-cancel`}>{t('credits.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={!selected} onClick={save} data-test-subj={`recon-link-${kind}-save`}>{t('reconciliation.link.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

function ItemsTab({ user }) {
  const { t, i18n } = useTranslation()
  const { addToast } = useNotificationContext()
  const navigate = useNavigate()
  const [filters, setFilters] = useState({ status: 'open', code: '', older: '' })
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [action, setAction] = useState(null) // { name, item }
  const submissions = useSubmissionKeys()
  const { confirm, dialog } = useDialog()
  const canClose = can(user, 'reconciliation.close')
  // wave F (ADM-4): the registry's actions of MILLING_WITHOUT_SIAN and SIAN_OIL_MISMATCH
  const sian = useSianReconActions({
    user,
    onDone: (message) => done(message),
    onError: (message) => addToast({ title: message, color: 'danger' }),
  })

  const load = useCallback(async () => {
    setLoading(true)
    const query = new URLSearchParams({ status: filters.status, page: String(page + 1), page_size: String(PAGE_SIZE) })
    if (filters.code) query.set('code', filters.code)
    if (String(filters.older).trim()) query.set('older_than_days', String(filters.older).trim())
    try {
      setData(await apiFetch(`/reconciliation/items/?${query}`))
      setError('')
    } catch (err) {
      setError(errorText(err, 'reconciliation.load_failed', 'reconciliation'))
    } finally {
      setLoading(false)
    }
  }, [filters, page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(EVENTS, () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
  }
  const done = (message) => {
    setAction(null)
    if (message) addToast({ title: message, color: 'success' })
    load()
  }
  const closeItem = async ({ reason }) => {
    try {
      await submissions.send(`close:${action.item.id}`, (idempotencyKey) => apiFetch(`/reconciliation/items/${action.item.id}/close/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'reconciliation.close_failed', 'reconciliation'))
    }
    done(t('reconciliation.closed'))
  }
  // C4: {void_kind, reason, corrective_number?, corrective_date?} from VoidModal
  const voidSubject = async (fields) => {
    const { name, item } = action
    const path = name === 'void_payment' ? `/payments/${item.payment.id}/void/` : `/fiscal-documents/${item.document.id}/void/`
    try {
      await submissions.send(`${name}:${item.id}`, (idempotencyKey) => apiFetch(path, { method: 'POST', body: fields, idempotencyKey }))
    } catch (err) {
      throw new Error(errorText(err, 'reconciliation.action_failed', 'credits'))
    }
    done(t('reconciliation.voided'))
  }

  // C3: the "other" document of the payment, confirmed by an administrator
  const confirmDocument = async (item) => {
    setAction(null)
    const documentId = item.payment?.fiscal_document_id
    if (!documentId) return
    const ok = await confirm(t('credits.fiscal.confirm_text'), { title: t('reconciliation.actions.confirm_document') })
    if (!ok) return
    try {
      await submissions.send(`confirm:${documentId}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${documentId}/confirm/`, {
        method: 'POST', idempotencyKey,
      }))
      done(t('credits.fiscal.confirmed_toast'))
    } catch (err) {
      addToast({ title: errorText(err, 'credits.fiscal.confirm_failed'), color: 'danger' })
    }
  }

  const scan = async () => {
    try {
      const counts = await apiFetch('/reconciliation/scan/', { method: 'POST' })
      done(t('reconciliation.scanned', { opened: counts.opened, resolved: counts.resolved, open: counts.open }))
    } catch (err) {
      addToast({ title: errorText(err, 'reconciliation.action_failed', 'reconciliation'), color: 'danger' })
    }
  }

  const subject = (item) => {
    const cause = item.details?.cause && i18n.exists(`reconciliation.causes.${item.details.cause}`) ? ` · ${t(`reconciliation.causes.${item.details.cause}`)}` : ''
    if (item.payment) return `${t('reconciliation.subject.payment', { date: item.payment.received_on, amount: formatEuro(item.payment.amount), method: t(`credits.methods.${item.payment.method}`) })}${cause}`
    // wave H (WH-R): a counter sale without its commercial document, a daily close of the register
    if (item.retail_sale) return `${t('reconciliation.subject.retail_sale', { id: item.retail_sale.id, date: item.retail_sale.sold_on, amount: formatEuro(item.retail_sale.total_amount) })}${cause}`
    if (item.rt_daily_close) {
      return `${t('reconciliation.subject.rt_daily_close', { z: item.rt_daily_close.z_number, serial: item.rt_daily_close.rt_serial, date: item.rt_daily_close.closed_on })} · ${formatEuro(item.details?.difference_total)}`
    }
    // wave F (ADM-6): a by-product sale without its document
    if (item.sale) return `${t('byproducts.recon_subject', { date: item.sale.sold_on, amount: formatEuro(item.sale.amount), method: t(`credits.methods.${item.sale.method}`) })}${cause}`
    if (item.code === 'MILLING_NOT_CERTIFIED' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.missing', { amount: formatEuro(item.details?.missing) })}`
    }
    // wave F (ADM-4): the milling's oil and what the registry has of it
    if (item.code === 'SIAN_OIL_MISMATCH' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.sian_mismatch', { oil: formatKg(item.details?.oil_kg), registered: formatKg(item.details?.registered_kg) })}`
    }
    if (item.code === 'MILLING_WITHOUT_SIAN' && item.ticket) {
      return `${t('reconciliation.subject.ticket', { number: item.ticket.queue_number })} · ${t('reconciliation.sian_missing', { oil: formatKg(item.details?.oil_kg) })}`
    }
    // wave G (WG-F, §3.6): the RT's electronic part against the POS payments of the document
    if (item.code === 'RT_POS_MISMATCH' && item.document) {
      return `${t('reconciliation.subject.document', { document: documentLabel(t, item.document), amount: formatEuro(item.document.amount) })} · ${t('reconciliation.rt_pos_mismatch', {
        electronic: formatEuro(item.details?.amount_electronic), pos: formatEuro(item.details?.pos_payments), difference: formatEuro(item.details?.difference),
      })}`
    }
    // the cause of a document's item: voided_sales (ADM-6), cancelled_credits, no_match
    // wave G (WG-S): the vegetation water stored beyond the limit (L. 574/1996 art. 6)
    if (item.vegetation_water_container) {
      return t('pomace.water.recon_subject', { code: item.vegetation_water_container.code, days: item.details?.age_days })
    }
    if (item.document) return `${t('reconciliation.subject.document', { document: documentLabel(t, item.document), amount: formatEuro(item.document.amount) })}${cause}`
    if (item.ticket) return t('reconciliation.subject.ticket', { number: item.ticket.queue_number })
    return item.subject_key
  }

  const actionButtons = (item) => (
    <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
      {item.actions.filter((name) => name !== 'close' && (!SIAN_RECON_ACTIONS.includes(name) || sian.allowed(name))).map((name) => (
        <EuiFlexItem grow={false} key={name}>
          <OnlineOnly showReason={false}>
            <EuiButtonEmpty
              size="xs"
              isLoading={name === 'create_sian_draft' && sian.busy === item.id}
              onClick={() => {
                if (SIAN_RECON_ACTIONS.includes(name)) sian.run(name, item)
                else if (name === 'confirm_document') confirmDocument(item)
                // wave G (WG-S): the water of the container is spread, sent away or moved from its tab
                else if (name === 'open_vegetation_water') navigate('/byproducts?tab=vegetation_water')
                // wave H (WH-R): the document of a counter sale, the daily close of the register
                else if (name === 'open_retail_sale') navigate('/retail?tab=sales')
                else if (name === 'open_retail_close') navigate('/retail?tab=close')
                else setAction({ name, item })
              }}
              data-test-subj={`recon-action-${name}`}
            >
              {t(`reconciliation.actions.${name}`)}
            </EuiButtonEmpty>
          </OnlineOnly>
        </EuiFlexItem>
      ))}
      {canClose && item.actions.includes('close') && (
        <EuiFlexItem grow={false}>
          <OnlineOnly showReason={false}>
            <EuiButtonEmpty size="xs" color="text" onClick={() => setAction({ name: 'close', item })} data-test-subj="recon-close">
              {t('reconciliation.actions.close')}
            </EuiButtonEmpty>
          </OnlineOnly>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )

  const columns = [
    { field: 'code', name: t('reconciliation.columns.code'), render: (code, item) => (
      <EuiBadge color={severityColor(item.severity)} title={t(`reconciliation.severities.${item.severity}`, { defaultValue: item.severity })}
        iconType={item.severity === 'block' ? 'lock' : undefined} data-severity={item.severity} data-test-subj={`recon-severity-${item.id}`}>
        {t(`reconciliation.codes.${code}`)}
      </EuiBadge>
    ) },
    { field: 'customer', name: t('reconciliation.columns.customer'), render: (customer) => (customer ? `${customer.customer_number} · ${customer.full_name}` : '—') },
    // wave G: the e-invoice a document is (`document.einvoice_id`): its partite change, and it is
    // voided, only with its credit note, so the server offers neither here; it opens from the row
    { name: t('reconciliation.columns.subject'), render: (item) => (
      <>
        {subject(item)}
        {item.document?.einvoice_id && (
          <> · <EInvoiceLink id={item.document.einvoice_id} data-test-subj={`recon-item-einvoice-${item.id}`}>{t('credits.fiscal.open_einvoice')}</EInvoiceLink></>
        )}
      </>
    ) },
    { field: 'age_days', name: t('reconciliation.columns.age'), render: (days) => t('reconciliation.age', { count: days }) },
    { field: 'status', name: t('reconciliation.columns.status'), render: (value, item) => (
      <span title={item.close_reason || undefined}>{t(`reconciliation.statuses.${value}`)}</span>
    ) },
    { name: t('reconciliation.columns.actions'), render: (item) => actionButtons(item) },
  ]

  const rows = data?.results || []
  const name = action?.name
  return (
    <>
      <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('reconciliation.columns.status')} display="rowCompressed">
            <EuiSelect compressed options={STATUSES.map((value) => ({ value, text: t(`reconciliation.statuses.${value}`) }))}
              value={filters.status} onChange={(event) => set('status', event.target.value)} data-test-subj="recon-filter-status" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('reconciliation.columns.code')} display="rowCompressed">
            <EuiSelect compressed options={[{ value: '', text: t('reconciliation.all_codes') }, ...RECON_CODES.map((code) => ({ value: code, text: t(`reconciliation.codes.${code}`) }))]}
              value={filters.code} onChange={(event) => set('code', event.target.value)} data-test-subj="recon-filter-code" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false} style={{ width: 160 }}>
          <EuiFormRow label={t('reconciliation.older_than')} display="rowCompressed">
            <EuiFieldNumber compressed min={0} value={filters.older} onChange={(event) => set('older', event.target.value)} data-test-subj="recon-filter-age" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem />
        {can(user, 'reconciliation.scan') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="refresh" onClick={scan} data-test-subj="recon-scan">{t('reconciliation.scan')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && <EuiCallOut color="danger" title={error} data-test-subj="recon-items-error" />}
      {!loading && !error && rows.length === 0 ? (
        <EuiEmptyPrompt iconType="checkInCircleFilled" title={<h3>{t('reconciliation.empty')}</h3>} data-test-subj="recon-empty" />
      ) : (
        <EuiBasicTable
          items={rows}
          columns={columns}
          loading={loading}
          rowProps={(item) => ({ 'data-test-subj': `recon-item-row-${item.id}` })}
          pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
          onChange={({ page: next }) => next && setPage(next.index)}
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
      {dialog}
      {sian.modal}
      {name === 'close' && (
        <ReasonModal
          title={t('reconciliation.close_title', { code: t(`reconciliation.codes.${action.item.code}`) })}
          description={t('reconciliation.close_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          confirmText={t('reconciliation.actions.close')}
          testSubj="recon-close"
          onConfirm={closeItem}
          onCancel={() => setAction(null)}
        />
      )}
    </>
  )
}

export default function ReconciliationPage({ user }) {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === 'items' ? 'items' : 'partite'
  const select = (next) => setSearchParams(next === 'items' ? { tab: 'items' } : {}, { replace: true })
  return (
    <div data-test-subj="recon-page">
      <EuiPageTemplate.Header pageTitle={t('nav.reconciliation')} description={t('reconciliation.description')}>
        <EuiTabs size="m" bottomBorder={false}>
          <EuiTab isSelected={tab === 'partite'} onClick={() => select('partite')} data-test-subj="recon-tab-partite">{t('reconciliation.tab_partite')}</EuiTab>
          <EuiTab isSelected={tab === 'items'} onClick={() => select('items')} data-test-subj="recon-tab-items">{t('reconciliation.tab_items')}</EuiTab>
        </EuiTabs>
      </EuiPageTemplate.Header>
      <EuiPageTemplate.Section>
        {tab === 'items' ? <ItemsTab user={user} /> : <PartiteTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
