import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiComboBox,
  EuiFieldSearch,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useDialog from '../../hooks/useDialog'
import OtherDocumentFields, { otherDocumentError } from './OtherDocumentFields'
import VoidModal from './VoidModal'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import { DOCUMENT_KINDS, errorText, loadAccount, newIdempotencyKey, parseAmount, useSubmissionKeys } from './creditsApi'

// The fiscal documents (docs/specs/amministrazione-sian-pacchetti.md §5.5, tab
// `credits-tab-documents` of CreditsPage): the table `fiscal-table` (rows `fiscal-row-<id>`),
// a new document in the flyout `fiscal-new` (kind, number, RT serial, date, amount, customer and
// its links to the customer's open credits, `fiscal-link-credit`), the void `fiscal-void`
// (ADMINS, with a reason). Documents never change: a mistake is voided and issued again.
// Review of wave E (amministrazione-revisione-ondata-e.md): an "other" document has its subtype
// and a note (C3), one of subtype "other" waits for an administrator's confirmation
// (`fiscal-confirm`, filter `fiscal-filter-to-confirm`); a void says why, with the corrective
// document of a fiscal cancellation (C4, VoidModal).
// Wave G (WG-F): an e-invoice of the SdI (`source: sdi`, badge `fiscal-badge-sdi`) is never voided
// here (409 einvoice_credit_note_required): its row leads to the e-invoices
// (`fiscal-einvoice-credit-note`), where an administrator issues the credit note (TD04). A credit
// note, a self-invoice, an RT void or return certify nothing: linking them is refused with
// document_not_linkable (its text in credits.errors).
// The list says it itself (wave G, fix round): `linkable` (false: badge `fiscal-badge-not-linkable`),
// `einvoice_id` (the e-invoice the document is: `fiscal-einvoice-open`, and the credit note opens
// on it; its partite are those it bills, never linked or unlinked here: 409
// einvoice_links_immutable), the cash register's kind (`fiscal-badge-rt-void`, `-return`) and the
// amounts by payment (`fiscal-amount-split`: cash, electronic, not collected).
const PAGE_SIZE = 25
const SPLIT_FIELDS = Object.freeze([['amount_cash', 'cash'], ['amount_electronic', 'electronic'], ['amount_not_collected', 'not_collected']])

function NewDocumentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [kind, setKind] = useState('invoice')
  const [number, setNumber] = useState('')
  const [rtSerial, setRtSerial] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [amount, setAmount] = useState('')
  const [otherKind, setOtherKind] = useState('')
  const [notes, setNotes] = useState('')
  const [customerOptions, setCustomerOptions] = useState([])
  const [customer, setCustomer] = useState([])
  const [credits, setCredits] = useState([])
  const [links, setLinks] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  const searchCustomers = async (term) => {
    if (!term || term.length < 2) return
    try {
      const page = await apiFetch(`/customers/?search=${encodeURIComponent(term)}&page_size=20`)
      setCustomerOptions((page.results ?? page).map((item) => ({ label: `${item.customer_number} · ${item.full_name}`, value: item.id })))
    } catch {
      setCustomerOptions([])
    }
  }

  useEffect(() => {
    setLinks({})
    setCredits([])
    if (!customer.length) return undefined
    let cancelled = false
    loadAccount(customer[0].value)
      .then((account) => !cancelled && setCredits(account.credits.filter((credit) => credit.status !== 'cancelled')))
      .catch(() => {})
    return () => { cancelled = true }
  }, [customer])

  const save = async () => {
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
          ...(customer.length ? { customer_id: customer[0].value } : {}),
          credits: linkBody,
        },
      })
      keyRef.current = null
      addToast({ title: t('credits.fiscal.saved'), color: 'success' })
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
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="fiscal-new-title" data-test-subj="fiscal-new">
      <EuiFlyoutHeader hasBorder><EuiTitle size="s"><h2 id="fiscal-new-title">{t('credits.fiscal.new_title')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.fiscal.kind')}>
              <EuiSelect options={DOCUMENT_KINDS.map((value) => ({ value, text: t(`credits.document_kinds.${value}`) }))} value={kind}
                onChange={(event) => setKind(event.target.value)} data-test-subj="fiscal-kind" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_number')}>
              <EuiFieldText value={number} maxLength={40} onChange={(event) => setNumber(event.target.value)} data-test-subj="fiscal-number" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_rt')}>
              <EuiFieldText value={rtSerial} maxLength={20} onChange={(event) => setRtSerial(event.target.value)} data-test-subj="fiscal-rt" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        {kind === 'other' && (
          <OtherDocumentFields otherKind={otherKind} notes={notes} testSubj="fiscal"
            onChange={(change) => { if ('otherKind' in change) setOtherKind(change.otherKind); if ('notes' in change) setNotes(change.notes) }} />
        )}
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_date')}>
              <EuiFieldText type="date" value={issuedOn} max={millToday()} onChange={(event) => setIssuedOn(event.target.value)} data-test-subj="fiscal-date" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_amount')}>
              <EuiFieldText value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} append="€" data-test-subj="fiscal-amount" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFormRow label={t('credits.fiscal.customer')} fullWidth>
          <EuiComboBox
            fullWidth
            async
            singleSelection={{ asPlainText: true }}
            options={customerOptions}
            selectedOptions={customer}
            onSearchChange={searchCustomers}
            onChange={setCustomer}
            data-test-subj="fiscal-customer"
          />
        </EuiFormRow>
        {credits.length > 0 && (
          <div data-test-subj="fiscal-link-credit">
            <EuiSpacer size="s" />
            <EuiTitle size="xxs"><h3>{t('credits.fiscal.links')}</h3></EuiTitle>
            {credits.map((credit) => (
              <EuiFormRow
                key={credit.id}
                display="columnCompressed"
                label={t('credits.fiscal.link_row', { number: credit.queue_number, amount: formatEuro(credit.amount_due) })}
              >
                <EuiFieldText compressed inputMode="decimal" value={links[credit.id] ?? ''}
                  onChange={(event) => setLinks((previous) => ({ ...previous, [credit.id]: event.target.value }))}
                  data-test-subj={`fiscal-link-credit-${credit.id}`} />
              </EuiFormRow>
            ))}
          </div>
        )}
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="fiscal-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj="fiscal-cancel">{t('credits.cancel')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={save} data-test-subj="fiscal-save">{t('credits.fiscal.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

export default function FiscalDocumentsTab({ user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { addToast } = useNotificationContext()
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [kind, setKind] = useState('')
  const [unlinked, setUnlinked] = useState(false)
  const [toConfirm, setToConfirm] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const submissions = useSubmissionKeys()
  const { confirm, dialog } = useDialog()

  const load = useCallback(async () => {
    setLoading(true)
    const query = new URLSearchParams({ page: String(page + 1), page_size: String(PAGE_SIZE) })
    if (kind) query.set('kind', kind)
    if (unlinked) query.set('unlinked', '1')
    if (toConfirm) query.set('to_confirm', '1')
    if (search.trim()) query.set('q', search.trim())
    try {
      const data = await apiFetch(`/fiscal-documents/?${query}`)
      setRows(data.results)
      setCount(data.count)
      setError('')
    } catch (err) {
      setError(errorText(err, 'credits.fiscal.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [page, kind, unlinked, toConfirm, search])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['payment.', 'credit.', 'reconciliation.'], () => load()), [load])

  const voidDocument = async (fields) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${voiding.id}/void/`, {
        method: 'POST', body: fields, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'credits.fiscal.void_failed'))
    }
    addToast({ title: t('credits.fiscal.voided'), color: 'success' })
    setVoiding(null)
    load()
  }

  // C3: an "other" document of subtype "other" certifies only once an administrator confirms it
  const confirmDocument = async (row) => {
    const ok = await confirm(t('credits.fiscal.confirm_text'), { title: t('credits.fiscal.confirm_title', { number: row.number }) })
    if (!ok) return
    try {
      await submissions.send(`confirm:${row.id}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${row.id}/confirm/`, {
        method: 'POST', idempotencyKey,
      }))
      addToast({ title: t('credits.fiscal.confirmed_toast'), color: 'success' })
      load()
    } catch (err) {
      addToast({ title: errorText(err, 'credits.fiscal.confirm_failed'), color: 'danger' })
    }
  }

  const columns = [
    { field: 'kind', name: t('credits.fiscal.kind'), render: (value, row) => (
      <>
        {t(`credits.document_kinds.${value}`)}{row.other_kind ? ` · ${t(`credits.other_kinds.${row.other_kind}`)}` : ''}
        {row.source === 'sdi' && <> <EuiBadge color="primary" data-test-subj="fiscal-badge-sdi">{t('credits.fiscal.sdi_badge')}</EuiBadge></>}
        {['void', 'return'].includes(row.rt_document_kind) && (
          <> <EuiBadge color="hollow" data-test-subj={`fiscal-badge-rt-${row.rt_document_kind}`}>{t(`einvoicing.rt.kinds.${row.rt_document_kind}`)}</EuiBadge></>
        )}
        {row.linkable === false && (
          <> <EuiBadge color="default" title={t('credits.errors.document_not_linkable')} data-test-subj="fiscal-badge-not-linkable">{t('credits.fiscal.not_linkable')}</EuiBadge></>
        )}
        {row.einvoice_id && (
          <EuiText size="xs">
            <EInvoiceLink id={row.einvoice_id} data-test-subj="fiscal-einvoice-open">{t('credits.fiscal.open_einvoice')}</EInvoiceLink>
          </EuiText>
        )}
      </>
    ) },
    { field: 'number', name: t('credits.payment.document_number'), render: (value, row) => `${value}${row.rt_serial ? ` (${row.rt_serial})` : ''}` },
    { field: 'issued_on', name: t('credits.payment.document_date') },
    { field: 'amount', name: t('credits.columns.amount'), render: (value, row) => {
      // the cash register's split by payment (decimal strings, or null when not recorded)
      const split = SPLIT_FIELDS.filter(([field]) => row[field] !== null && row[field] !== undefined)
      return (
        <>
          {formatEuro(value)}
          {split.length > 0 && (
            <EuiText size="xs" color="subdued" data-test-subj="fiscal-amount-split">
              {split.map(([field, key]) => t(`credits.fiscal.split.${key}`, { amount: formatEuro(row[field]) })).join(' · ')}
            </EuiText>
          )}
        </>
      )
    } },
    { field: 'customer', name: t('credits.columns.customer'), render: (value) => (value ? `${value.customer_number} · ${value.full_name}` : '—') },
    { field: 'paid_amount', name: t('credits.fiscal.paid'), render: (value) => formatEuro(value) },
    { field: 'linked_amount', name: t('credits.fiscal.linked'), render: (value) => formatEuro(value) },
    { field: 'voided', name: t('credits.columns.status'), render: (voided, row) => {
      if (voided) {
        // C4: why it was voided, with the corrective document of a fiscal cancellation
        const why = row.void_kind === 'fiscal_cancellation'
          ? t('credits.void.badge_fiscal', { number: row.corrective_number, date: row.corrective_date })
          : row.void_kind ? t('credits.void.badge_entry') : ''
        return <EuiBadge color="default" title={[why, row.void_reason].filter(Boolean).join(' · ')} data-test-subj="fiscal-badge-voided">
          {t('credits.voided')}{why ? ` · ${why}` : ''}
        </EuiBadge>
      }
      if (row.needs_confirmation && !row.confirmed_at) {
        return <EuiBadge color="warning" data-test-subj="fiscal-badge-to-confirm">{t('credits.fiscal.to_confirm')}</EuiBadge>
      }
      return <EuiBadge color="success">{row.needs_confirmation ? t('credits.fiscal.confirmed') : t('credits.fiscal.active')}</EuiBadge>
    } },
    ...(can(user, 'fiscal_documents.confirm') ? [{
      name: t('credits.fiscal.confirm'),
      render: (row) => (!row.voided && row.needs_confirmation && !row.confirmed_at ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" onClick={() => confirmDocument(row)} data-test-subj="fiscal-confirm">{t('credits.fiscal.confirm')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    }] : []),
    ...(can(user, 'fiscal_documents.void') ? [{
      name: t('credits.columns.actions'),
      render: (row) => {
        if (row.voided) return null
        // an e-invoice is voided by its credit note (TD04), issued from the e-invoices
        if (row.source === 'sdi') {
          return (
            <EuiButtonEmpty size="xs" iconType="popout" title={t('credits.fiscal.sdi_void_help')}
              onClick={() => navigate(row.einvoice_id ? `/einvoices?tab=issued&einvoice=${row.einvoice_id}` : '/einvoices?tab=issued')}
              data-test-subj="fiscal-einvoice-credit-note">
              {t('credits.fiscal.sdi_credit_note')}
            </EuiButtonEmpty>
          )
        }
        return (
          <OnlineOnly showReason={false}>
            <EuiButtonEmpty size="xs" color="danger" onClick={() => setVoiding(row)} data-test-subj="fiscal-void">{t('credits.fiscal.void')}</EuiButtonEmpty>
          </OnlineOnly>
        )
      },
    }] : []),
  ]

  return (
    <div data-test-subj="fiscal-documents">
      <EuiFlexGroup gutterSize="m" alignItems="center" wrap>
        <EuiFlexItem grow={false}>
          <EuiSelect
            compressed
            options={[{ value: '', text: t('credits.fiscal.all_kinds') }, ...DOCUMENT_KINDS.map((value) => ({ value, text: t(`credits.document_kinds.${value}`) }))]}
            value={kind}
            onChange={(event) => { setKind(event.target.value); setPage(0) }}
            data-test-subj="fiscal-filter-kind"
          />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('credits.fiscal.unlinked')} checked={unlinked} onChange={(event) => { setUnlinked(event.target.checked); setPage(0) }} data-test-subj="fiscal-filter-unlinked" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('credits.fiscal.filter_to_confirm')} checked={toConfirm} onChange={(event) => { setToConfirm(event.target.checked); setPage(0) }} data-test-subj="fiscal-filter-to-confirm" />
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFieldSearch compressed placeholder={t('credits.fiscal.search')} value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} data-test-subj="fiscal-filter-search" />
        </EuiFlexItem>
        {can(user, 'fiscal_documents.write') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="plusInCircle" onClick={() => setCreating(true)} data-test-subj="fiscal-new-open">{t('credits.fiscal.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && <EuiCallOut color="danger" title={error} data-test-subj="fiscal-load-error" />}
      <EuiBasicTable
        items={rows}
        columns={columns}
        loading={loading}
        rowProps={(row) => ({ 'data-test-subj': `fiscal-row-${row.id}` })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: count, showPerPageOptions: false }}
        onChange={({ page: next }) => next && setPage(next.index)}
        noItemsMessage={<EuiText size="s"><p>{t('credits.fiscal.empty')}</p></EuiText>}
        data-test-subj="fiscal-table"
      />
      {creating && <NewDocumentFlyout onClose={() => setCreating(false)} onSaved={load} />}
      {voiding && (
        <VoidModal
          title={t('credits.fiscal.void_title', { number: voiding.number })}
          description={t('credits.fiscal.void_help')}
          confirmText={t('credits.fiscal.void')}
          minDate={voiding.issued_on}
          testSubj="fiscal-void"
          onConfirm={voidDocument}
          onCancel={() => setVoiding(null)}
        />
      )}
      {dialog}
    </div>
  )
}
