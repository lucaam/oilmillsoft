import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Group, Select, Skeleton, Stack, Table, Text, TextInput, VisuallyHidden } from '@mantine/core'
import { IconLock, IconLockOpen, IconPlus, IconTrash } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatDateTime } from '../../lib/format'
import { apiFetch, describeError } from '../../lib/api'
import undoStore, { withUndo } from '../../lib/undoStore'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ConfirmModal, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge, notify } from '../../ui'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import { codeText, invoicedCharges } from '../einvoicing/einvoicingApi'
import { amountText, lineDescription, parseQuantity, quantityText, unitPriceText } from './pricingFormat'

// The charges of one partita: its lines (automatic ones computed while open, all stored once
// closed), a manual line from the partita's price list, the total, closing (STAFF, after a
// confirmation) and reopening (ADMINS). Online only: prices and charges are never queued
// offline. A reopening refused because an e-invoice bills the charges (409 charges_invoiced, a
// draft too) says so here, with the link to the invoice.
export default function ChargesFlyout({ ticket, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [charges, setCharges] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState(null) // the item of the price list, by id
  const [question, setQuestion] = useState(null) // 'close' | 'reopen'
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  // a reopening refused because an e-invoice bills the charges (409 charges_invoiced):
  // { einvoiceId, status }, said here with the link to the invoice
  const [invoiced, setInvoiced] = useState(null)
  const base = `/queue-tickets/${ticket.id}/charges/`
  const number = ticket.queue_number ?? ticket.id

  const load = useCallback(async () => {
    try {
      setCharges(await apiFetch(base))
      setLoadError('')
    } catch (err) {
      setLoadError(describeError(err, t('price_list.charges.load_failed')))
    }
  }, [base, t])

  useEffect(() => { load() }, [load])

  // a mutation: the new charges come back in the response
  const run = async (request, success) => {
    setBusy(true)
    setInvoiced(null)
    try {
      const data = await request()
      setCharges(data)
      if (success) notify.success(success)
      onChanged?.()
      return data
    } catch (err) {
      const billed = invoicedCharges(err)
      if (billed) setInvoiced(billed)
      else notify.error(err, t('price_list.charges.action_failed'))
      load()
      return null
    } finally {
      setBusy(false)
    }
  }

  const parsedQuantity = parseQuantity(quantity)
  const item = (charges?.available_items || []).find((option) => String(option.id) === selectedId) ?? null

  const addLine = () => withUndo(async () => {
    if (!item || !parsedQuantity) return
    const data = await run(
      () => apiFetch(base, { method: 'POST', body: { item_id: item.id, quantity: parsedQuantity, note: note.trim() } }),
      t('price_list.charges.added'),
    )
    if (data?.line?.id) {
      // the undo of an addition is the DELETE of the line, registered after the ok only
      undoStore.setLastAction({
        type: 'charges_line_add',
        page: 'queue',
        description: t('price_list.charges.undo_add', { description: data.line.description, number }),
        undo: { endpoint: `${base}${data.line.id}/`, method: 'DELETE' },
      })
      setSelectedId(null)
      setQuantity('')
      setNote('')
    }
  })

  const removeLine = (line) => run(() => apiFetch(`${base}${line.id}/`, { method: 'DELETE' }), t('price_list.charges.removed'))

  const closeCharges = () => run(() => apiFetch(`${base}close/`, { method: 'POST' }), t('price_list.charges.closed'))
  const reopenCharges = () => run(() => apiFetch(`${base}reopen/`, { method: 'POST' }), t('price_list.charges.reopened'))

  const closed = Boolean(charges?.closed)
  const canAdd = Boolean(charges?.can_add) && can(user, 'charges.edit')
  const disabled = busy || offline.disabled
  const options = (charges?.available_items || []).map((option) => ({
    value: String(option.id),
    label: `${option.name} · ${unitPriceText(option.unit_price, option.unit, t)}`,
  }))
  const codeOf = (value) => charges?.available_items?.find((option) => String(option.id) === value)?.code

  const footer = (
    <Group justify="space-between">
      <Button variant="default" onClick={onClose} data-test-subj="charges-flyout-close">{t('price_list.charges.close_flyout')}</Button>
      {charges && !closed && canAdd && (
        <Button variant="filled" leftSection={<IconLock size={16} />} onClick={() => setQuestion('close')} disabled={disabled} data-test-subj="charges-close">
          {t('price_list.charges.close')}
        </Button>
      )}
      {charges && closed && can(user, 'charges.reopen') && (
        <Button color="yellow" leftSection={<IconLockOpen size={16} />} onClick={() => setQuestion('reopen')} disabled={disabled} data-test-subj="charges-reopen">
          {t('price_list.charges.reopen')}
        </Button>
      )}
    </Group>
  )

  const subtitle = (
    <>
      {charges?.price_list ? t('price_list.charges.price_list', { name: charges.price_list.name }) : charges ? t('price_list.charges.no_price_list') : ''}
      {' · '}
      <span data-test-subj="charges-vat-mode">
        {charges?.prices_include_vat === false ? t('price_list.charges.vat_excluded') : t('price_list.charges.vat_included')}
      </span>
    </>
  )

  return (
    <>
      <FormDrawer title={t('price_list.charges.title', { number })} subtitle={subtitle} size="md" onClose={onClose} footer={footer} data-test-subj="charges-flyout">
        <ErrorAlert error={loadError} data-test-subj="charges-load-error" />
        {invoiced && (
          <Notice tone="warning" withCloseButton onClose={() => setInvoiced(null)}
            title={codeText('charges_invoiced', { einvoice_status: invoiced.status })} data-test-subj="charges-invoiced">
            {invoiced.einvoiceId && (
              <EInvoiceLink id={invoiced.einvoiceId} onNavigate={onClose} data-test-subj="charges-invoiced-open">{t('einvoicing.link.open')}</EInvoiceLink>
            )}
          </Notice>
        )}
        {!charges && !loadError && <Stack gap="xs">{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={14} />)}</Stack>}
        {charges && (
          <>
            {closed && (
              <Group gap={6} wrap="nowrap" c="dimmed" data-test-subj="charges-closed-callout">
                <IconLock size={16} aria-hidden />
                <Text size="sm">{t('price_list.charges.closed_info', { date: formatDateTime(charges.closed_at), user: charges.closed_by || '—' })}</Text>
              </Group>
            )}
            <Table.ScrollContainer minWidth={480} type="native">
              <Table verticalSpacing={6} fz="sm" tabularNums data-test-subj="charges-lines">
                <caption><VisuallyHidden>{t('price_list.charges.lines')}</VisuallyHidden></caption>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('price_list.charges.col_description')}</Table.Th>
                    <Table.Th ta="right">{t('price_list.charges.col_quantity')}</Table.Th>
                    <Table.Th ta="right">{t('price_list.charges.col_unit_price')}</Table.Th>
                    <Table.Th ta="right">{t('price_list.charges.col_amount')}</Table.Th>
                    <Table.Th w={48} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {charges.lines.length === 0 && (
                    <Table.Tr><Table.Td colSpan={5}><Text size="sm" c="dimmed">{t('price_list.charges.no_lines')}</Text></Table.Td></Table.Tr>
                  )}
                  {charges.lines.map((line, index) => (
                    <Table.Tr key={line.id ?? `${line.kind}-${index}`} data-test-subj={`charges-line charges-line-${line.kind}`}>
                      <Table.Td>
                        <Group gap={6} wrap="wrap">
                          <span>{lineDescription(line, t)}</span>
                          {line.is_automatic && !line.minimum_applied && <StatusBadge size="sm" variant="outline">{t('price_list.charges.badge_auto')}</StatusBadge>}
                          {line.minimum_applied && <StatusBadge size="sm" tone="warning">{t('price_list.charges.badge_minimum')}</StatusBadge>}
                          {line.settled_in_oil && <StatusBadge size="sm" tone="secondary">{t('price_list.charges.badge_oil')}</StatusBadge>}
                        </Group>
                      </Table.Td>
                      <Table.Td ta="right">{quantityText(line.quantity, line.unit, t)}</Table.Td>
                      <Table.Td ta="right">{unitPriceText(line.unit_price, line.unit, t)}</Table.Td>
                      <Table.Td ta="right">{amountText(line.amount)}</Table.Td>
                      <Table.Td>
                        {!closed && line.id && !line.is_automatic ? (
                          <ActionIcon variant="subtle" color="red" aria-label={t('price_list.charges.remove')} disabled={disabled} onClick={() => removeLine(line)}
                            data-test-subj="charges-line-delete">
                            <IconTrash size={18} />
                          </ActionIcon>
                        ) : null}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            <Stack gap={2} align="flex-end">
              <Text size="xs" c="dimmed">{t('price_list.charges.total')}</Text>
              <Text size="xl" fw={700} data-test-subj="charges-total">{amountText(charges.total)}</Text>
              {/* what the customer owes is gross; with prices without VAT it differs */}
              {charges.prices_include_vat === false && (
                <Text size="sm" data-test-subj="charges-total-gross">
                  {charges.total_gross != null
                    ? t('price_list.charges.total_gross', { amount: amountText(charges.total_gross), vat: amountText(charges.vat_total) })
                    : t('price_list.charges.total_gross_unknown')}
                </Text>
              )}
              {charges.prices_include_vat !== false && charges.vat_total != null && (
                <Text size="xs" c="dimmed" data-test-subj="charges-vat-included">{t('price_list.charges.vat_included_amount', { amount: amountText(charges.vat_total) })}</Text>
              )}
            </Stack>
            {canAdd && (
              <Stack gap="sm">
                <Group gap="sm" align="flex-start" wrap="wrap">
                  <Select
                    flex="2 1 14rem"
                    label={t('price_list.charges.item')}
                    placeholder={t('price_list.charges.item_placeholder')}
                    searchable
                    data={options}
                    value={selectedId}
                    onChange={setSelectedId}
                    disabled={disabled}
                    renderOption={({ option }) => <span data-test-subj={`charges-item-option-${codeOf(option.value)}`}>{option.label}</span>}
                    data-test-subj="charges-item"
                  />
                  <DecimalInput flex="1 1 8rem" label={t('price_list.charges.quantity')} value={quantity} onChange={setQuantity}
                    error={quantity !== '' && !parsedQuantity} unit={item ? t(`price_list.units.${item.unit}`) : undefined} disabled={disabled}
                    data-test-subj="charges-qty" />
                </Group>
                <TextInput label={t('price_list.charges.note')} maxLength={80} value={note} onChange={(event) => setNote(event.currentTarget.value)}
                  disabled={disabled} data-test-subj="charges-note" />
                <Group>
                  <Button variant="default" leftSection={<IconPlus size={16} />} onClick={addLine} loading={busy} disabled={disabled || !item || !parsedQuantity}
                    data-test-subj="charges-add">
                    {t('price_list.charges.add')}
                  </Button>
                </Group>
                {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
              </Stack>
            )}
          </>
        )}
      </FormDrawer>
      {question === 'close' && (
        <ConfirmModal title={t('price_list.charges.close_title')} confirmLabel={t('price_list.charges.close')} onClose={() => setQuestion(null)}
          onConfirm={() => { setQuestion(null); closeCharges() }}>
          {t('price_list.charges.close_confirm', { total: amountText(charges?.total) })}
        </ConfirmModal>
      )}
      {question === 'reopen' && (
        <ConfirmModal title={t('price_list.charges.reopen_title')} confirmLabel={t('price_list.charges.reopen')} danger onClose={() => setQuestion(null)}
          onConfirm={() => { setQuestion(null); reopenCharges() }}>
          {t('price_list.charges.reopen_confirm')}
        </ConfirmModal>
      )}
    </>
  )
}
