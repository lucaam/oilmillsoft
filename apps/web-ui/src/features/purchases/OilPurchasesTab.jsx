import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, Input, Loader, NativeSelect, SimpleGrid, Stack, TextInput, Textarea } from '@mantine/core'
import { IconPlus, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge, notify, useConfirmation } from '../../ui'
import { ConfirmWarnings, WarningsCallout, reasonOk } from './Warnings'
import {
  CATEGORIES, CERTIFICATIONS, OIL_SOURCES, REASON_MAX, REASON_MIN, confirmationCodes, errorText, loadContracts, loadOilPurchases, loadTanks, paths,
  recordOilPurchase, voidOilPurchase,
} from './purchasesApi'
import { decimalInput, euroText, kgText, momentText, partyText, priceText, reservedForCustomers } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  source: 'supplier', supplier_id: '', purchased_at: '', contract_id: '', tank_id: '', from_tank_id: '', ticket_id: '', kg: '', unit_price: '', category: 'evo',
  origin_code: '', origin_specific: '', is_organic: false, certification: '', certification_name: '', ddt_number: '', ddt_date: '', notes: '',
})
const ORIGIN_CODES = Object.freeze(Array.from({ length: 14 }, (_, index) => String(index + 1)))
// the partite of a customer whose oil went back at once (T0A): what the mill can buy from them
const t0a = (ticket) => ['completed', 'collected'].includes(ticket.status) && ticket.batch?.completed_at && ['t0a', ''].includes(ticket.batch?.sian_mode ?? '')

// A bulk oil purchase, by its source: from a supplier (C0/C1/C2 into a tank of the mill, its category
// and origin declared), a customer's oil in a tank (T6 + C0), or part of the oil of a customer's
// milling given back at once (T0A + C0). A tank reserved to the customers' oil is said in its option
// and, once it is where the oil goes, under the field. A 409 confirmation_required shows its
// warnings and asks a reason, then the armed button sends the purchase again with `acknowledge`.
function OilPurchaseFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [form, setForm] = useState(EMPTY)
  const [tanks, setTanks] = useState([])
  const [tanksError, setTanksError] = useState(null)
  const [contracts, setContracts] = useState([])
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState(null)
  const [dayError, setDayError] = useState(null)
  const [confirm, setConfirm] = useState(null) // the warnings asking a confirmation
  const confirmation = useConfirmation(confirm)
  const [reason, setReason] = useState('')
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
    setDayError(null)
    setConfirm(null)
  }
  const setText = (key) => (event) => set(key)(event.currentTarget.value)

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
      // a naive time is the mill's local one for the server; none: now
      ...(form.purchased_at ? { purchased_at: form.purchased_at } : {}),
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
        confirmation.ask(() => {
          setConfirm(result.error.data?.warnings ?? [])
          setError(null)
        })
        return
      }
      if (result.error?.data?.field === 'purchased_at') setDayError(errorText(result.error, 'purchases.oil.failed'))
      else setError(errorText(result.error, 'purchases.oil.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const tankOptions = (empty) => [{ value: '', label: empty }, ...tanks.map((tank) => ({
    value: String(tank.id),
    label: [tank.code, tank.name, reservedForCustomers(tank) ? t('purchases.tanks.reserved_third_party') : null].filter(Boolean).join(' · '),
  }))]
  // where the oil goes: the tank chosen, else (a customer's oil bought where it is) the customer's tank
  const destinationId = form.tank_id || (form.source === 'customer_tank' ? form.from_tank_id : '')
  const destination = destinationId ? tanks.find((tank) => String(tank.id) === String(destinationId)) ?? null : null
  const subject = (key) => `oil-purchase-${key.replace(/_/g, '-')}`

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="oil-purchase-cancel">{t('purchases.common.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" {...(confirm ? { onClick: () => submit() } : { type: 'submit', form: 'oil-purchase-form' })} loading={write.busy}
          disabled={!valid || (Boolean(confirm) && !confirmation.armed)} data-test-subj="oil-purchase-save">
          {confirm ? t('purchases.common.confirm_and_save') : t('purchases.common.save')}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer opened title={t('purchases.oil.new_title')} onClose={onClose} busy={write.busy} footer={footer} data-test-subj="oil-purchase-flyout">
      {/* with a question pending, Enter sends nothing: only the footer's button confirms */}
      <form id="oil-purchase-form" onSubmit={confirmation.guardSubmit(submit)} noValidate>
        <Stack gap="md">
          <Input.Wrapper label={t('purchases.oil.source')} description={t(`purchases.oil.source_help.${form.source}`)} inputWrapperOrder={['label', 'input', 'description']}>
            <Group role="group" gap="xs" aria-label={t('purchases.oil.source')} my={4} data-test-subj="oil-purchase-source">
              {OIL_SOURCES.map((id) => (
                <Button key={id} variant={form.source === id ? 'light' : 'default'} aria-pressed={form.source === id}
                  onClick={() => setForm({ ...EMPTY, source: id, supplier_id: form.supplier_id, purchased_at: form.purchased_at })} data-test-subj={`oil-purchase-source-${id}`}>
                  {t(`purchases.oil_sources.${id}`)}
                </Button>
              ))}
            </Group>
          </Input.Wrapper>
          <CustomerPicker label={supplierSource ? t('purchases.common.supplier') : t('purchases.oil.customer')} withAsterisk value={form.supplier_id}
            onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="oil-purchase-supplier" />
          <DateField withTime label={t('purchases.oil.purchased_at_field')} description={t('purchases.oil.purchased_at_help')} max={`${millToday()}T23:59`}
            value={form.purchased_at} onChange={set('purchased_at')} error={dayError} disabled={write.busy} data-test-subj="oil-purchase-purchased-at" />
          {form.source === 'customer_milling' && form.supplier_id && (
            <NativeSelect label={t('purchases.oil.ticket')} description={tickets?.length === 0 ? t('purchases.oil.no_tickets') : undefined}
              rightSection={tickets === null ? <Loader size="xs" /> : undefined} value={form.ticket_id} onChange={setText('ticket_id')}
              data-test-subj="oil-purchase-ticket"
              data={[{ value: '', label: t('purchases.oil.choose_ticket') }, ...(tickets ?? []).map((ticket) => ({
                value: String(ticket.id), label: `#${ticket.queue_number} · ${ticket.campaign ?? ''} · ${kgText(ticket.batch?.oil_kg)}`,
              }))]} />
          )}
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            {form.source === 'customer_tank' && (
              <NativeSelect label={t('purchases.oil.from_tank')} value={form.from_tank_id} onChange={setText('from_tank_id')}
                data={tankOptions(t('purchases.oil.choose_tank'))} data-test-subj="oil-purchase-from-tank" />
            )}
            <NativeSelect label={t('purchases.oil.tank')} description={form.source === 'customer_tank' ? t('purchases.oil.same_tank_help') : undefined}
              value={form.tank_id} onChange={setText('tank_id')}
              data={tankOptions(form.source === 'customer_tank' ? t('purchases.oil.same_tank') : t('purchases.oil.choose_tank'))} data-test-subj="oil-purchase-tank" />
          </SimpleGrid>
          <ErrorAlert error={tanksError} data-test-subj="oil-purchase-tanks-error" />
          {reservedForCustomers(destination) && (
            <Notice tone="warning" title={t('purchases.tanks.reserved_warning', { tank: destination.code })} data-test-subj="oil-purchase-tank-reserved">
              {t('purchases.tanks.reserved_purchase_help')}
            </Notice>
          )}
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            <DecimalInput label={t('purchases.oil.kg')} withAsterisk unit="kg" value={form.kg} onChange={set('kg')}
              error={form.kg !== '' && kg === null ? t('purchases.common.invalid_value') : null} disabled={write.busy} data-test-subj={subject('kg')} />
            <DecimalInput label={t('purchases.oil.unit_price')} description={t('purchases.oil.unit_price_help')} unit="€/kg" value={form.unit_price} onChange={set('unit_price')}
              error={form.unit_price.trim() !== '' && unitPrice === null ? t('purchases.common.invalid_price') : null} disabled={write.busy} data-test-subj={subject('unit_price')} />
          </SimpleGrid>
          {contracts.length > 0 && (
            <NativeSelect label={t('purchases.oil.contract')} value={form.contract_id} onChange={setText('contract_id')} data-test-subj="oil-purchase-contract"
              data={[{ value: '', label: t('purchases.intakes.no_contract') }, ...contracts.map((item) => ({ value: String(item.id), label: item.number_text }))]} />
          )}
          {supplierSource && (
            <>
              <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
                <NativeSelect label={t('purchases.oil.category')} description={t('purchases.oil.category_help')} value={form.category} onChange={setText('category')}
                  data-test-subj="oil-purchase-category" data={CATEGORIES.map((value) => ({ value, label: t(`purchases.categories.${value}`) }))} />
                <NativeSelect label={t('purchases.oil.origin')} description={t('purchases.oil.origin_help')} value={form.origin_code} onChange={setText('origin_code')}
                  data-test-subj="oil-purchase-origin" data={[{ value: '', label: t('purchases.oil.origin_default') }, ...ORIGIN_CODES.map((value) => ({ value, label: value }))]} />
                {form.origin_code && (
                  <TextInput label={t('purchases.oil.origin_specific')} value={form.origin_specific} onChange={setText('origin_specific')} disabled={write.busy}
                    data-test-subj={subject('origin_specific')} />
                )}
              </SimpleGrid>
              <Checkbox label={t('purchases.oil.organic')} checked={form.is_organic} onChange={(event) => set('is_organic')(event.currentTarget.checked)}
                data-test-subj="oil-purchase-organic" />
              <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
                <NativeSelect label={t('purchases.oil.certification')} value={form.certification} onChange={setText('certification')} data-test-subj="oil-purchase-certification"
                  data={CERTIFICATIONS.map((value) => ({ value, label: value ? value.toUpperCase() : t('purchases.common.none') }))} />
                {form.certification && (
                  <TextInput label={t('purchases.oil.certification_name')} withAsterisk value={form.certification_name} onChange={setText('certification_name')}
                    disabled={write.busy} data-test-subj={subject('certification_name')} />
                )}
              </SimpleGrid>
              <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
                <TextInput label={t('purchases.oil.ddt_number')} value={form.ddt_number} onChange={setText('ddt_number')} disabled={write.busy} data-test-subj={subject('ddt_number')} />
                <DateField label={t('purchases.oil.ddt_date')} value={form.ddt_date} onChange={set('ddt_date')} disabled={write.busy} data-test-subj={subject('ddt_date')} />
              </SimpleGrid>
            </>
          )}
          <Textarea label={t('purchases.common.notes')} autosize minRows={2} value={form.notes} onChange={setText('notes')} data-test-subj="oil-purchase-notes" />
          <ConfirmWarnings warnings={confirm} confirmation={confirmation} reason={reason} onReason={setReason} testSubj="oil-purchase-confirm" disabled={write.busy} />
          <ErrorAlert error={error} data-test-subj="oil-purchase-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// "#12" and, when voided, its badge
export function VoidedNumber({ id, voided }) {
  const { t } = useTranslation()
  return (
    <Group gap={6} wrap="nowrap">
      <span>{`#${id}`}</span>
      {voided && <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>}
    </Group>
  )
}

// "Acquisti di olio": the bulk oil bought, with source, counterparty, tank, kg, category, origin, price
// and amount; new (purchases.write) and voided with a reason (the movements reversed; 409
// oil_purchase_paid, oil_purchase_invoiced).
export default function OilPurchasesTab({ user }) {
  const { t } = useTranslation()
  const write = useWrite()
  const offline = useOnlineOnly()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'purchases.write')
  const load = useCallback((signal) => loadOilPurchases({ include_voided: includeVoided }, { signal }), [includeVoided])
  const list = useList(load)

  const voidIt = async (reason) => {
    const result = await write.run(paths.oilPurchaseVoid(voiding.id), { reason }, (idempotencyKey) => voidOilPurchase(voiding.id, reason, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) throw errorText(result.error, 'purchases.oil.void_failed')
    setVoiding(null)
    notify.success(t('purchases.oil.voided', { id: result.data?.id }))
    list.reload()
  }

  const columns = [
    { field: 'id', name: t('purchases.oil.number'), render: (id, item) => <VoidedNumber id={id} voided={item.voided_at} /> },
    { field: 'purchased_at', name: t('purchases.oil.purchased_at'), render: momentText },
    { field: 'source', name: t('purchases.oil.source'), render: (source) => t(`purchases.oil_sources.${source}`), defaultHidden: true },
    { field: 'supplier', name: t('purchases.common.counterparty'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'tank_code', name: t('purchases.oil.tank') },
    { field: 'kg', name: t('purchases.oil.kg'), align: 'right', render: (value) => kgText(value) },
    { field: 'category', name: t('purchases.oil.category'), render: (value) => (value ? t(`purchases.categories.${value}`, { defaultValue: value }) : '—') },
    { field: 'origin_code', name: t('purchases.oil.origin'), render: (value) => value || '—', defaultHidden: true },
    { field: 'unit_price', name: t('purchases.oil.unit_price'), align: 'right', render: priceText, defaultHidden: true },
    { field: 'amount', name: t('purchases.oil.amount'), align: 'right', render: euroText },
  ]

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          data-test-subj="oil-purchase-include-voided" />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="oil-purchase-new">{t('purchases.oil.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <WarningsCallout warnings={warnings} testSubj="oil-purchase-warnings" />
      <Box data-test-subj="oil-purchase-table">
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
          actions={canWrite ? [{
            name: t('purchases.common.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button',
            available: (item) => !item.voided_at, enabled: () => !offline.disabled, onClick: (item) => setVoiding(item), 'data-test-subj': (item) => `oil-purchase-void-${item.id}`,
          }] : undefined}
          rowProps={(item) => ({ 'data-test-subj': `oil-purchase-row-${item.id}` })}
        />
      </Box>
      {creating && (
        <OilPurchaseFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            notify.success(t('purchases.oil.saved', { id: saved?.id, kg: kgText(saved?.kg) }))
            list.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal testSubj="oil-purchase-void" title={t('purchases.oil.void_title', { id: voiding.id })} description={t('purchases.oil.void_help')}
          label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')} minLength={REASON_MIN} maxLength={REASON_MAX}
          onClose={() => setVoiding(null)} onConfirm={voidIt} />
      )}
    </Stack>
  )
}
