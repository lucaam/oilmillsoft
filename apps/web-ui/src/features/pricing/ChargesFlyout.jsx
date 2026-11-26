import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiComboBox,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useDialog from '../../hooks/useDialog'
import { apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import { codeText, invoicedCharges } from '../einvoicing/einvoicingApi'
import { amountText, lineDescription, parseQuantity, quantityText, unitPriceText } from './pricingFormat'

// The charges of one partita (F3): its lines (automatic ones computed while open, all stored
// once closed), a manual line from the partita's price list, the total, closing (STAFF, with a
// confirmation) and reopening (ADMINS). Prices exclude VAT (C-5). Online only: prices and
// charges are never queued offline. A reopening refused because an e-invoice bills the charges
// (409 charges_invoiced, a draft too, wave G) names its state in the flyout (`charges-invoiced`)
// and opens it (`charges-invoiced-open`).
export default function ChargesFlyout({ ticket, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const offline = useOnlineOnly()
  const [charges, setCharges] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState([])
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  // a reopening refused because an e-invoice bills the charges (409 charges_invoiced, wave G):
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
      if (success) addToast({ title: success, color: 'success' })
      onChanged?.()
      return data
    } catch (err) {
      const billed = invoicedCharges(err)
      if (billed) setInvoiced(billed)
      else addToast({ title: describeError(err, t('price_list.charges.action_failed')), color: 'danger' })
      load()
      return null
    } finally {
      setBusy(false)
    }
  }

  const parsedQuantity = parseQuantity(quantity)
  const item = selected[0]?.value ?? null

  const addLine = async () => {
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
      setSelected([])
      setQuantity('')
      setNote('')
    }
  }

  const removeLine = (line) => run(() => apiFetch(`${base}${line.id}/`, { method: 'DELETE' }), t('price_list.charges.removed'))

  const closeCharges = async () => {
    const ok = await confirm(t('price_list.charges.close_confirm', { total: amountText(charges?.total) }), {
      title: t('price_list.charges.close_title'),
      confirmText: t('price_list.charges.close'),
    })
    if (ok) run(() => apiFetch(`${base}close/`, { method: 'POST' }), t('price_list.charges.closed'))
  }

  const reopenCharges = async () => {
    const ok = await confirm(t('price_list.charges.reopen_confirm'), {
      title: t('price_list.charges.reopen_title'),
      confirmText: t('price_list.charges.reopen'),
      danger: true,
    })
    if (ok) run(() => apiFetch(`${base}reopen/`, { method: 'POST' }), t('price_list.charges.reopened'))
  }

  const closed = Boolean(charges?.closed)
  const canAdd = Boolean(charges?.can_add) && can(user, 'charges.edit')
  const disabled = busy || offline.disabled

  const columns = [
    {
      field: 'description',
      name: t('price_list.charges.col_description'),
      render: (_value, line) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>{lineDescription(line, t)}</EuiFlexItem>
          {line.is_automatic && !line.minimum_applied && (
            <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('price_list.charges.badge_auto')}</EuiBadge></EuiFlexItem>
          )}
          {line.minimum_applied && (
            <EuiFlexItem grow={false}><EuiBadge color="warning">{t('price_list.charges.badge_minimum')}</EuiBadge></EuiFlexItem>
          )}
          {line.settled_in_oil && (
            <EuiFlexItem grow={false}><EuiBadge color="accent">{t('price_list.charges.badge_oil')}</EuiBadge></EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { field: 'quantity', name: t('price_list.charges.col_quantity'), align: 'right', render: (value, line) => quantityText(value, line.unit, t) },
    { field: 'unit_price', name: t('price_list.charges.col_unit_price'), align: 'right', render: (value, line) => unitPriceText(value, line.unit, t) },
    { field: 'amount', name: t('price_list.charges.col_amount'), align: 'right', render: (value) => amountText(value) },
    {
      name: '',
      width: '48px',
      render: (line) => (!closed && line.id && !line.is_automatic ? (
        <EuiButtonIcon
          iconType="trash"
          color="danger"
          aria-label={t('price_list.charges.remove')}
          isDisabled={disabled}
          onClick={() => removeLine(line)}
          data-test-subj="charges-line-delete"
        />
      ) : null),
    },
  ]

  const options = (charges?.available_items || []).map((option) => ({
    label: `${option.name} · ${unitPriceText(option.unit_price, option.unit, t)}`,
    value: option,
    'data-test-subj': `charges-item-option-${option.code}`,
  }))

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="charges-flyout-title" data-test-subj="charges-flyout">
      {dialog}
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="charges-flyout-title">{t('price_list.charges.title', { number })}</h2></EuiTitle>
        <EuiSpacer size="xs" />
        <EuiText size="s" color="subdued">
          <p>
            {charges?.price_list ? t('price_list.charges.price_list', { name: charges.price_list.name }) : charges ? t('price_list.charges.no_price_list') : ''}
            {' · '}
            <span data-test-subj="charges-vat-mode">
              {charges?.prices_include_vat === false ? t('price_list.charges.vat_excluded') : t('price_list.charges.vat_included')}
            </span>
          </p>
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="charges-load-error" />}
        {invoiced && (
          <>
            <EuiCallOut color="warning" iconType="document" size="s" onDismiss={() => setInvoiced(null)} data-test-subj="charges-invoiced"
              title={codeText('charges_invoiced', { einvoice_status: invoiced.status })}>
              {invoiced.einvoiceId && (
                <EInvoiceLink id={invoiced.einvoiceId} onNavigate={onClose} data-test-subj="charges-invoiced-open">{t('einvoicing.link.open')}</EInvoiceLink>
              )}
            </EuiCallOut>
            <EuiSpacer size="s" />
          </>
        )}
        {!charges && !loadError && <EuiSkeletonText lines={4} />}
        {charges && (
          <>
            {closed && (
              <>
                <EuiCallOut color="success" iconType="lock" size="s" data-test-subj="charges-closed-callout"
                  title={t('price_list.charges.closed_info', { date: formatDateTime(charges.closed_at), user: charges.closed_by || '—' })} />
                <EuiSpacer size="m" />
              </>
            )}
            <EuiBasicTable
              tableCaption={t('price_list.charges.lines')}
              items={charges.lines}
              columns={columns}
              rowProps={(line) => ({ 'data-test-subj': `charges-line charges-line-${line.kind}` })}
              noItemsMessage={t('price_list.charges.no_lines')}
              data-test-subj="charges-lines"
            />
            <EuiSpacer size="m" />
            <EuiStat
              title={amountText(charges.total)}
              description={t('price_list.charges.total')}
              titleSize="m"
              textAlign="right"
              data-test-subj="charges-total"
            />
            {/* review C2: what the customer owes is gross; with prices without VAT it differs */}
            {charges.prices_include_vat === false && (
              <EuiText size="s" textAlign="right" data-test-subj="charges-total-gross">
                <p>
                  {charges.total_gross != null
                    ? t('price_list.charges.total_gross', { amount: amountText(charges.total_gross), vat: amountText(charges.vat_total) })
                    : t('price_list.charges.total_gross_unknown')}
                </p>
              </EuiText>
            )}
            {charges.prices_include_vat !== false && charges.vat_total != null && (
              <EuiText size="xs" color="subdued" textAlign="right" data-test-subj="charges-vat-included">
                <p>{t('price_list.charges.vat_included_amount', { amount: amountText(charges.vat_total) })}</p>
              </EuiText>
            )}
            {canAdd && (
              <>
                <EuiSpacer size="m" />
                <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap>
                  <EuiFlexItem grow={2} style={{ minWidth: 220 }}>
                    <EuiFormRow label={t('price_list.charges.item')} fullWidth>
                      <EuiComboBox
                        fullWidth
                        singleSelection={{ asPlainText: true }}
                        placeholder={t('price_list.charges.item_placeholder')}
                        options={options}
                        selectedOptions={selected}
                        onChange={setSelected}
                        isDisabled={disabled}
                        data-test-subj="charges-item"
                      />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem grow={1} style={{ minWidth: 120 }}>
                    <EuiFormRow label={t('price_list.charges.quantity')} isInvalid={quantity !== '' && !parsedQuantity}>
                      <EuiFieldNumber
                        min={0}
                        step={0.001}
                        value={quantity}
                        onChange={(event) => setQuantity(event.target.value)}
                        isInvalid={quantity !== '' && !parsedQuantity}
                        append={item ? t(`price_list.units.${item.unit}`) : undefined}
                        disabled={disabled}
                        data-test-subj="charges-qty"
                      />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
                <EuiFormRow label={t('price_list.charges.note')} fullWidth>
                  <EuiFieldText fullWidth maxLength={80} value={note} onChange={(event) => setNote(event.target.value)}
                    disabled={disabled} data-test-subj="charges-note" />
                </EuiFormRow>
                <EuiSpacer size="s" />
                <EuiButton iconType="plusInCircle" onClick={addLine} isLoading={busy}
                  isDisabled={disabled || !item || !parsedQuantity} data-test-subj="charges-add">
                  {t('price_list.charges.add')}
                </EuiButton>
                {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="charges-flyout-close">{t('price_list.charges.close_flyout')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            {charges && !closed && canAdd && (
              <EuiButton fill iconType="lock" onClick={closeCharges} isDisabled={disabled} data-test-subj="charges-close">
                {t('price_list.charges.close')}
              </EuiButton>
            )}
            {charges && closed && can(user, 'charges.reopen') && (
              <EuiButton color="warning" iconType="lockOpen" onClick={reopenCharges} isDisabled={disabled} data-test-subj="charges-reopen">
                {t('price_list.charges.reopen')}
              </EuiButton>
            )}
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
