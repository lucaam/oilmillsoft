import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiLink,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { formatDateTime, formatEuro } from '../../lib/format'
import { RECEIPT_COLORS, STATUS_COLORS, einvoiceLabel, formatDay, itemText, statusText, trimDecimal } from './einvoicingApi'

// The read-only parts of the e-invoice's flyout (EInvoiceFlyout): the checks, the lines, the VAT
// summary, the transmissions and the SdI receipts, the linked documents. Amounts are the API's
// decimal strings, formatted with lib/format.js.

const rateText = (line) => (line.vat_nature ? `${trimDecimal(line.vat_rate)}% · ${line.vat_nature}` : `${trimDecimal(line.vat_rate)}%`)

// The refusals and the warnings the generation (or the new sending) gives now: `checks` of the
// detail ({errors, warnings, schema_version}); `einvoice-checks-errors`, `einvoice-checks-warnings`,
// `einvoice-checks-ok`.
export function ChecksCallout({ checks, einvoice = null }) {
  const { t } = useTranslation()
  if (!checks) return null
  const errors = checks.errors ?? []
  const warnings = checks.warnings ?? []
  return (
    <>
      {errors.length > 0 && (
        <EuiCallOut color="danger" iconType="error" size="s" title={t('einvoicing.checks.errors_title', { count: errors.length })} data-test-subj="einvoice-checks-errors">
          <ul>{errors.map((item, index) => <li key={`${item.code}-${index}`} data-test-subj={`einvoice-check-${item.code}`}>{itemText(item, einvoice)}</li>)}</ul>
        </EuiCallOut>
      )}
      {errors.length > 0 && warnings.length > 0 && <EuiSpacer size="s" />}
      {warnings.length > 0 && (
        <EuiCallOut color="warning" iconType="warning" size="s" title={t('einvoicing.checks.warnings_title', { count: warnings.length })} data-test-subj="einvoice-checks-warnings">
          <ul>{warnings.map((item, index) => <li key={`${item.code}-${index}`} data-test-subj={`einvoice-check-${item.code}`}>{itemText(item, einvoice)}</li>)}</ul>
        </EuiCallOut>
      )}
      {errors.length === 0 && warnings.length === 0 && (
        <EuiCallOut color="success" iconType="check" size="s" title={t('einvoicing.checks.ok', { schema: checks.schema_version ?? '—' })} data-test-subj="einvoice-checks-ok" />
      )}
    </>
  )
}

// The warnings of the last write (creation, change, generation, a receipt): `einvoice-warnings`;
// `einvoice` names the partita of a warning by its queue number (invoice_late's ticket_id)
export function WarningsCallout({ warnings, onDismiss, einvoice = null }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <EuiCallOut color="warning" iconType="warning" size="s" title={t('einvoicing.detail.warnings_title')} data-test-subj="einvoice-warnings"
      onDismiss={onDismiss}>
      <ul>{warnings.map((item, index) => <li key={`${item.code}-${index}`} data-test-subj={`einvoice-warning-${item.code}`}>{itemText(item, einvoice)}</li>)}</ul>
    </EuiCallOut>
  )
}

// The lines (`einvoice-lines`, rows `einvoice-line-row-<n>`): a draft's descriptions are
// editable here (`einvoice-line-description-<n>`) except the stamp duty's, through
// `descriptions` / `onDescription(lineNumber, text)`; `withoutDdt`, the numbers of the lines of
// goods a deferred invoice (TD24) bills without their DDT (deferred_requires_ddt, wave G), each
// marked `einvoice-line-ddt-missing-<n>`.
export function LinesTable({ einvoice, descriptions, onDescription, editable, withoutDdt = null }) {
  const { t } = useTranslation()
  const items = useMemo(() => einvoice.lines ?? [], [einvoice.lines])
  const columns = [
    { field: 'line_number', name: '#', width: '40px' },
    {
      field: 'description',
      name: t('einvoicing.lines.description'),
      render: (description, line) => {
        const ddtMissing = withoutDdt?.has(line.line_number) ? (
          <EuiBadge color="danger" data-test-subj={`einvoice-line-ddt-missing-${line.line_number}`}>{t('einvoicing.lines.ddt_missing')}</EuiBadge>
        ) : null
        if (editable && line.kind !== 'stamp_duty') {
          return (
            <div>
              <EuiFieldText compressed fullWidth maxLength={1000} value={descriptions[line.line_number] ?? description}
                aria-label={t('einvoicing.lines.description')}
                onChange={(event) => onDescription(line.line_number, event.target.value)} data-test-subj={`einvoice-line-description-${line.line_number}`} />
              {ddtMissing}
            </div>
          )
        }
        return (
          <span>
            {description}
            {line.settled_in_oil && <> <EuiBadge color="accent">{t('einvoicing.lines.settled_in_oil')}</EuiBadge></>}
            {ddtMissing && <> {ddtMissing}</>}
          </span>
        )
      },
    },
    {
      field: 'quantity',
      name: t('einvoicing.lines.quantity'),
      render: (quantity, line) => (quantity ? `${trimDecimal(quantity)} ${line.unit_of_measure || ''}`.trim() : '—'),
    },
    { field: 'unit_price', name: t('einvoicing.lines.price_net'), align: 'right', render: (value) => (value ? formatEuro(value, { maximumFractionDigits: 8 }) : '—') },
    { field: 'total_price', name: t('einvoicing.lines.total_net'), align: 'right', render: (value) => formatEuro(value) },
    { name: t('einvoicing.lines.vat_rate'), render: (line) => rateText(line) },
    { field: 'amount_gross', name: t('einvoicing.lines.total_gross'), align: 'right', render: (value) => (value ? formatEuro(value) : '—') },
  ]
  return (
    <EuiBasicTable
      items={items}
      columns={columns}
      rowProps={(line) => ({ 'data-test-subj': `einvoice-line-row-${line.line_number}` })}
      noItemsMessage={t('einvoicing.lines.none')}
      data-test-subj="einvoice-lines"
    />
  )
}

// The VAT summary (DatiRiepilogo, `einvoice-summary`) and the stamp duty
export function SummaryTable({ einvoice }) {
  const { t } = useTranslation()
  const items = useMemo(() => (einvoice.summary ?? []).map((row, index) => ({ ...row, key: `${row.vat_rate}-${row.nature}-${index}` })), [einvoice.summary])
  const columns = [
    { name: t('einvoicing.lines.vat_rate'), render: (row) => (row.nature ? `${trimDecimal(row.vat_rate)}% · ${row.nature}` : `${trimDecimal(row.vat_rate)}%`) },
    { field: 'taxable', name: t('einvoicing.columns.taxable'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'vat', name: t('einvoicing.columns.vat'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'gross', name: t('einvoicing.lines.total_gross'), align: 'right', render: (value) => formatEuro(value) },
  ]
  return (
    <>
      <EuiBasicTable items={items} itemId="key" columns={columns} data-test-subj="einvoice-summary" />
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="m" wrap responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiText size="s"><p data-test-subj="einvoice-total">{t('einvoicing.detail.totals', {
            taxable: formatEuro(einvoice.taxable_amount), vat: formatEuro(einvoice.vat_amount), total: formatEuro(einvoice.total_amount),
          })}</p></EuiText>
        </EuiFlexItem>
        {einvoice.stamp_duty?.virtual && (
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow" data-test-subj="einvoice-stamp-duty">{t('einvoicing.detail.stamp_duty', { amount: formatEuro(einvoice.stamp_duty.amount) })}</EuiBadge>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    </>
  )
}

// The files made for the SdI (`einvoice-transmissions`), each downloadable
// (`einvoice-transmission-download-<id>`): after a rejection the earlier ones stay
export function TransmissionsTable({ einvoice, onDownload, busy }) {
  const { t } = useTranslation()
  const items = useMemo(() => einvoice.transmissions ?? [], [einvoice.transmissions])
  if (!items.length) return null
  const columns = [
    {
      field: 'file_name',
      name: t('einvoicing.transmissions.file'),
      render: (name, row) => <>{name}{row.current && <> <EuiBadge color="primary">{t('einvoicing.transmissions.current')}</EuiBadge></>}</>,
    },
    { field: 'schema_version', name: t('einvoicing.transmissions.schema'), render: (schema, row) => `${schema} · ${row.spec_version}` },
    { field: 'generated_at', name: t('einvoicing.transmissions.generated'), render: (value, row) => `${formatDateTime(value)}${row.generated_by ? ` · ${row.generated_by}` : ''}` },
    { field: 'sent_at', name: t('einvoicing.transmissions.sent'), render: (value) => formatDateTime(value) },
    { field: 'sdi_id', name: t('einvoicing.columns.sdi_id'), render: (value) => value || '—' },
    {
      name: t('einvoicing.columns.actions'),
      render: (row) => (
        <EuiButtonEmpty size="xs" iconType="download" isLoading={busy === `transmission:${row.id}`} onClick={() => onDownload(row)}
          data-test-subj={`einvoice-transmission-download-${row.id}`}>
          {t('einvoicing.detail.download_xml')}
        </EuiButtonEmpty>
      ),
    },
  ]
  return (
    <>
      <EuiTitle size="xxs"><h3>{t('einvoicing.transmissions.title')}</h3></EuiTitle>
      <EuiBasicTable items={items} columns={columns} rowProps={(row) => ({ 'data-test-subj': `einvoice-transmission-${row.id}` })} data-test-subj="einvoice-transmissions" />
    </>
  )
}

// The SdI receipts imported (`einvoice-receipts`, rows `einvoice-receipt-<id>`): RC, MC, NS with
// the errors of a rejection (code, description, suggestion), each file downloadable
export function ReceiptsTable({ einvoice, onDownload, busy }) {
  const { t } = useTranslation()
  const items = useMemo(() => einvoice.receipts ?? [], [einvoice.receipts])
  if (!items.length) return null
  const columns = [
    {
      field: 'kind',
      name: t('einvoicing.receipts.kind'),
      render: (kind) => <EuiBadge color={RECEIPT_COLORS[kind] ?? 'default'} data-test-subj="einvoice-receipt-kind">{t(`einvoicing.receipt_kinds.${kind}`, { defaultValue: kind })}</EuiBadge>,
    },
    { field: 'sdi_id', name: t('einvoicing.columns.sdi_id'), render: (value) => value || '—' },
    { field: 'received_at', name: t('einvoicing.receipts.received'), render: (value) => formatDateTime(value) },
    { field: 'imported_at', name: t('einvoicing.receipts.imported'), render: (value, row) => `${formatDateTime(value)}${row.imported_by ? ` · ${row.imported_by}` : ''}` },
    {
      field: 'errors',
      name: t('einvoicing.receipts.errors'),
      render: (errors) => (errors?.length ? (
        <ul data-test-subj="einvoice-receipt-errors">
          {errors.map((error, index) => (
            <li key={`${error.code}-${index}`}>
              <strong>{error.code}</strong> {error.description}
              {error.suggestion && <EuiText size="xs" color="subdued">{error.suggestion}</EuiText>}
            </li>
          ))}
        </ul>
      ) : '—'),
    },
    {
      name: t('einvoicing.columns.actions'),
      render: (row) => (row.file_id ? (
        <EuiButtonEmpty size="xs" iconType="download" isLoading={busy === `receipt:${row.id}`} onClick={() => onDownload(row)}
          data-test-subj={`einvoice-receipt-download-${row.id}`}>
          {t('einvoicing.receipts.download')}
        </EuiButtonEmpty>
      ) : null),
    },
  ]
  return (
    <>
      <EuiTitle size="xxs"><h3>{t('einvoicing.receipts.title')}</h3></EuiTitle>
      <EuiBasicTable items={items} columns={columns} rowProps={(row) => ({ 'data-test-subj': `einvoice-receipt-${row.id}` })} data-test-subj="einvoice-receipts" />
    </>
  )
}

// The documents it is tied to (`einvoice-links`): the FiscalDocument, the invoice a credit note
// corrects, its credit notes, the invoice it replaces after a discard and its replacements; each
// e-invoice opens with onOpen(id)
export function LinksList({ einvoice, onOpen }) {
  const { t } = useTranslation()
  const link = (ref, subj) => (ref ? (
    <EuiLink onClick={() => onOpen(ref.id)} data-test-subj={subj}>
      {`${ref.document_type} ${einvoiceLabel(ref)}`} · {statusText(ref.status)}
    </EuiLink>
  ) : null)
  const rows = []
  if (einvoice.fiscal_document) {
    const document = einvoice.fiscal_document
    rows.push(
      <li key="fiscal" data-test-subj="einvoice-fiscal-document">
        {t('einvoicing.links.fiscal_document', { number: document.number, date: formatDay(document.issued_on), amount: formatEuro(document.amount) })}{' '}
        <EuiBadge color={document.voided ? 'default' : document.certifies ? 'success' : 'warning'}>
          {document.voided ? t('einvoicing.links.voided') : document.certifies ? t('einvoicing.links.certifies') : t('einvoicing.links.not_certifying')}
        </EuiBadge>
      </li>,
    )
  }
  if (einvoice.corrects) rows.push(<li key="corrects">{t('einvoicing.links.corrects')} {link(einvoice.corrects, 'einvoice-link-corrects')}</li>)
  for (const note of einvoice.credit_notes ?? []) rows.push(<li key={`note-${note.id}`}>{t('einvoicing.links.credit_note')} {link(note, `einvoice-link-credit-note-${note.id}`)}</li>)
  if (einvoice.replaces) rows.push(<li key="replaces">{t('einvoicing.links.replaces')} {link(einvoice.replaces, 'einvoice-link-replaces')}</li>)
  for (const row of einvoice.replaced_by ?? []) rows.push(<li key={`by-${row.id}`}>{t('einvoicing.links.replaced_by')} {link(row, `einvoice-link-replaced-by-${row.id}`)}</li>)
  if (!rows.length) return null
  return (
    <>
      <EuiTitle size="xxs"><h3>{t('einvoicing.links.title')}</h3></EuiTitle>
      <EuiText size="s"><ul data-test-subj="einvoice-links">{rows}</ul></EuiText>
    </>
  )
}

// The status badge of an e-invoice
export function StatusBadge({ status }) {
  return <EuiBadge color={STATUS_COLORS[status] ?? 'default'} data-test-subj="einvoice-status">{statusText(status)}</EuiBadge>
}
