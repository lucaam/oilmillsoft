import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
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
import { apiFetch } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmWarnings, ReasonModal, WarningsCallout, reasonOk } from './PurchaseModals'
import {
  CATEGORIES, CERTIFICATIONS, OIL_SOURCES, confirmationCodes, errorText, loadContracts, loadOilPurchases, loadTanks, paths,
  recordOilPurchase, voidOilPurchase,
} from './purchasesApi'
import { decimalInput, euroText, kgText, momentText, partyText, priceText, reservedForCustomers } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  source: 'supplier', supplier_id: '', contract_id: '', tank_id: '', from_tank_id: '', ticket_id: '', kg: '', unit_price: '', category: 'evo',
  origin_code: '', origin_specific: '', is_organic: false, certification: '', certification_name: '', ddt_number: '', ddt_date: '', notes: '',
})
const ORIGIN_CODES = Object.freeze(Array.from({ length: 14 }, (_, index) => String(index + 1)))
// the partite of a customer whose oil went back at once (T0A): what the mill can buy from them
const t0a = (ticket) => ['completed', 'collected'].includes(ticket.status) && ticket.batch?.completed_at && ['t0a', ''].includes(ticket.batch?.sian_mode ?? '')

// A bulk oil purchase (`oil-purchase-flyout`), by its source (`oil-purchase-source-<source>`):
// from a supplier (C0/C1/C2 into a tank of the mill, its category and origin declared), a
// customer's oil in a tank (T6 + C0), or part of the oil of a customer's milling given back at
// once (T0A + C0). A tank reserved to the customers' oil (`reserved_for: third_party`) is said in
// its option and, once it is where the oil goes (the tank chosen, else the customer's own tank),
// under the field (`oil-purchase-tank-reserved`) before saving. A 409 confirmation_required
// (origin_tank_mismatch, tank_reserved_mismatch) shows its warnings and asks a reason
// (`oil-purchase-confirm`), then the purchase is sent again with `acknowledge`; `oil-purchase-save`.
function OilPurchaseFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [form, setForm] = useState(EMPTY)
  const [tanks, setTanks] = useState([])
  const [tanksError, setTanksError] = useState(null)
  const [contracts, setContracts] = useState([])
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null) // the warnings asking a confirmation
  const [reason, setReason] = useState('')
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
    setConfirm(null)
  }

  useEffect(() => {
    const request = new AbortController()
    loadTanks({ signal: request.signal }).then((rows) => {
      setTanks(rows.filter((tank) => !tank.retired_at))
      setTanksError(null)
    }).catch((failure) => {
      if (failure?.name === 'AbortError') return
      setTanks([])
      setTanksError(errorText(failure, 'purchases.oil.tanks_failed'))
    })
    return () => request.abort()
  }, [])
  // the counterparty's bulk oil contracts, and its partite for a T0A purchase
  useEffect(() => {
    setContracts([])
    setTickets(null)
    if (!form.supplier_id) return undefined
    const request = new AbortController()
    loadContracts({ counterparty_id: form.supplier_id, subject: 'bulk_oil' }, { signal: request.signal }).then(setContracts).catch(() => setContracts([]))
    if (form.source === 'customer_milling') {
      apiFetch(`/customers/${form.supplier_id}/`, { signal: request.signal })
        .then((customer) => apiFetch(`/queue-tickets/?customer__customer_number=${encodeURIComponent(customer.customer_number)}&page_size=100`, { signal: request.signal }))
        .then((data) => setTickets((data?.results ?? data ?? []).filter(t0a)))
        .catch((failure) => {
          if (failure?.name !== 'AbortError') setTickets([])
        })
    }
    return () => request.abort()
  }, [form.supplier_id, form.source])

  const kg = decimalInput(form.kg, 2)
  const unitPrice = form.unit_price.trim() === '' ? null : decimalInput(form.unit_price, 4, { zero: true })
  const supplierSource = form.source === 'supplier'
  const valid = form.supplier_id && kg !== null && (form.unit_price.trim() === '' || unitPrice !== null)
    && (supplierSource ? Boolean(form.tank_id) : form.source === 'customer_tank' ? Boolean(form.from_tank_id) : Boolean(form.ticket_id && form.tank_id))
    && (!supplierSource || !form.certification || form.certification_name.trim() !== '')
    && (!confirm || reasonOk(reason))

  const bodyOf = () => {
    const body = { source: form.source, kg, ...(unitPrice !== null ? { unit_price: unitPrice } : {}), ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(form.contract_id ? { contract_id: Number(form.contract_id) } : {}) }
    if (supplierSource) {
      Object.assign(body, {
        supplier_id: Number(form.supplier_id), tank_id: Number(form.tank_id), category: form.category, is_organic: Boolean(form.is_organic),
        ...(form.certification ? { certification: form.certification, certification_name: form.certification_name.trim() } : {}),
        ...(form.origin_code ? { origin_code: form.origin_code, origin_specific: form.origin_specific.trim() } : {}),
        ...(form.ddt_number.trim() ? { ddt_number: form.ddt_number.trim() } : {}), ...(form.ddt_date ? { ddt_date: form.ddt_date } : {}),
      })
    } else if (form.source === 'customer_tank') {
      Object.assign(body, { customer_id: Number(form.supplier_id), from_tank_id: Number(form.from_tank_id), ...(form.tank_id ? { tank_id: Number(form.tank_id) } : {}) })
    } else {
      Object.assign(body, { customer_id: Number(form.supplier_id), ticket_id: Number(form.ticket_id), tank_id: Number(form.tank_id) })
    }
    if (confirm) Object.assign(body, { acknowledge: confirmationCodes(confirm), reason: reason.trim() })
    return body
  }

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    const body = bodyOf()
    const result = await write.run(paths.oilPurchases, body, (idempotencyKey) => recordOilPurchase(body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      if (result.error?.code === 'confirmation_required') {
        setConfirm(result.error.data?.warnings ?? [])
        setError(null)
        return
      }
      setError(errorText(result.error, 'purchases.oil.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const tankOptions = (empty) => [{ value: '', text: empty }, ...tanks.map((tank) => ({
    value: String(tank.id),
    text: [tank.code, tank.name, reservedForCustomers(tank) ? t('purchases.tanks.reserved_third_party') : null].filter(Boolean).join(' · '),
  }))]
  // where the oil goes: the tank chosen, else (a customer's oil bought where it is) the customer's tank
  const destinationId = form.tank_id || (form.source === 'customer_tank' ? form.from_tank_id : '')
  const destination = destinationId ? tanks.find((tank) => String(tank.id) === String(destinationId)) ?? null : null
  const field = (key, label, props = {}) => (
    <EuiFormRow label={label} isInvalid={props.isInvalid} helpText={props.help}>
      <EuiFieldText value={form[key]} onChange={(event) => set(key)(event.target.value)} disabled={write.busy} data-test-subj={`oil-purchase-${key.replace(/_/g, '-')}`}
        inputMode={props.inputMode} append={props.append} type={props.type} />
    </EuiFormRow>
  )

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="oil-purchase-title" data-test-subj="oil-purchase-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="m"><h2 id="oil-purchase-title">{t('purchases.oil.new_title')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="oil-purchase-form" onSubmit={submit} noValidate>
          <EuiFormRow fullWidth label={t('purchases.oil.source')}>
            <EuiButtonGroup legend={t('purchases.oil.source')} isFullWidth buttonSize={touch ? 'm' : 's'} idSelected={form.source}
              onChange={(id) => setForm({ ...EMPTY, source: id, supplier_id: form.supplier_id })}
              options={OIL_SOURCES.map((id) => ({ id, label: t(`purchases.oil_sources.${id}`), 'data-test-subj': `oil-purchase-source-${id}` }))}
              data-test-subj="oil-purchase-source" />
          </EuiFormRow>
          <EuiText size="xs" color="subdued"><p>{t(`purchases.oil.source_help.${form.source}`)}</p></EuiText>
          <EuiSpacer size="s" />
          <EuiFormRow fullWidth label={supplierSource ? t('purchases.common.supplier') : t('purchases.oil.customer')}>
            <CustomerComboBox value={form.supplier_id} onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="oil-purchase-supplier" />
          </EuiFormRow>
          {form.source === 'customer_milling' && form.supplier_id && (
            <EuiFormRow fullWidth label={t('purchases.oil.ticket')} helpText={tickets?.length === 0 ? t('purchases.oil.no_tickets') : undefined}>
              <EuiSelect fullWidth value={form.ticket_id} isLoading={tickets === null} onChange={(event) => set('ticket_id')(event.target.value)} data-test-subj="oil-purchase-ticket"
                options={[{ value: '', text: t('purchases.oil.choose_ticket') }, ...(tickets ?? []).map((ticket) => ({
                  value: String(ticket.id), text: `#${ticket.queue_number} · ${ticket.campaign ?? ''} · ${kgText(ticket.batch?.oil_kg)}`,
                }))]} />
            </EuiFormRow>
          )}
          <EuiFlexGroup gutterSize="m" wrap>
            {form.source === 'customer_tank' && (
              <EuiFlexItem style={{ minWidth: 180 }}>
                <EuiFormRow label={t('purchases.oil.from_tank')}>
                  <EuiSelect value={form.from_tank_id} onChange={(event) => set('from_tank_id')(event.target.value)} options={tankOptions(t('purchases.oil.choose_tank'))}
                    data-test-subj="oil-purchase-from-tank" />
                </EuiFormRow>
              </EuiFlexItem>
            )}
            <EuiFlexItem style={{ minWidth: 180 }}>
              <EuiFormRow label={t('purchases.oil.tank')} helpText={form.source === 'customer_tank' ? t('purchases.oil.same_tank_help') : undefined}>
                <EuiSelect value={form.tank_id} onChange={(event) => set('tank_id')(event.target.value)}
                  options={tankOptions(form.source === 'customer_tank' ? t('purchases.oil.same_tank') : t('purchases.oil.choose_tank'))} data-test-subj="oil-purchase-tank" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          {tanksError && <EuiCallOut size="s" color="danger" iconType="error" title={tanksError} data-test-subj="oil-purchase-tanks-error" />}
          {reservedForCustomers(destination) && (
            <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="oil-purchase-tank-reserved"
              title={t('purchases.tanks.reserved_warning', { tank: destination.code })}>
              <p>{t('purchases.tanks.reserved_purchase_help')}</p>
            </EuiCallOut>
          )}
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem style={{ minWidth: 140 }}>{field('kg', t('purchases.oil.kg'), { inputMode: 'decimal', append: 'kg', isInvalid: form.kg !== '' && kg === null })}</EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 140 }}>
              {field('unit_price', t('purchases.oil.unit_price'), { inputMode: 'decimal', append: '€/kg', isInvalid: form.unit_price.trim() !== '' && unitPrice === null, help: t('purchases.oil.unit_price_help') })}
            </EuiFlexItem>
          </EuiFlexGroup>
          {contracts.length > 0 && (
            <EuiFormRow fullWidth label={t('purchases.oil.contract')}>
              <EuiSelect fullWidth value={form.contract_id} onChange={(event) => set('contract_id')(event.target.value)} data-test-subj="oil-purchase-contract"
                options={[{ value: '', text: t('purchases.intakes.no_contract') }, ...contracts.map((item) => ({ value: String(item.id), text: item.number_text }))]} />
            </EuiFormRow>
          )}
          {supplierSource && (
            <>
              <EuiFlexGroup gutterSize="m" wrap>
                <EuiFlexItem style={{ minWidth: 180 }}>
                  <EuiFormRow label={t('purchases.oil.category')} helpText={t('purchases.oil.category_help')}>
                    <EuiSelect value={form.category} onChange={(event) => set('category')(event.target.value)} data-test-subj="oil-purchase-category"
                      options={CATEGORIES.map((value) => ({ value, text: t(`purchases.categories.${value}`) }))} />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem style={{ minWidth: 140 }}>
                  <EuiFormRow label={t('purchases.oil.origin')} helpText={t('purchases.oil.origin_help')}>
                    <EuiSelect value={form.origin_code} onChange={(event) => set('origin_code')(event.target.value)} data-test-subj="oil-purchase-origin"
                      options={[{ value: '', text: t('purchases.oil.origin_default') }, ...ORIGIN_CODES.map((value) => ({ value, text: value }))]} />
                  </EuiFormRow>
                </EuiFlexItem>
                {form.origin_code && <EuiFlexItem style={{ minWidth: 140 }}>{field('origin_specific', t('purchases.oil.origin_specific'))}</EuiFlexItem>}
              </EuiFlexGroup>
              <EuiFlexGroup gutterSize="m" wrap alignItems="center">
                <EuiFlexItem grow={false}>
                  <EuiSwitch label={t('purchases.oil.organic')} checked={form.is_organic} onChange={(event) => set('is_organic')(event.target.checked)} data-test-subj="oil-purchase-organic" />
                </EuiFlexItem>
                <EuiFlexItem style={{ minWidth: 120 }}>
                  <EuiFormRow label={t('purchases.oil.certification')}>
                    <EuiSelect value={form.certification} onChange={(event) => set('certification')(event.target.value)} data-test-subj="oil-purchase-certification"
                      options={CERTIFICATIONS.map((value) => ({ value, text: value ? value.toUpperCase() : t('purchases.common.none') }))} />
                  </EuiFormRow>
                </EuiFlexItem>
                {form.certification && <EuiFlexItem style={{ minWidth: 160 }}>{field('certification_name', t('purchases.oil.certification_name'))}</EuiFlexItem>}
              </EuiFlexGroup>
              <EuiFlexGroup gutterSize="m" wrap>
                <EuiFlexItem style={{ minWidth: 140 }}>{field('ddt_number', t('purchases.oil.ddt_number'))}</EuiFlexItem>
                <EuiFlexItem style={{ minWidth: 140 }}>{field('ddt_date', t('purchases.oil.ddt_date'), { type: 'date' })}</EuiFlexItem>
              </EuiFlexGroup>
            </>
          )}
          <EuiFormRow fullWidth label={t('purchases.common.notes')}>
            <EuiTextArea fullWidth rows={2} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="oil-purchase-notes" />
          </EuiFormRow>
          <ConfirmWarnings warnings={confirm} reason={reason} onReason={setReason} testSubj="oil-purchase-confirm" disabled={write.busy} />
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="oil-purchase-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="oil-purchase-cancel">{t('purchases.common.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="oil-purchase-form" fill isLoading={write.busy} isDisabled={!valid} css={target} data-test-subj="oil-purchase-save">
                {confirm ? t('purchases.common.confirm_and_save') : t('purchases.common.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Acquisti di olio" (`purchases-tab-oil`): the bulk oil bought (`oil-purchase-table`, rows
// `oil-purchase-row-<id>`) with source, counterparty, tank, kg, category, origin, price and amount;
// new (`oil-purchase-new`, purchases.write) and voided with a reason (`oil-purchase-void-<id>`:
// the movements reversed; 409 oil_purchase_paid, oil_purchase_invoiced).
export default function OilPurchasesTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'purchases.write')
  const load = useCallback((signal) => loadOilPurchases({ include_voided: includeVoided }, { signal }), [includeVoided])
  const list = useList(load)

  const columns = [
    { field: 'id', name: t('purchases.oil.number'), render: (id) => `#${id}` },
    { field: 'purchased_at', name: t('purchases.oil.purchased_at'), render: momentText },
    { field: 'source', name: t('purchases.oil.source'), render: (source) => t(`purchases.oil_sources.${source}`) },
    { field: 'supplier', name: t('purchases.common.counterparty'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'tank_code', name: t('purchases.oil.tank') },
    { field: 'kg', name: t('purchases.oil.kg'), render: (value) => kgText(value) },
    { field: 'category', name: t('purchases.oil.category'), render: (value) => (value ? t(`purchases.categories.${value}`, { defaultValue: value }) : '—') },
    { field: 'origin_code', name: t('purchases.oil.origin'), render: (value) => value || '—' },
    { field: 'unit_price', name: t('purchases.oil.unit_price'), render: priceText },
    { field: 'amount', name: t('purchases.oil.amount'), render: euroText },
    {
      field: 'actions', name: t('purchases.common.actions'), sortable: false,
      render: (_value, item) => (item.voided_at ? <EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge> : canWrite ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(item)} css={target} data-test-subj={`oil-purchase-void-${item.id}`}>
            {t('purchases.common.void')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('purchases.oil.description')}</p></EuiText></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="oil-purchase-include-voided" />
        </EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="oil-purchase-new">{t('purchases.oil.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <WarningsCallout warnings={warnings} testSubj="oil-purchase-warnings" />
      <div data-test-subj="oil-purchase-table">
        <DataTable
          tableId="purchases-oil"
          loading={list.loading && !list.loaded}
          error={list.error && list.items.length === 0 ? errorText(list.error, 'purchases.oil.load_failed') : undefined}
          onRetry={list.reload}
          items={list.items}
          columns={columns}
          rowHeader="id"
          caption={t('purchases.oil.caption')}
          searchProps={{ placeholder: t('purchases.oil.search') }}
          noItemsMessage={t('purchases.oil.empty')}
          rowProps={(item) => ({ 'data-test-subj': `oil-purchase-row-${item.id}` })}
        />
      </div>
      {creating && (
        <OilPurchaseFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            addToast({ title: t('purchases.oil.saved', { id: saved?.id, kg: kgText(saved?.kg) }), color: 'success' })
            list.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal danger testSubj="oil-purchase-void" title={t('purchases.oil.void_title', { id: voiding.id })} description={t('purchases.oil.void_help')}
          confirmText={t('purchases.common.void')} onCancel={() => setVoiding(null)}
          onConfirm={async (reason) => {
            const result = await write.run(paths.oilPurchaseVoid(voiding.id), { reason }, (idempotencyKey) => voidOilPurchase(voiding.id, reason, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.oil.void_failed'))
            setVoiding(null)
            addToast({ title: t('purchases.oil.voided', { id: result.data?.id }), color: 'success' })
            list.reload()
          }} />
      )}
    </>
  )
}
