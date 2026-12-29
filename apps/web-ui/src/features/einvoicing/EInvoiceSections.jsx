import { useTranslation } from 'react-i18next'
import { Alert, Anchor, Box, Button, Group, List, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { IconAlertTriangle, IconCircleCheck, IconDownload } from '@tabler/icons-react'
import { formatDateTime, formatEuro } from '../../lib/format'
import { ErrorAlert, StatusBadge as Badge } from '../../ui'
import { RECEIPT_TONES, STATUS_TONES, einvoiceLabel, formatDay, itemText, statusText, trimDecimal } from './einvoicingApi'

// The read-only parts of the e-invoice's drawer: the checks, the lines, the VAT summary, the
// transmissions and the SdI receipts, the linked documents.

const rateText = (line) => (line.vat_nature ? `${trimDecimal(line.vat_rate)}% · ${line.vat_nature}` : `${trimDecimal(line.vat_rate)}%`)

function SectionTitle({ children }) {
  return <Title order={4} size="h6">{children}</Title>
}

// A small table of a section: it scrolls sideways inside the drawer rather than squeezing.
function SectionTable({ head, rows, testSubj, empty }) {
  return (
    <Table.ScrollContainer minWidth={560} type="native">
      <Table verticalSpacing={6} fz="sm" tabularNums data-test-subj={testSubj}>
        <Table.Thead>
          <Table.Tr>{head.map(([label, align], index) => <Table.Th key={index} ta={align}>{label}</Table.Th>)}</Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.length > 0 ? rows : (
            <Table.Tr><Table.Td colSpan={head.length}><Text size="sm" c="dimmed">{empty}</Text></Table.Td></Table.Tr>
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

function ItemsList({ items, einvoice, itemSubj }) {
  return (
    <List size="sm" spacing={2}>
      {items.map((item, index) => <List.Item key={`${item.code}-${index}`} data-test-subj={`${itemSubj}-${item.code}`}>{itemText(item, einvoice)}</List.Item>)}
    </List>
  )
}

// warnings the office has to read before going on: they stay until closed
function WarningsAlert({ title, items, einvoice, testSubj, itemSubj, onClose }) {
  return (
    <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={title} withCloseButton={Boolean(onClose)} onClose={onClose}
      data-test-subj={testSubj}>
      <ItemsList items={items} einvoice={einvoice} itemSubj={itemSubj} />
    </Alert>
  )
}

// What the generation (or a new sending) would refuse or warn now: `checks` of the detail.
export function ChecksCallout({ checks, einvoice = null }) {
  const { t } = useTranslation()
  if (!checks) return null
  const errors = checks.errors ?? []
  const warnings = checks.warnings ?? []
  if (errors.length === 0 && warnings.length === 0) {
    return (
      <Group gap={6} c="green.8" data-test-subj="einvoice-checks-ok">
        <IconCircleCheck size={18} aria-hidden />
        <Text size="sm">{t('einvoicing.checks.ok', { schema: checks.schema_version ?? '—' })}</Text>
      </Group>
    )
  }
  return (
    <Stack gap="xs">
      {errors.length > 0 && (
        <ErrorAlert error={t('einvoicing.checks.errors_title', { count: errors.length })} data-test-subj="einvoice-checks-errors">
          <ItemsList items={errors} einvoice={einvoice} itemSubj="einvoice-check" />
        </ErrorAlert>
      )}
      {warnings.length > 0 && (
        <WarningsAlert title={t('einvoicing.checks.warnings_title', { count: warnings.length })} items={warnings} einvoice={einvoice}
          testSubj="einvoice-checks-warnings" itemSubj="einvoice-check" />
      )}
    </Stack>
  )
}

// The warnings of the last write (creation, change, generation, a receipt).
export function WarningsCallout({ warnings, onDismiss, einvoice = null }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <WarningsAlert title={t('einvoicing.detail.warnings_title')} items={warnings} einvoice={einvoice} testSubj="einvoice-warnings"
      itemSubj="einvoice-warning" onClose={onDismiss} />
  )
}

// The lines: a draft's descriptions are editable here except the stamp duty's; `withoutDdt`, the
// numbers of the lines of goods a deferred invoice (TD24) bills without their DDT.
export function LinesTable({ einvoice, descriptions, onDescription, editable, withoutDdt = null }) {
  const { t } = useTranslation()
  const rows = (einvoice.lines ?? []).map((line) => {
    const ddtMissing = withoutDdt?.has(line.line_number) ? (
      <Badge tone="danger" size="sm" data-test-subj={`einvoice-line-ddt-missing-${line.line_number}`}>{t('einvoicing.lines.ddt_missing')}</Badge>
    ) : null
    const description = editable && line.kind !== 'stamp_duty' ? (
      <Stack gap={4}>
        <TextInput size="xs" maxLength={1000} value={descriptions[line.line_number] ?? line.description} aria-label={t('einvoicing.lines.description')}
          onChange={(event) => onDescription(line.line_number, event.currentTarget.value)} data-test-subj={`einvoice-line-description-${line.line_number}`} />
        {ddtMissing}
      </Stack>
    ) : (
      <Group gap={6} wrap="wrap">
        <span>{line.description}</span>
        {line.settled_in_oil && <Badge tone="secondary" size="sm">{t('einvoicing.lines.settled_in_oil')}</Badge>}
        {ddtMissing}
      </Group>
    )
    return (
      <Table.Tr key={line.id ?? line.line_number} data-test-subj={`einvoice-line-row-${line.line_number}`}>
        <Table.Td>{line.line_number}</Table.Td>
        <Table.Td miw={220}>{description}</Table.Td>
        <Table.Td>{line.quantity ? `${trimDecimal(line.quantity)} ${line.unit_of_measure || ''}`.trim() : '—'}</Table.Td>
        <Table.Td ta="right">{line.unit_price ? formatEuro(line.unit_price, { maximumFractionDigits: 8 }) : '—'}</Table.Td>
        <Table.Td ta="right">{formatEuro(line.total_price)}</Table.Td>
        <Table.Td>{rateText(line)}</Table.Td>
        <Table.Td ta="right">{line.amount_gross ? formatEuro(line.amount_gross) : '—'}</Table.Td>
      </Table.Tr>
    )
  })
  return (
    <SectionTable
      testSubj="einvoice-lines"
      empty={t('einvoicing.lines.none')}
      head={[['#'], [t('einvoicing.lines.description')], [t('einvoicing.lines.quantity')], [t('einvoicing.lines.price_net'), 'right'],
        [t('einvoicing.lines.total_net'), 'right'], [t('einvoicing.lines.vat_rate')], [t('einvoicing.lines.total_gross'), 'right']]}
      rows={rows}
    />
  )
}

// The VAT summary (DatiRiepilogo) and the stamp duty
export function SummaryTable({ einvoice }) {
  const { t } = useTranslation()
  const rows = (einvoice.summary ?? []).map((row, index) => (
    <Table.Tr key={`${row.vat_rate}-${row.nature}-${index}`}>
      <Table.Td>{row.nature ? `${trimDecimal(row.vat_rate)}% · ${row.nature}` : `${trimDecimal(row.vat_rate)}%`}</Table.Td>
      <Table.Td ta="right">{formatEuro(row.taxable)}</Table.Td>
      <Table.Td ta="right">{formatEuro(row.vat)}</Table.Td>
      <Table.Td ta="right">{formatEuro(row.gross)}</Table.Td>
    </Table.Tr>
  ))
  return (
    <Stack gap="xs">
      <SectionTable
        testSubj="einvoice-summary"
        empty="—"
        head={[[t('einvoicing.lines.vat_rate')], [t('einvoicing.columns.taxable'), 'right'], [t('einvoicing.columns.vat'), 'right'], [t('einvoicing.lines.total_gross'), 'right']]}
        rows={rows}
      />
      <Group gap="md" wrap="wrap">
        <Text size="sm" fw={600} data-test-subj="einvoice-total">
          {t('einvoicing.detail.totals', { taxable: formatEuro(einvoice.taxable_amount), vat: formatEuro(einvoice.vat_amount), total: formatEuro(einvoice.total_amount) })}
        </Text>
        {einvoice.stamp_duty?.virtual && (
          <Badge tone="neutral" variant="outline" data-test-subj="einvoice-stamp-duty">{t('einvoicing.detail.stamp_duty', { amount: formatEuro(einvoice.stamp_duty.amount) })}</Badge>
        )}
      </Group>
    </Stack>
  )
}

function DownloadButton({ busy, onClick, label, testSubj }) {
  return (
    <Button variant="subtle" size="compact-sm" leftSection={<IconDownload size={14} />} loading={busy} onClick={onClick} data-test-subj={testSubj}>
      {label}
    </Button>
  )
}

// The files made for the SdI, each downloadable: after a rejection the earlier ones stay
export function TransmissionsTable({ einvoice, onDownload, busy }) {
  const { t } = useTranslation()
  const items = einvoice.transmissions ?? []
  if (!items.length) return null
  const rows = items.map((row) => (
    <Table.Tr key={row.id} data-test-subj={`einvoice-transmission-${row.id}`}>
      <Table.Td>
        <Group gap={6} wrap="nowrap">{row.file_name}{row.current && <Badge tone="info" size="sm">{t('einvoicing.transmissions.current')}</Badge>}</Group>
      </Table.Td>
      <Table.Td>{`${row.schema_version} · ${row.spec_version}`}</Table.Td>
      <Table.Td>{`${formatDateTime(row.generated_at)}${row.generated_by ? ` · ${row.generated_by}` : ''}`}</Table.Td>
      <Table.Td>{formatDateTime(row.sent_at)}</Table.Td>
      <Table.Td>{row.sdi_id || '—'}</Table.Td>
      <Table.Td>
        <DownloadButton busy={busy === `transmission:${row.id}`} onClick={() => onDownload(row)} label={t('einvoicing.detail.download_xml')}
          testSubj={`einvoice-transmission-download-${row.id}`} />
      </Table.Td>
    </Table.Tr>
  ))
  return (
    <Stack gap="xs">
      <SectionTitle>{t('einvoicing.transmissions.title')}</SectionTitle>
      <SectionTable
        testSubj="einvoice-transmissions"
        head={[[t('einvoicing.transmissions.file')], [t('einvoicing.transmissions.schema')], [t('einvoicing.transmissions.generated')],
          [t('einvoicing.transmissions.sent')], [t('einvoicing.columns.sdi_id')], [t('einvoicing.columns.actions')]]}
        rows={rows}
      />
    </Stack>
  )
}

// The SdI receipts imported: RC, MC, NS with the errors of a rejection, each file downloadable
export function ReceiptsTable({ einvoice, onDownload, busy }) {
  const { t } = useTranslation()
  const items = einvoice.receipts ?? []
  if (!items.length) return null
  const rows = items.map((row) => (
    <Table.Tr key={row.id} data-test-subj={`einvoice-receipt-${row.id}`}>
      <Table.Td>
        <Badge tone={RECEIPT_TONES[row.kind] ?? 'neutral'} data-test-subj="einvoice-receipt-kind">{t(`einvoicing.receipt_kinds.${row.kind}`, { defaultValue: row.kind })}</Badge>
      </Table.Td>
      <Table.Td>{row.sdi_id || '—'}</Table.Td>
      <Table.Td>{formatDateTime(row.received_at)}</Table.Td>
      <Table.Td>{`${formatDateTime(row.imported_at)}${row.imported_by ? ` · ${row.imported_by}` : ''}`}</Table.Td>
      <Table.Td>
        {row.errors?.length ? (
          <List size="sm" spacing={2} data-test-subj="einvoice-receipt-errors">
            {row.errors.map((error, index) => (
              <List.Item key={`${error.code}-${index}`}>
                <strong>{error.code}</strong> {error.description}
                {error.suggestion && <Text size="xs" c="dimmed">{error.suggestion}</Text>}
              </List.Item>
            ))}
          </List>
        ) : '—'}
      </Table.Td>
      <Table.Td>
        {row.file_id ? (
          <DownloadButton busy={busy === `receipt:${row.id}`} onClick={() => onDownload(row)} label={t('einvoicing.receipts.download')}
            testSubj={`einvoice-receipt-download-${row.id}`} />
        ) : null}
      </Table.Td>
    </Table.Tr>
  ))
  return (
    <Stack gap="xs">
      <SectionTitle>{t('einvoicing.receipts.title')}</SectionTitle>
      <SectionTable
        testSubj="einvoice-receipts"
        head={[[t('einvoicing.receipts.kind')], [t('einvoicing.columns.sdi_id')], [t('einvoicing.receipts.received')], [t('einvoicing.receipts.imported')],
          [t('einvoicing.receipts.errors')], [t('einvoicing.columns.actions')]]}
        rows={rows}
      />
    </Stack>
  )
}

// The documents it is tied to: the FiscalDocument, the invoice a credit note corrects, its
// credit notes, the invoice it replaces after a discard and its replacements
export function LinksList({ einvoice, onOpen }) {
  const { t } = useTranslation()
  const link = (ref, subj) => (ref ? (
    <Anchor component="button" type="button" size="sm" onClick={() => onOpen(ref.id)} data-test-subj={subj}>
      {`${ref.document_type} ${einvoiceLabel(ref)}`} · {statusText(ref.status)}
    </Anchor>
  ) : null)
  const rows = []
  if (einvoice.fiscal_document) {
    const document = einvoice.fiscal_document
    rows.push(
      <List.Item key="fiscal" data-test-subj="einvoice-fiscal-document">
        {t('einvoicing.links.fiscal_document', { number: document.number, date: formatDay(document.issued_on), amount: formatEuro(document.amount) })}{' '}
        <Badge size="sm" tone={document.voided ? 'neutral' : document.certifies ? 'success' : 'warning'}>
          {document.voided ? t('einvoicing.links.voided') : document.certifies ? t('einvoicing.links.certifies') : t('einvoicing.links.not_certifying')}
        </Badge>
      </List.Item>,
    )
  }
  if (einvoice.corrects) rows.push(<List.Item key="corrects">{t('einvoicing.links.corrects')} {link(einvoice.corrects, 'einvoice-link-corrects')}</List.Item>)
  for (const note of einvoice.credit_notes ?? []) {
    rows.push(<List.Item key={`note-${note.id}`}>{t('einvoicing.links.credit_note')} {link(note, `einvoice-link-credit-note-${note.id}`)}</List.Item>)
  }
  if (einvoice.replaces) rows.push(<List.Item key="replaces">{t('einvoicing.links.replaces')} {link(einvoice.replaces, 'einvoice-link-replaces')}</List.Item>)
  for (const row of einvoice.replaced_by ?? []) {
    rows.push(<List.Item key={`by-${row.id}`}>{t('einvoicing.links.replaced_by')} {link(row, `einvoice-link-replaced-by-${row.id}`)}</List.Item>)
  }
  if (!rows.length) return null
  return (
    <Box>
      <SectionTitle>{t('einvoicing.links.title')}</SectionTitle>
      <List size="sm" spacing={4} mt={4} data-test-subj="einvoice-links">{rows}</List>
    </Box>
  )
}

// The status badge of an e-invoice
export function StatusBadge({ status }) {
  return <Badge tone={STATUS_TONES[status] ?? 'neutral'} data-test-subj="einvoice-status">{statusText(status)}</Badge>
}
