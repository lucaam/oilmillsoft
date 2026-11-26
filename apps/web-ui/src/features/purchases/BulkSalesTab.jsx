import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiButtonIcon,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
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
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import DataTable from '../../components/DataTable'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { TRANSPORTS } from '../bottling/bottlingModel'
import { printDdt } from '../bottling/ddtPrint'
import { ConfirmWarnings, ReasonModal, WarningsCallout, reasonOk } from './PurchaseModals'
import {
  SALE_DESTINATIONS, confirmationCodes, errorText, issueSaleNote, loadBulkSales, loadContracts, loadTanks, paths, recordBulkSale, voidBulkSale, warningText,
} from './purchasesApi'
import { dayText, decimalInput, euroText, kgText, momentText, partyText } from './purchasesModel'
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

// A bulk oil sale (`bulk-sale-flyout`): the destination (`bulk-sale-destination-<id>`: a sale, a
// deposit at a third party, another site of the company), the buyer (`bulk-sale-buyer`) and a
// recipient of a triangulation (`bulk-sale-recipient`), the contract, the delivery, one line per
// tank of the mill (`bulk-sale-line-<n>-tank|kg|price|vat|nature`, `bulk-sale-line-add`) with its
// explicit VAT rate. Oil "in attesa di classificazione" is refused (409
// category_unclassified_sale) or, with the policy `confirm`, confirmed with a reason
// (`bulk-sale-confirm`). `bulk-sale-save`.
function BulkSaleFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [form, setForm] = useState(EMPTY)
  const [lines, setLines] = useState(() => [emptyLine()])
  const [tanks, setTanks] = useState([])
  const [contracts, setContracts] = useState([])
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [reason, setReason] = useState('')
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
    setConfirm(null)
  }
  const setLine = (index, key, value) => {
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
        setConfirm(result.error.data?.warnings ?? [])
        return
      }
      setError(errorText(result.error, 'purchases.sales.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const tankOptions = [{ value: '', text: t('purchases.oil.choose_tank') }, ...tanks.map((tank) => ({ value: String(tank.id), text: `${tank.code}${tank.name ? ` · ${tank.name}` : ''}` }))]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="bulk-sale-title" data-test-subj="bulk-sale-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="m"><h2 id="bulk-sale-title">{t('purchases.sales.new_title')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="bulk-sale-form" onSubmit={submit} noValidate>
          <EuiFormRow fullWidth label={t('purchases.sales.destination')}>
            <EuiButtonGroup legend={t('purchases.sales.destination')} isFullWidth buttonSize={touch ? 'm' : 's'} idSelected={form.destination}
              onChange={(id) => set('destination')(id)} data-test-subj="bulk-sale-destination"
              options={SALE_DESTINATIONS.map((id) => ({ id, label: t(`purchases.sale_destinations.${id}`), 'data-test-subj': `bulk-sale-destination-${id}` }))} />
          </EuiFormRow>
          {!ownSite && (
            <EuiFormRow fullWidth label={sale ? t('purchases.common.buyer') : t('purchases.sales.depositary')}>
              <CustomerComboBox value={form.buyer_id} onChange={(id) => set('buyer_id')(id ? String(id) : '')} data-test-subj="bulk-sale-buyer" />
            </EuiFormRow>
          )}
          {sale && (
            <EuiFormRow fullWidth label={t('purchases.sales.recipient')} helpText={t('purchases.sales.recipient_help')}>
              <CustomerComboBox value={form.recipient_id} onChange={(id) => set('recipient_id')(id ? String(id) : '')} data-test-subj="bulk-sale-recipient" />
            </EuiFormRow>
          )}
          <EuiFlexGroup gutterSize="m" wrap>
            {contracts.length > 0 && (
              <EuiFlexItem style={{ minWidth: 180 }}>
                <EuiFormRow label={t('purchases.sales.contract')}>
                  <EuiSelect value={form.contract_id} onChange={(event) => set('contract_id')(event.target.value)} data-test-subj="bulk-sale-contract"
                    options={[{ value: '', text: t('purchases.intakes.no_contract') }, ...contracts.map((item) => ({ value: String(item.id), text: item.number_text }))]} />
                </EuiFormRow>
              </EuiFlexItem>
            )}
            <EuiFlexItem style={{ minWidth: 200 }}>
              <EuiFormRow label={t('purchases.sales.delivered_at')} helpText={t('purchases.sales.delivered_help')}>
                <EuiFieldText type="datetime-local" value={form.delivered_at} onChange={(event) => set('delivered_at')(event.target.value)} data-test-subj="bulk-sale-delivered-at" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiSpacer size="s" />
          <EuiTitle size="xxs"><h3>{t('purchases.sales.lines')}</h3></EuiTitle>
          <EuiText size="xs" color="subdued"><p>{t('purchases.sales.lines_help')}</p></EuiText>
          {lines.map((line, index) => {
            const invalid = bodies[index] === null && (line.tank_id || line.kg)
            return (
              <EuiPanel key={line.key} hasBorder paddingSize="s" css={{ marginTop: 8 }} data-test-subj={`bulk-sale-line-${index}`}>
                <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
                  <EuiFlexItem style={{ minWidth: 150 }}>
                    <EuiFormRow label={t('purchases.sales.tank')}>
                      <EuiSelect value={line.tank_id} options={tankOptions} onChange={(event) => setLine(index, 'tank_id', event.target.value)} data-test-subj={`bulk-sale-line-${index}-tank`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 110 }}>
                    <EuiFormRow label={t('purchases.sales.kg')}>
                      <EuiFieldText inputMode="decimal" append="kg" value={line.kg} onChange={(event) => setLine(index, 'kg', event.target.value)} data-test-subj={`bulk-sale-line-${index}-kg`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 110 }}>
                    <EuiFormRow label={t('purchases.sales.unit_price')}>
                      <EuiFieldText inputMode="decimal" append="€/kg" value={line.unit_price} onChange={(event) => setLine(index, 'unit_price', event.target.value)} data-test-subj={`bulk-sale-line-${index}-price`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 90 }}>
                    <EuiFormRow label={t('purchases.sales.vat_rate')}>
                      <EuiFieldText inputMode="decimal" append="%" value={line.vat_rate} onChange={(event) => setLine(index, 'vat_rate', event.target.value)} data-test-subj={`bulk-sale-line-${index}-vat`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  {line.vat_rate.trim() !== '' && Number(line.vat_rate.replace(',', '.')) === 0 && (
                    <EuiFlexItem style={{ minWidth: 90 }}>
                      <EuiFormRow label={t('purchases.sales.vat_nature')}>
                        <EuiFieldText maxLength={6} value={line.vat_nature} onChange={(event) => setLine(index, 'vat_nature', event.target.value)} data-test-subj={`bulk-sale-line-${index}-nature`} />
                      </EuiFormRow>
                    </EuiFlexItem>
                  )}
                  {lines.length > 1 && (
                    <EuiFlexItem grow={false}>
                      <EuiButtonIcon iconType="trash" color="danger" aria-label={t('purchases.sales.remove_line')} css={target}
                        onClick={() => setLines((previous) => previous.filter((_, at) => at !== index))} data-test-subj={`bulk-sale-line-${index}-remove`} />
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
                {invalid && <EuiText size="xs" color="danger"><p>{sale ? t('purchases.sales.line_invalid_priced') : t('purchases.sales.line_invalid')}</p></EuiText>}
              </EuiPanel>
            )
          })}
          <EuiSpacer size="s" />
          <EuiButtonEmpty size="s" iconType="plus" onClick={() => setLines((previous) => [...previous, emptyLine()])} css={target} data-test-subj="bulk-sale-line-add">
            {t('purchases.sales.add_line')}
          </EuiButtonEmpty>
          {duplicate && <EuiText size="xs" color="danger"><p>{t('purchases.sales.duplicate_tank')}</p></EuiText>}
          <EuiFormRow fullWidth label={t('purchases.common.notes')}>
            <EuiTextArea fullWidth rows={2} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="bulk-sale-notes" />
          </EuiFormRow>
          <ConfirmWarnings warnings={confirm} reason={reason} onReason={setReason} testSubj="bulk-sale-confirm" disabled={write.busy} />
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bulk-sale-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="bulk-sale-cancel">{t('purchases.common.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="bulk-sale-form" fill isLoading={write.busy} isDisabled={!valid} css={target} data-test-subj="bulk-sale-save">
                {confirm ? t('purchases.common.confirm_and_save') : t('purchases.common.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The DDT of a sale (`bulk-sale-ddt-modal`): its date (today by default; a date in the past asks a
// reason, the server says when), the transport and the carrier, the packages, the notes.
// `bulk-sale-ddt-confirm`, `bulk-sale-ddt-cancel`.
function SaleNoteModal({ sale, onClose, onIssued }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [form, setForm] = useState({ issued_on: millToday(), backdate_reason: '', transport_by: 'recipient', carrier_name: '', packages_count: '', notes: '' })
  const [error, setError] = useState(null)
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })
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
    <EuiModal onClose={onClose} data-test-subj="bulk-sale-ddt-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('purchases.sales.ddt_title', { id: sale.id })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiFormRow label={t('purchases.sales.ddt_date')}>
          <EuiFieldText type="date" max={millToday()} value={form.issued_on} onChange={set('issued_on')} data-test-subj="bulk-sale-ddt-date" />
        </EuiFormRow>
        {backdated && (
          <EuiFormRow fullWidth label={t('purchases.sales.ddt_backdate')}>
            <EuiTextArea fullWidth rows={2} value={form.backdate_reason} onChange={set('backdate_reason')} data-test-subj="bulk-sale-ddt-backdate" />
          </EuiFormRow>
        )}
        <EuiFormRow label={t('purchases.sales.ddt_transport')}>
          <EuiSelect value={form.transport_by} onChange={set('transport_by')} data-test-subj="bulk-sale-ddt-transport"
            options={TRANSPORTS.map((value) => ({ value, text: t(`bottling.transport.${value}`) }))} />
        </EuiFormRow>
        {form.transport_by === 'carrier' && (
          <EuiFormRow label={t('purchases.sales.ddt_carrier')}>
            <EuiFieldText value={form.carrier_name} onChange={set('carrier_name')} data-test-subj="bulk-sale-ddt-carrier" />
          </EuiFormRow>
        )}
        <EuiFormRow label={t('purchases.sales.ddt_packages')}>
          <EuiFieldText inputMode="numeric" value={form.packages_count} onChange={set('packages_count')} data-test-subj="bulk-sale-ddt-packages" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('purchases.common.notes')}>
          <EuiTextArea fullWidth rows={2} value={form.notes} onChange={set('notes')} data-test-subj="bulk-sale-ddt-notes" />
        </EuiFormRow>
        {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bulk-sale-ddt-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="bulk-sale-ddt-cancel">{t('purchases.common.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill iconType="document" isLoading={write.busy} isDisabled={!valid} onClick={issue} css={target} data-test-subj="bulk-sale-ddt-confirm">
            {t('purchases.sales.ddt_issue')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

const suggestionOf = (warnings) => (warnings || []).find((warning) => warning?.code === 'invoice_suggestion') ?? null

// "Vendite di sfuso" (`purchases-tab-sales`): the bulk oil sold (`bulk-sale-table`, rows
// `bulk-sale-row-<id>`) with destination, buyer and recipient, tanks and kg, amounts and the DDT;
// new (`bulk-sale-new`), its DDT issued (`bulk-sale-ddt-<id>`) and printed (`bulk-sale-print-<id>`:
// the delivery notes' own print; the DDT is voided there), voided with a reason
// (`bulk-sale-void-<id>`). After a sale the e-invoice it suggests (`bulk-sale-suggestion`: TD01
// within the days of the art. 21 or TD24 with the month's DDTs, by the policy
// bulk_sale_invoice_mode) and its warnings.
export default function BulkSalesTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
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
      addToast({ title: errorText(failure, 'purchases.sales.print_failed'), color: 'danger' })
    } finally {
      printing.current = false
    }
  }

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
    { field: 'total_amount', name: t('purchases.sales.total'), render: euroText },
    {
      field: 'delivery_note', name: t('purchases.sales.ddt'), sortable: false,
      render: (note) => (note ? (
        <EuiBadge color={note.status === 'issued' ? 'success' : 'default'} data-test-subj="bulk-sale-ddt-badge">
          {t('purchases.sales.ddt_number', { number: note.number, year: note.year, date: dayText(note.issued_on) })}
          {note.status !== 'issued' ? ` · ${t(`purchases.sales.ddt_status.${note.status}`, { defaultValue: note.status })}` : ''}
        </EuiBadge>
      ) : '—'),
    },
    {
      field: 'actions', name: t('purchases.common.actions'), sortable: false,
      render: (_value, item) => {
        if (item.voided_at) return <EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge>
        const issued = item.delivery_note?.status === 'issued'
        return (
          <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
            {canWrite && !issued && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="s" iconType="document" onClick={() => setNoting(item)} css={target} data-test-subj={`bulk-sale-ddt-${item.id}`}>{t('purchases.sales.ddt_issue')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {canPrint && issued && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="s" iconType="print" onClick={() => print(item.delivery_note)} css={target} data-test-subj={`bulk-sale-print-${item.id}`}>{t('purchases.sales.ddt_print')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {canWrite && !issued && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(item)} css={target} data-test-subj={`bulk-sale-void-${item.id}`}>{t('purchases.common.void')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        )
      },
    },
  ]

  const suggestion = suggestionOf(result?.result_warnings)
  const otherWarnings = (result?.result_warnings || []).filter((warning) => warning?.code !== 'invoice_suggestion')

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('purchases.sales.description')}</p></EuiText></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="bulk-sale-include-voided" />
        </EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="bulk-sale-new">{t('purchases.sales.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {suggestion && (
        <>
          <EuiCallOut size="s" iconType="document" title={t('purchases.sales.suggestion_title', { id: result.id })} data-test-subj="bulk-sale-suggestion"
            onDismiss={() => setResult(null)}>
            <p data-test-subj="bulk-sale-suggestion-type">
              {suggestion.document_type
                ? t('purchases.sales.suggestion_type', { type: suggestion.document_type })
                : t('purchases.sales.suggestion_ask')}
            </p>
            <p>{t('purchases.sales.suggestion_due', { td01: dayText(suggestion.td01_due), td24: dayText(suggestion.td24_due) })}</p>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <WarningsCallout warnings={otherWarnings} testSubj="bulk-sale-warnings" />
      <div data-test-subj="bulk-sale-table">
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
          rowProps={(item) => ({ 'data-test-subj': `bulk-sale-row-${item.id}` })}
        />
      </div>
      {creating && (
        <BulkSaleFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setResult(saved)
            addToast({ title: t('purchases.sales.saved', { id: saved?.id }), color: 'success' })
            list.reload()
          }} />
      )}
      {noting && (
        <SaleNoteModal sale={noting} onClose={() => setNoting(null)}
          onIssued={(data) => {
            setNoting(null)
            const note = data?.delivery_note
            addToast({ title: t('purchases.sales.ddt_issued', { number: note?.number ?? '', year: note?.year ?? '' }), color: 'success',
              ...((data?.result_warnings ?? []).length ? { text: data.result_warnings.map(warningText).join(' · ') } : {}) })
            list.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal danger testSubj="bulk-sale-void" title={t('purchases.sales.void_title', { id: voiding.id })} description={t('purchases.sales.void_help')}
          confirmText={t('purchases.common.void')} onCancel={() => setVoiding(null)}
          onConfirm={async (reason) => {
            const answer = await write.run(paths.bulkSaleVoid(voiding.id), { reason }, (idempotencyKey) => voidBulkSale(voiding.id, reason, { idempotencyKey }))
            if (answer.skipped) return
            if (!answer.ok) throw new Error(errorText(answer.error, 'purchases.sales.void_failed'))
            setVoiding(null)
            addToast({ title: t('purchases.sales.voided', { id: voiding.id }), color: 'success' })
            list.reload()
          }} />
      )}
    </>
  )
}
