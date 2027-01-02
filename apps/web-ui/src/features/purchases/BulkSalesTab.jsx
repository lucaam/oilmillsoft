import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, Group, Input, Modal, NativeSelect, Paper, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconFileText, IconPlus, IconPrinter, IconTrash, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiDecimal, formatDate, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge, notify, useConfirmation } from '../../ui'
import { TRANSPORTS } from '../bottling/bottlingModel'
import { printDdt } from '../bottling/ddtPrint'
import { ConfirmWarnings, WarningsCallout, reasonOk } from './Warnings'
import {
  REASON_MAX, REASON_MIN, SALE_DESTINATIONS, confirmationCodes, errorText, issueSaleNote, loadBulkSales, loadContracts, loadTanks, paths, recordBulkSale,
  voidBulkSale, warningText,
} from './purchasesApi'
import { decimalInput, euroText, kgText, momentText, partyText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const emptyLine = () => ({ key: Math.random().toString(36).slice(2), tank_id: '', kg: '', unit_price: '', vat_rate: '', vat_nature: '' })
const EMPTY = Object.freeze({ destination: 'sale', buyer_id: '', recipient_id: '', contract_id: '', delivered_at: '', notes: '' })

// a line as the API takes it, or null when it is not complete (a priced line has its explicit rate,
// a zero rate its nature)
function lineBody(line, priced) {
  const kg = decimalInput(line.kg, 2)
  if (!line.tank_id || kg === null) return null
  const price = line.unit_price.trim() === '' ? null : decimalInput(line.unit_price, 4, { zero: true })
  if (line.unit_price.trim() !== '' && price === null) return null
  const rate = line.vat_rate.trim() === '' ? null : decimalInput(line.vat_rate, 2, { zero: true })
  if (line.vat_rate.trim() !== '' && rate === null) return null
  if (priced && price !== null && rate === null) return null
  if (rate !== null && Number(rate) === 0 && !line.vat_nature.trim()) return null
  return {
    tank_id: Number(line.tank_id), kg, ...(price !== null ? { unit_price: price } : {}), ...(rate !== null ? { vat_rate: rate } : {}),
    ...(rate !== null && Number(rate) === 0 ? { vat_nature: line.vat_nature.trim().toUpperCase() } : {}),
  }
}

// A bulk oil sale: the destination (a sale, a deposit at a third party, another site of the
// company), the buyer and the recipient of a triangulation, the contract, the delivery, one line per
// tank of the mill with its explicit VAT rate. Oil "in attesa di classificazione" is refused (409
// category_unclassified_sale) or, with the policy `confirm`, confirmed with a reason.
function BulkSaleFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [form, setForm] = useState(EMPTY)
  const [lines, setLines] = useState(() => [emptyLine()])
  const [tanks, setTanks] = useState([])
  const [contracts, setContracts] = useState([])
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const confirmation = useConfirmation(confirm)
  const [reason, setReason] = useState('')
  // a refusal about the buyer or the recipient, under its field ({ buyer_id | recipient_id: text })
  const [partyErrors, setPartyErrors] = useState({})
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
    setConfirm(null)
    setPartyErrors((previous) => ({ ...previous, [key]: null }))
  }
  const setLine = (index, key) => (value) => {
    setLines((previous) => previous.map((line, at) => (at === index ? { ...line, [key]: value } : line)))
    setError(null)
    setConfirm(null)
  }

  useEffect(() => {
    const request = new AbortController()
    loadTanks({ signal: request.signal }).then((rows) => setTanks(rows.filter((tank) => !tank.retired_at))).catch(() => setTanks([]))
    return () => request.abort()
  }, [])
  useEffect(() => {
    setContracts([])
    if (!form.buyer_id) return undefined
    const request = new AbortController()
    loadContracts({ counterparty_id: form.buyer_id, subject: 'bulk_oil_sale' }, { signal: request.signal }).then(setContracts).catch(() => setContracts([]))
    return () => request.abort()
  }, [form.buyer_id])

  const sale = form.destination === 'sale'
  const ownSite = form.destination === 'own_site'
  const bodies = lines.map((line) => lineBody(line, sale))
  const tanksUsed = lines.map((line) => line.tank_id).filter(Boolean)
  const duplicate = new Set(tanksUsed).size !== tanksUsed.length
  const valid = (ownSite || form.buyer_id) && bodies.every(Boolean) && bodies.length > 0 && !duplicate && (!confirm || reasonOk(reason))

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    const body = {
      destination: form.destination, lines: bodies,
      ...(!ownSite ? { buyer_id: Number(form.buyer_id) } : {}),
      ...(sale && form.recipient_id && form.recipient_id !== form.buyer_id ? { recipient_id: Number(form.recipient_id) } : {}),
      ...(form.contract_id ? { contract_id: Number(form.contract_id) } : {}),
      ...(form.delivered_at ? { delivered_at: form.delivered_at } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(confirm ? { acknowledge: confirmationCodes(confirm), reason: reason.trim() } : {}),
    }
    const result = await write.run(paths.bulkSales, body, (idempotencyKey) => recordBulkSale(body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      if (result.error?.code === 'confirmation_required') {
        confirmation.ask(() => setConfirm(result.error.data?.warnings ?? []))
        return
      }
      const field = result.error?.data?.field
      if (['buyer_id', 'recipient_id'].includes(field)) setPartyErrors({ [field]: errorText(result.error, 'purchases.sales.failed') })
      else setError(errorText(result.error, 'purchases.sales.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const tankOptions = [{ value: '', label: t('purchases.oil.choose_tank') }, ...tanks.map((tank) => ({ value: String(tank.id), label: `${tank.code}${tank.name ? ` · ${tank.name}` : ''}` }))]

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="bulk-sale-cancel">{t('purchases.common.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" {...(confirm ? { onClick: () => submit() } : { type: 'submit', form: 'bulk-sale-form' })} loading={write.busy}
          disabled={!valid || (Boolean(confirm) && !confirmation.armed)} data-test-subj="bulk-sale-save">
          {confirm ? t('purchases.common.confirm_and_save') : t('purchases.common.save')}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer opened size="lg" title={t('purchases.sales.new_title')} onClose={onClose} busy={write.busy} footer={footer} data-test-subj="bulk-sale-flyout">
      {/* with a question pending, Enter sends nothing: only the footer's button confirms */}
      <form id="bulk-sale-form" onSubmit={confirmation.guardSubmit(submit)} noValidate>
        <Stack gap="md">
          <Input.Wrapper label={t('purchases.sales.destination')}>
            <Group role="group" gap="xs" aria-label={t('purchases.sales.destination')} mt={4} data-test-subj="bulk-sale-destination">
              {SALE_DESTINATIONS.map((id) => (
                <Button key={id} variant={form.destination === id ? 'light' : 'default'} aria-pressed={form.destination === id}
                  onClick={() => set('destination')(id)} data-test-subj={`bulk-sale-destination-${id}`}>
                  {t(`purchases.sale_destinations.${id}`)}
                </Button>
              ))}
            </Group>
          </Input.Wrapper>
          {!ownSite && (
            <CustomerPicker label={sale ? t('purchases.common.buyer') : t('purchases.sales.depositary')} withAsterisk value={form.buyer_id}
              error={partyErrors.buyer_id ?? null} onChange={(id) => set('buyer_id')(id ? String(id) : '')} data-test-subj="bulk-sale-buyer" />
          )}
          {sale && (
            <CustomerPicker label={t('purchases.sales.recipient')} description={t('purchases.sales.recipient_help')} value={form.recipient_id}
              error={partyErrors.recipient_id ?? null} onChange={(id) => set('recipient_id')(id ? String(id) : '')} data-test-subj="bulk-sale-recipient" />
          )}
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            {contracts.length > 0 && (
              <NativeSelect label={t('purchases.sales.contract')} value={form.contract_id} onChange={(event) => set('contract_id')(event.currentTarget.value)}
                data-test-subj="bulk-sale-contract"
                data={[{ value: '', label: t('purchases.intakes.no_contract') }, ...contracts.map((item) => ({ value: String(item.id), label: item.number_text }))]} />
            )}
            <DateField withTime label={t('purchases.sales.delivered_at')} description={t('purchases.sales.delivered_help')} value={form.delivered_at}
              onChange={set('delivered_at')} data-test-subj="bulk-sale-delivered-at" />
          </SimpleGrid>
          <Stack gap={4}>
            <Title order={3} size="h6">{t('purchases.sales.lines')}</Title>
            <Text size="xs" c="dimmed">{t('purchases.sales.lines_help')}</Text>
          </Stack>
          {lines.map((line, index) => {
            const invalid = bodies[index] === null && (line.tank_id || line.kg)
            const zeroRate = line.vat_rate.trim() !== '' && Number(apiDecimal(line.vat_rate)) === 0
            return (
              <Paper key={line.key} withBorder p="sm" data-test-subj={`bulk-sale-line-${index}`}>
                <Group gap="sm" align="flex-end" wrap="wrap">
                  <NativeSelect miw={150} flex={1} label={t('purchases.sales.tank')} value={line.tank_id} data={tankOptions}
                    onChange={(event) => setLine(index, 'tank_id')(event.currentTarget.value)} data-test-subj={`bulk-sale-line-${index}-tank`} />
                  <DecimalInput w={120} label={t('purchases.sales.kg')} unit="kg" value={line.kg} onChange={setLine(index, 'kg')} data-test-subj={`bulk-sale-line-${index}-kg`} />
                  <DecimalInput w={130} label={t('purchases.sales.unit_price')} unit="€/kg" value={line.unit_price} onChange={setLine(index, 'unit_price')}
                    data-test-subj={`bulk-sale-line-${index}-price`} />
                  <DecimalInput w={100} label={t('purchases.sales.vat_rate')} unit="%" value={line.vat_rate} onChange={setLine(index, 'vat_rate')}
                    data-test-subj={`bulk-sale-line-${index}-vat`} />
                  {zeroRate && (
                    <TextInput w={100} label={t('purchases.sales.vat_nature')} maxLength={6} value={line.vat_nature}
                      onChange={(event) => setLine(index, 'vat_nature')(event.currentTarget.value)} data-test-subj={`bulk-sale-line-${index}-nature`} />
                  )}
                  {lines.length > 1 && (
                    <ActionIcon variant="subtle" color="red" size="lg" aria-label={t('purchases.sales.remove_line')}
                      onClick={() => setLines((previous) => previous.filter((_, at) => at !== index))} data-test-subj={`bulk-sale-line-${index}-remove`}>
                      <IconTrash size={18} />
                    </ActionIcon>
                  )}
                </Group>
                {invalid && <Text size="xs" c="red" mt={4}>{sale ? t('purchases.sales.line_invalid_priced') : t('purchases.sales.line_invalid')}</Text>}
              </Paper>
            )
          })}
          <Group>
            <Button variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => setLines((previous) => [...previous, emptyLine()])} data-test-subj="bulk-sale-line-add">
              {t('purchases.sales.add_line')}
            </Button>
          </Group>
          {duplicate && <Text size="xs" c="red">{t('purchases.sales.duplicate_tank')}</Text>}
          <Textarea label={t('purchases.common.notes')} autosize minRows={2} value={form.notes} onChange={(event) => set('notes')(event.currentTarget.value)}
            data-test-subj="bulk-sale-notes" />
          <ConfirmWarnings warnings={confirm} confirmation={confirmation} reason={reason} onReason={setReason} testSubj="bulk-sale-confirm" disabled={write.busy} />
          <ErrorAlert error={error} data-test-subj="bulk-sale-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// The DDT of a sale: its date (today by default; a date in the past asks a reason, the server says
// when), the transport and the carrier, the packages, the notes.
function SaleNoteModal({ sale, onClose, onIssued }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [form, setForm] = useState({ issued_on: millToday(), backdate_reason: '', transport_by: 'recipient', carrier_name: '', packages_count: '', notes: '' })
  const [error, setError] = useState(null)
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const setText = (key) => (event) => set(key)(event.currentTarget.value)
  const backdated = form.issued_on && form.issued_on < millToday()
  const valid = form.issued_on && (!backdated || reasonOk(form.backdate_reason)) && (form.transport_by !== 'carrier' || form.carrier_name.trim())
    && (form.packages_count === '' || /^\d{1,5}$/.test(form.packages_count))

  const issue = async () => {
    if (!valid) return
    const body = {
      issued_on: form.issued_on, transport_by: form.transport_by,
      ...(backdated ? { backdate_reason: form.backdate_reason.trim() } : {}),
      ...(form.transport_by === 'carrier' ? { carrier_name: form.carrier_name.trim() } : {}),
      ...(form.packages_count ? { packages_count: Number(form.packages_count) } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    }
    const result = await write.run(paths.bulkSaleNote(sale.id), body, (idempotencyKey) => issueSaleNote(sale.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.sales.ddt_failed'))
      return
    }
    onIssued(result.data)
  }

  return (
    <Modal opened onClose={write.busy ? () => {} : onClose} title={t('purchases.sales.ddt_title', { id: sale.id })}
      attributes={{ content: { 'data-test-subj': 'bulk-sale-ddt-modal' } }}>
      <Stack gap="md">
        <DateField label={t('purchases.sales.ddt_date')} max={millToday()} value={form.issued_on} onChange={set('issued_on')} data-test-subj="bulk-sale-ddt-date" />
        {backdated && (
          <Textarea label={t('purchases.sales.ddt_backdate')} autosize minRows={2} value={form.backdate_reason} onChange={setText('backdate_reason')}
            data-test-subj="bulk-sale-ddt-backdate" />
        )}
        <NativeSelect label={t('purchases.sales.ddt_transport')} value={form.transport_by} onChange={setText('transport_by')} data-test-subj="bulk-sale-ddt-transport"
          data={TRANSPORTS.map((value) => ({ value, label: t(`bottling.transport.${value}`) }))} />
        {form.transport_by === 'carrier' && (
          <TextInput label={t('purchases.sales.ddt_carrier')} value={form.carrier_name} onChange={setText('carrier_name')} data-test-subj="bulk-sale-ddt-carrier" />
        )}
        <TextInput label={t('purchases.sales.ddt_packages')} inputMode="numeric" value={form.packages_count} onChange={setText('packages_count')}
          data-test-subj="bulk-sale-ddt-packages" />
        <Textarea label={t('purchases.common.notes')} autosize minRows={2} value={form.notes} onChange={setText('notes')} data-test-subj="bulk-sale-ddt-notes" />
        <ErrorAlert error={error} data-test-subj="bulk-sale-ddt-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="bulk-sale-ddt-cancel">{t('purchases.common.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconFileText size={16} />} loading={write.busy} disabled={!valid} onClick={issue} data-test-subj="bulk-sale-ddt-confirm">
              {t('purchases.sales.ddt_issue')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// an invoice the mill does not issue here (a buyer abroad): the accountant's program issues it
const EXTERNAL_INVOICE = 'external_invoice'
const suggestionOf = (warnings) => (warnings || []).find((warning) => warning?.code === 'invoice_suggestion') ?? null

// "Vendite di sfuso": the bulk oil sold with destination, buyer and recipient, tanks and kg, amounts
// and the DDT; new, its DDT issued and printed (the delivery notes' own print; the DDT is voided
// there), voided with a reason. After a sale the e-invoice it suggests (TD01 within the days of the
// art. 21 or TD24 with the month's DDTs, by the policy bulk_sale_invoice_mode) and its warnings.
export default function BulkSalesTab({ user }) {
  const { t } = useTranslation()
  const write = useWrite()
  const offline = useOnlineOnly()
  const [creating, setCreating] = useState(false)
  const [noting, setNoting] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [result, setResult] = useState(null)
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'purchases.write')
  const canPrint = can(user, 'ddt.issue')
  const printing = useRef(false)
  const load = useCallback((signal) => loadBulkSales({ include_voided: includeVoided }, { signal }), [includeVoided])
  const list = useList(load)

  const print = async (note) => {
    if (printing.current) return
    printing.current = true
    try {
      await printDdt(note)
    } catch (failure) {
      notify.error(errorText(failure, 'purchases.sales.print_failed'))
    } finally {
      printing.current = false
    }
  }

  const voidIt = async (reason) => {
    const answer = await write.run(paths.bulkSaleVoid(voiding.id), { reason }, (idempotencyKey) => voidBulkSale(voiding.id, reason, { idempotencyKey }))
    if (answer.skipped) return
    if (!answer.ok) throw errorText(answer.error, 'purchases.sales.void_failed')
    setVoiding(null)
    notify.success(t('purchases.sales.voided', { id: voiding.id }))
    list.reload()
  }

  const issued = (item) => item.delivery_note?.status === 'issued'
  const online = () => !offline.disabled
  const actions = [
    ...(canWrite ? [{
      name: t('purchases.sales.ddt_issue'), icon: IconFileText, isPrimary: true, type: 'button', available: (item) => !item.voided_at && !issued(item),
      enabled: online, onClick: (item) => setNoting(item), 'data-test-subj': (item) => `bulk-sale-ddt-${item.id}`,
    }] : []),
    ...(canPrint ? [{
      name: t('purchases.sales.ddt_print'), icon: IconPrinter, isPrimary: true, type: 'button', available: (item) => !item.voided_at && issued(item),
      enabled: online, onClick: (item) => print(item.delivery_note), 'data-test-subj': (item) => `bulk-sale-print-${item.id}`,
    }] : []),
    ...(canWrite ? [{
      name: t('purchases.common.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button', available: (item) => !item.voided_at && !issued(item),
      enabled: online, onClick: (item) => setVoiding(item), 'data-test-subj': (item) => `bulk-sale-void-${item.id}`,
    }] : []),
  ]

  const columns = [
    { field: 'id', name: t('purchases.sales.number'), render: (id) => `#${id}` },
    { field: 'delivered_at', name: t('purchases.sales.delivered_at'), render: momentText },
    { field: 'destination', name: t('purchases.sales.destination'), render: (value) => t(`purchases.sale_destinations.${value}`) },
    {
      field: 'buyer', name: t('purchases.common.buyer'), sortable: (item) => item.buyer?.customer_number ?? '',
      render: (buyer, item) => (item.recipient ? `${partyText(buyer)} → ${partyText(item.recipient)}` : partyText(buyer)),
    },
    {
      field: 'lines', name: t('purchases.sales.lines'), sortable: false,
      render: (lines) => (lines || []).map((line) => `${line.tank_code} ${kgText(line.kg)} (${t(`purchases.categories.${line.category}`, { defaultValue: line.category })})`).join(' · '),
    },
    { field: 'total_amount', name: t('purchases.sales.total'), align: 'right', render: euroText },
    {
      field: 'delivery_note', name: t('purchases.sales.ddt'), sortable: false,
      render: (note, item) => {
        if (item.voided_at) return <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>
        if (!note) return '—'
        return (
          <StatusBadge tone={note.status === 'issued' ? 'success' : 'neutral'} data-test-subj="bulk-sale-ddt-badge">
            {t('purchases.sales.ddt_number', { number: note.number, year: note.year, date: formatDate(note.issued_on) })}
            {note.status !== 'issued' ? ` · ${t(`purchases.sales.ddt_status.${note.status}`, { defaultValue: note.status })}` : ''}
          </StatusBadge>
        )
      },
    },
  ]

  const suggestion = suggestionOf(result?.result_warnings)
  const otherWarnings = (result?.result_warnings || []).filter((warning) => warning?.code !== 'invoice_suggestion')

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          data-test-subj="bulk-sale-include-voided" />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="bulk-sale-new">{t('purchases.sales.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {suggestion && (
        <Notice tone="info" title={t('purchases.sales.suggestion_title', { id: result.id })} withCloseButton onClose={() => setResult(null)}
          data-test-subj="bulk-sale-suggestion">
          <Text size="sm" data-test-subj="bulk-sale-suggestion-type">
            {suggestion.document_type === EXTERNAL_INVOICE ? t('purchases.sales.suggestion_external')
              : suggestion.document_type ? t('purchases.sales.suggestion_type', { type: suggestion.document_type }) : t('purchases.sales.suggestion_ask')}
          </Text>
          {suggestion.document_type === EXTERNAL_INVOICE
            ? <Text size="sm" data-test-subj="bulk-sale-suggestion-external">{t('purchases.sales.suggestion_external_help')}</Text>
            : <Text size="sm">{t('purchases.sales.suggestion_due', { td01: formatDate(suggestion.td01_due), td24: formatDate(suggestion.td24_due) })}</Text>}
        </Notice>
      )}
      <WarningsCallout warnings={otherWarnings} testSubj="bulk-sale-warnings" />
      <Box data-test-subj="bulk-sale-table">
        <DataTable
          tableId="purchases-sales"
          loading={list.loading && !list.loaded}
          error={list.error && list.items.length === 0 ? errorText(list.error, 'purchases.sales.load_failed') : undefined}
          onRetry={list.reload}
          items={list.items}
          columns={columns}
          rowHeader="id"
          caption={t('purchases.sales.caption')}
          searchProps={{ placeholder: t('purchases.sales.search') }}
          noItemsMessage={t('purchases.sales.empty')}
          actions={actions.length ? actions : undefined}
          rowProps={(item) => ({ 'data-test-subj': `bulk-sale-row-${item.id}` })}
        />
      </Box>
      {creating && (
        <BulkSaleFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setResult(saved)
            notify.success(t('purchases.sales.saved', { id: saved?.id }))
            list.reload()
          }} />
      )}
      {noting && (
        <SaleNoteModal sale={noting} onClose={() => setNoting(null)}
          onIssued={(data) => {
            setNoting(null)
            const note = data?.delivery_note
            notify.success(t('purchases.sales.ddt_issued', { number: note?.number ?? '', year: note?.year ?? '' }),
              (data?.result_warnings ?? []).length ? data.result_warnings.map(warningText).join(' · ') : null)
            list.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal testSubj="bulk-sale-void" title={t('purchases.sales.void_title', { id: voiding.id })} description={t('purchases.sales.void_help')}
          label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')} minLength={REASON_MIN} maxLength={REASON_MAX}
          onClose={() => setVoiding(null)} onConfirm={voidIt} />
      )}
    </Stack>
  )
}
