import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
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
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { capacityText, lineLiters, litersText, parseUnits, sumLiters } from '../bottling/bottlingModel'
import { attemptKeys, kgText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { loadFormats, loadMillLots, loadMovements, loadTmcProposal, recordMillLot, recordMovement, recordSale, reverseMovement } from './labelsApi'
import { CATEGORIES, OFFICE_KINDS, REASON_KINDS, dayText, labelsErrorText, labelsWarningText, reasonValid } from './labelsModel'

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const KG = /^\d{1,7}([.,]\d{1,2})?$/

function Warnings({ warnings, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <EuiCallOut size="s" color="warning" iconType="warning" title={t('labels.warnings_title')} data-test-subj={testSubj}>
      <ul>{warnings.map((warning, index) => <li key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{labelsWarningText(t, warning)}</li>)}</ul>
    </EuiCallOut>
  )
}

// A lot of the mill's own oil (`mill-lot-flyout`, `mill-lot-<field>`, `mill-lot-save`): an L (or
// an L1 to label later) from the mill's oil in a tank, the TMC proposed by the policy
// (`mill-lot-best-before`, 18 months: a practice), the harvest campaign when all of one harvest.
function MillLotFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const { active: tanks } = useStockTanks()
  const [formats, setFormats] = useState([])
  const [form, setForm] = useState({ tank_id: '', bulk_kg: '', category: 'evo', labelled: true, best_before: '', harvest_campaign: '', units: {} })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [pending, setPending] = useState(null)
  const keys = useRef(attemptKeys())

  useEffect(() => {
    const request = new AbortController()
    loadFormats({ signal: request.signal }).then(setFormats).catch(() => {})
    loadTmcProposal(today(), { signal: request.signal })
      .then((proposal) => setForm((previous) => (previous.best_before ? previous : { ...previous, best_before: proposal.best_before }))).catch(() => {})
    return () => request.abort()
  }, [])

  const millTanks = tanks.filter((tank) => (tank.owners || []).some((owner) => owner.customer_id == null && Number(owner.kg) > 0))
  const lines = formats.map((format) => ({ format, units: parseUnits(form.units[format.id]) })).filter((line) => line.units)
  const liters = sumLiters(lines.map((line) => lineLiters(line.format.capacity_liters, line.units)))
  const valid = form.tank_id !== '' && KG.test(form.bulk_kg.trim()) && lines.length > 0 && (!form.harvest_campaign || /^\d{4}\/\d{4}$/.test(form.harvest_campaign))

  const submit = async (event, acknowledge = []) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const body = {
      tank_id: Number(form.tank_id), bulk_kg: form.bulk_kg.trim().replace(',', '.'), category: form.category, labelled: form.labelled,
      best_before: form.best_before || null, harvest_campaign: form.harvest_campaign.trim(),
      lines: lines.map((line) => ({ format_id: line.format.id, units: line.units })), acknowledge,
    }
    try {
      const answer = await recordMillLot(body, { idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      setWarnings(answer.warnings || [])
      onSaved(answer)
      if (!(answer.warnings || []).length) onClose()
      else setPending(answer)
    } catch (failure) {
      keys.current.settle(failure)
      if (failure instanceof ApiError && failure.code === 'confirmation_required') setWarnings(failure.data?.warnings || [])
      setError(labelsErrorText(t, failure, 'labels.stock.lot_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="mill-lot-title" data-test-subj="mill-lot-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="mill-lot-title">{t('labels.stock.lot_new_title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued"><p>{t('labels.stock.lot_new_help')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {pending ? (
          <>
            <EuiCallOut color="success" iconType="check" title={t('labels.stock.lot_done', { lot: pending.lot_code })} data-test-subj="mill-lot-done" />
            <EuiSpacer size="m" />
            <Warnings warnings={warnings} testSubj="mill-lot-warnings" />
          </>
        ) : (
          <EuiForm component="form" id="mill-lot-form" onSubmit={submit} noValidate>
            <EuiFormRow label={t('labels.stock.tank')} fullWidth helpText={millTanks.length ? undefined : t('labels.stock.no_mill_oil')}>
              <EuiSelect fullWidth value={form.tank_id} hasNoInitialSelection onChange={(event) => setForm({ ...form, tank_id: event.target.value })} disabled={busy}
                options={millTanks.map((tank) => {
                  const mill = (tank.owners || []).find((owner) => owner.customer_id == null)
                  return { value: String(tank.id), text: `${tankLabel(tank)} - ${tank.name} (${kgText(mill?.kg)})` }
                })} data-test-subj="mill-lot-tank" />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('labels.stock.bulk_kg')} isInvalid={form.bulk_kg !== '' && !KG.test(form.bulk_kg.trim())}>
                  <EuiFieldText inputMode="decimal" append="kg" value={form.bulk_kg} disabled={busy} onChange={(event) => setForm({ ...form, bulk_kg: event.target.value })}
                    data-test-subj="mill-lot-kg" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('labels.stock.category')}>
                  <EuiSelect value={form.category} disabled={busy} onChange={(event) => setForm({ ...form, category: event.target.value })}
                    options={[...CATEGORIES, 'pending'].map((category) => ({ value: category, text: t(`labels.categories.${category}`) }))} data-test-subj="mill-lot-category" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiSpacer size="s" />
            <EuiText size="s"><h4>{t('labels.stock.formats')}</h4></EuiText>
            {formats.map((format) => (
              <EuiFormRow key={format.id} label={`${format.code} - ${format.name} (${capacityText(format.capacity_liters)})`} display="columnCompressed">
                <EuiFieldNumber compressed min={0} step={1} value={form.units[format.id] ?? ''} disabled={busy}
                  onChange={(event) => setForm({ ...form, units: { ...form.units, [format.id]: event.target.value } })} data-test-subj={`mill-lot-units-${format.code}`} />
              </EuiFormRow>
            ))}
            <EuiText size="s" data-test-subj="mill-lot-liters"><p>{t('labels.stock.liters', { liters: litersText(liters) })}</p></EuiText>
            <EuiSpacer size="s" />
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('labels.stock.best_before')} helpText={t('labels.stock.best_before_help')}>
                  <EuiFieldText type="date" value={form.best_before} disabled={busy} onChange={(event) => setForm({ ...form, best_before: event.target.value })}
                    data-test-subj="mill-lot-best-before" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('labels.stock.harvest_campaign')} helpText={t('labels.stock.harvest_help')}>
                  <EuiFieldText placeholder="2026/2027" maxLength={9} value={form.harvest_campaign} disabled={busy}
                    onChange={(event) => setForm({ ...form, harvest_campaign: event.target.value })} data-test-subj="mill-lot-harvest" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow fullWidth helpText={t('labels.stock.labelled_help')}>
              <EuiSwitch label={t('labels.stock.labelled')} checked={form.labelled} disabled={busy} onChange={(event) => setForm({ ...form, labelled: event.target.checked })}
                data-test-subj="mill-lot-labelled" />
            </EuiFormRow>
            {warnings.length > 0 && <Warnings warnings={warnings} testSubj="mill-lot-warnings" />}
            {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="mill-lot-error" /></>}
          </EuiForm>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="mill-lot-cancel">{t('labels.close')}</EuiButtonEmpty></EuiFlexItem>
          {!pending && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                {warnings.some((warning) => warning.code === 'tl_unclassified') ? (
                  <EuiButton fill color="warning" isLoading={busy} css={target} onClick={() => submit(null, ['tl_unclassified'])} data-test-subj="mill-lot-confirm">{t('labels.stock.confirm')}</EuiButton>
                ) : (
                  <EuiButton type="submit" form="mill-lot-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="mill-lot-save">{t('labels.stock.record_lot')}</EuiButton>
                )}
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// A movement of a lot of the mill (`fg-movement-flyout`, `fg-movement-<field>`,
// `fg-movement-save`): a gift, a transfer to a shop, an emptying back to a tank (X), a breakage,
// a return (into quarantine); or a sale with a DDT (`fg-movement-kind` = sale: the buyer and the
// units, `finished-goods/sales/`). A return of a wholesale customer names it and its DDT
// (`fg-movement-return-customer`, `fg-movement-document_number`, `fg-movement-document_date`: the C8's
// document, domain fix M-2); an emptying into oil of another provenance (organic, DOP/IGP) asks the
// confirmation of the mix (409 tank_mixed_origin, `fg-movement-confirm-mix`: domain fix A-1).
function MovementFlyout({ lot, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const { active: tanks } = useStockTanks()
  const formats = lot.stock.map((item) => item.format)
  const [form, setForm] = useState({ kind: 'gift', format_id: String(formats[0]?.id ?? ''), units: '', reason: '', tank_id: '', customer_id: '',
    document_number: '', document_date: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [mixing, setMixing] = useState(false)
  const keys = useRef(attemptKeys())
  const units = parseUnits(form.units)
  const item = lot.stock.find((row) => String(row.format.id) === form.format_id)
  const sale = form.kind === 'sale'
  const valid = form.format_id !== '' && units !== null && (!REASON_KINDS.includes(form.kind) || reasonValid(form.reason))
    && (form.kind !== 'emptying' || form.tank_id !== '') && (!sale || form.customer_id !== '')
    && (form.kind !== 'return' || !form.document_number.trim() || form.customer_id !== '')
  const change = (changes) => {
    setForm({ ...form, ...changes })
    setMixing(false)
    setError(null)
  }

  const submit = async (event, acknowledge = null) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    try {
      if (sale) {
        const body = { customer_id: Number(form.customer_id), lines: [{ run_id: lot.id, format_id: Number(form.format_id), units }] }
        const answer = await recordSale(body, { idempotencyKey: keys.current.keyFor(body) })
        onSaved({ sale: answer.note })
      } else {
        const body = { run_id: lot.id, format_id: Number(form.format_id), kind: form.kind, units, reason: form.reason.trim(),
          ...(form.kind === 'emptying' ? { tank_id: Number(form.tank_id) } : {}),
          ...(form.kind === 'emptying' && acknowledge ? { acknowledge } : {}),
          ...(form.kind === 'return' && form.customer_id ? { customer_id: Number(form.customer_id) } : {}),
          ...(form.kind === 'return' && form.document_number.trim() ? { document_number: form.document_number.trim() } : {}),
          ...(form.kind === 'return' && form.document_date ? { document_date: form.document_date } : {}) }
        const answer = await recordMovement(body, { idempotencyKey: keys.current.keyFor(body) })
        onSaved({ movement: answer.movement, warnings: answer.warnings })
      }
      keys.current.settle()
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      if (form.kind === 'emptying' && failure instanceof ApiError && ['tank_mixed_origin', 'confirmation_required'].includes(failure.code)) {
        setMixing(true)  // the oil emptied mixes with oil of another provenance: confirmed below
        return
      }
      setError(labelsErrorText(t, failure, 'labels.stock.movement_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="fg-movement-title" data-test-subj="fg-movement-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="fg-movement-title">{t('labels.stock.movement_title', { lot: lot.lot_code })}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="fg-movement-form" onSubmit={submit} noValidate>
          <EuiFormRow label={t('labels.stock.kind')} fullWidth helpText={t(`labels.stock.kind_help_${form.kind}`)}>
            <EuiSelect fullWidth value={form.kind} disabled={busy} onChange={(event) => change({ kind: event.target.value })}
              options={[...OFFICE_KINDS, 'sale'].map((kind) => ({ value: kind, text: t(`labels.kinds.${kind}`) }))} data-test-subj="fg-movement-kind" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.stock.format')} fullWidth helpText={item ? t('labels.stock.available', { units: item.available_units }) : undefined}>
            <EuiSelect fullWidth value={form.format_id} disabled={busy} onChange={(event) => setForm({ ...form, format_id: event.target.value })}
              options={formats.map((format) => ({ value: String(format.id), text: `${format.code} (${capacityText(format.capacity_liters)})` }))} data-test-subj="fg-movement-format" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.stock.units')} fullWidth helpText={units && item ? litersText(lineLiters(item.format.capacity_liters, units)) : undefined}>
            <EuiFieldNumber fullWidth min={1} step={1} value={form.units} disabled={busy} onChange={(event) => setForm({ ...form, units: event.target.value })}
              data-test-subj="fg-movement-units" />
          </EuiFormRow>
          {form.kind === 'emptying' && (
            <EuiFormRow label={t('labels.stock.into_tank')} fullWidth>
              <EuiSelect fullWidth value={form.tank_id} hasNoInitialSelection disabled={busy} onChange={(event) => change({ tank_id: event.target.value })}
                options={tanks.map((tank) => ({ value: String(tank.id), text: `${tankLabel(tank)} - ${tank.name}` }))} data-test-subj="fg-movement-tank" />
            </EuiFormRow>
          )}
          {form.kind === 'return' && (
            <>
              <EuiFormRow label={t('labels.stock.return_customer')} fullWidth helpText={t('labels.stock.return_customer_help')}>
                <CustomerComboBox value={form.customer_id} onChange={(value) => change({ customer_id: String(value || '') })} isDisabled={busy}
                  data-test-subj="fg-movement-return-customer" />
              </EuiFormRow>
              <EuiFlexGroup gutterSize="s" wrap>
                <EuiFlexItem>
                  <EuiFormRow label={t('labels.stock.document_number')} isInvalid={Boolean(form.document_number.trim()) && !form.customer_id}
                    error={form.document_number.trim() && !form.customer_id ? t('labels.stock.document_needs_customer') : undefined}>
                    <EuiFieldText maxLength={40} value={form.document_number} disabled={busy} onChange={(event) => change({ document_number: event.target.value })}
                      data-test-subj="fg-movement-document_number" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('labels.stock.document_date')}>
                    <EuiFieldText type="date" value={form.document_date} disabled={busy} onChange={(event) => change({ document_date: event.target.value })}
                      data-test-subj="fg-movement-document_date" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
            </>
          )}
          {sale && (
            <EuiFormRow label={t('labels.stock.buyer')} fullWidth>
              <CustomerComboBox value={form.customer_id} onChange={(value) => setForm({ ...form, customer_id: String(value || '') })} isDisabled={busy}
                data-test-subj="fg-movement-customer" />
            </EuiFormRow>
          )}
          {!sale && (
            <EuiFormRow label={t('labels.stock.reason')} fullWidth helpText={REASON_KINDS.includes(form.kind) ? t('labels.stock.reason_required') : t('labels.stock.reason_optional')}
              isInvalid={REASON_KINDS.includes(form.kind) && form.reason !== '' && !reasonValid(form.reason)}>
              <EuiFieldText fullWidth maxLength={200} value={form.reason} disabled={busy} onChange={(event) => setForm({ ...form, reason: event.target.value })}
                data-test-subj="fg-movement-reason" />
            </EuiFormRow>
          )}
          <EuiText size="xs" color="subdued"><p>{t('labels.no_personal_data')}</p></EuiText>
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="fg-movement-error" /></>}
          {mixing && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="warning" iconType="warning" title={t('labels.stock.mix_title')} data-test-subj="fg-movement-mix">
                <p>{t('labels.stock.mix_help')}</p>
                <OnlineOnly>
                  <EuiButton size="s" color="warning" isLoading={busy} css={target} onClick={() => submit(null, ['tank_mixed_origin'])}
                    data-test-subj="fg-movement-confirm-mix">{t('labels.stock.mix_confirm')}</EuiButton>
                </OnlineOnly>
              </EuiCallOut>
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="fg-movement-cancel">{t('labels.close')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="fg-movement-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="fg-movement-save">{t('labels.stock.record')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The movements of a lot (`fg-movements-<lot>`, rows `fg-movement-row-<id>`), reversed with a
// reason (`fg-movement-reverse`, can(user, 'stock.adjust')).
function Movements({ lot, user, version, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [rows, setRows] = useState([])
  const [reversing, setReversing] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const canReverse = can(user, 'stock.adjust')

  useEffect(() => {
    const request = new AbortController()
    loadMovements(lot.id, { signal: request.signal }).then(setRows).catch(() => {})
    return () => request.abort()
  }, [lot.id, version])

  const reverse = async () => {
    if (!reasonValid(reason) || busy) return
    setBusy(true)
    try {
      await reverseMovement(reversing.id, reason.trim())
      addToast({ title: t('labels.stock.reversed_done'), color: 'success' })
      setReversing(null)
      setReason('')
      onChanged()
    } catch (failure) {
      addToast({ title: labelsErrorText(t, failure, 'labels.stock.movement_failed'), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  const columns = [
    { field: 'occurred_at', name: t('labels.stock.when'), render: (value) => formatDateTime(value) },
    { field: 'kind', name: t('labels.stock.kind'), render: (kind, row) => (
      <>{t(`labels.kinds.${kind}`, { defaultValue: kind })}{row.quarantine ? <> <EuiBadge color="warning">{t('labels.stock.quarantine')}</EuiBadge></> : null}
        {row.reversed ? <> <EuiBadge>{t('labels.stock.reversed')}</EuiBadge></> : null}</>
    ) },
    { field: 'format', name: t('labels.stock.format'), render: (format) => format?.code },
    { field: 'units', name: t('labels.stock.units'), render: (units, row) => `${row.direction > 0 ? '+' : '−'}${units}` },
    { field: 'liters', name: t('labels.stock.liters_short'), render: (value) => litersText(value) },
    { field: 'tank', name: t('labels.stock.tank'), render: (tank, row) => (tank ? `${tankLabel(tank)} (${kgText(row.kg)})` : row.delivery_note ? t('labels.stock.ddt', { label: row.delivery_note.label }) : '—') },
    ...(canReverse ? [{
      field: 'id', name: t('labels.actions'),
      render: (_id, row) => (row.reversible ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" color="danger" onClick={() => setReversing(row)} data-test-subj="fg-movement-reverse">{t('labels.stock.reverse')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    }] : []),
  ]
  return (
    <div data-test-subj={`fg-movements-${lot.lot_code}`}>
      <EuiBasicTable items={rows} columns={columns} tableCaption={t('labels.stock.movements')} rowProps={(row) => ({ 'data-test-subj': `fg-movement-row-${row.id}` })} />
      {reversing && (
        <>
          <EuiSpacer size="s" />
          <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.stock.reverse_reason')} fullWidth>
                <EuiFieldText fullWidth maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj="fg-movement-reverse-reason" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButton size="s" color="danger" isDisabled={!reasonValid(reason)} isLoading={busy} onClick={reverse} data-test-subj="fg-movement-reverse-confirm">{t('labels.stock.reverse')}</EuiButton>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" onClick={() => setReversing(null)} data-test-subj="fg-movement-reverse-cancel">{t('labels.close')}</EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
        </>
      )}
    </div>
  )
}

// "Magazzino" (`products-tab-stock`): the lots of the mill's own oil (`fg-lot-table`, rows
// `fg-lot-row-<lot>`) with their stock per format (`fg-lot-stock-<lot>-<format>`), the returns in
// quarantine, the TMC; a new lot (`fg-lot-new`, can(user, 'labels.write')), a movement or a sale of
// a lot (`fg-lot-move`), its movements (`fg-lot-history`).
export default function StockTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editable = can(user, 'labels.write')
  const [lots, setLots] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)
  const [moving, setMoving] = useState(null)
  const [open, setOpen] = useState(null)
  const [version, setVersion] = useState(0)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setLots(await loadMillLots({ signal: request.signal }))
      setError(null)
      setVersion((value) => value + 1)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(labelsErrorText(t, failure, 'labels.stock.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['finished_goods.', 'bottling.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const live = useMemo(() => lots.filter((lot) => !lot.reversed_at), [lots])
  const columns = [
    { field: 'lot_code', name: t('labels.stock.lot'), render: (code, lot) => (
      <>{code} <EuiBadge color="hollow">{lot.operation}</EuiBadge>{lot.cold_extraction || lot.first_cold_pressing ? <> <EuiBadge color="primary">{t('labels.stock.cold')}</EuiBadge></> : null}</>
    ) },
    { field: 'performed_on', name: t('labels.stock.performed_on'), render: (day) => dayText(day) },
    { field: 'category', name: t('labels.stock.category'), render: (category) => t(`labels.categories.${category}`, { defaultValue: category }) },
    { field: 'best_before', name: t('labels.stock.best_before'), render: (day) => dayText(day) },
    {
      field: 'stock', name: t('labels.stock.stock'), sortable: false,
      render: (stock, lot) => (
        <EuiFlexGroup direction="column" gutterSize="none">
          {stock.map((item) => (
            <EuiFlexItem key={item.format.id} data-test-subj={`fg-lot-stock-${lot.lot_code}-${item.format.code}`}>
              <EuiText size="s">
                {t('labels.stock.units_of', { units: item.available_units, produced: item.produced_units, format: item.format.code })}
                {item.quarantine_units ? ` · ${t('labels.stock.in_quarantine', { units: item.quarantine_units })}` : ''}
              </EuiText>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'id', name: t('labels.actions'), sortable: false,
      render: (_id, lot) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {editable && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" iconType="exportAction" onClick={() => setMoving(lot)} css={target} data-test-subj="fg-lot-move">{t('labels.stock.move')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" iconType="list" onClick={() => setOpen(open === lot.id ? null : lot.id)} css={target} data-test-subj="fg-lot-history">{t('labels.stock.history')}</EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
  ]

  const opened = live.find((lot) => lot.id === open)
  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('labels.stock.description')}</p></EuiText></EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="fg-lot-new">{t('labels.stock.lot_new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="fg-lot-table">
        <DataTable
          tableId="labels-mill-lots"
          loading={loading && lots.length === 0}
          error={error && lots.length === 0 ? error : undefined}
          onRetry={load}
          items={live}
          columns={columns}
          rowHeader="lot_code"
          caption={t('labels.stock.caption')}
          searchProps={{ placeholder: t('labels.stock.search') }}
          initialSort={{ field: 'performed_on', direction: 'desc' }}
          noItemsMessage={t('labels.stock.empty')}
          rowProps={(lot) => ({ 'data-test-subj': `fg-lot-row-${lot.lot_code}` })}
        />
      </div>
      {opened && (
        <>
          <EuiSpacer size="m" />
          <EuiTitle size="xs"><h3>{t('labels.stock.movements_of', { lot: opened.lot_code })}</h3></EuiTitle>
          <EuiSpacer size="s" />
          <Movements lot={opened} user={user} version={version} onChanged={load} />
        </>
      )}
      {creating && <MillLotFlyout onClose={() => setCreating(false)} onSaved={(answer) => {
        addToast({ title: t('labels.stock.lot_done', { lot: answer.lot_code }), color: 'success' })
        load()
      }} />}
      {moving && <MovementFlyout lot={moving} onClose={() => setMoving(null)} onSaved={(answer) => {
        addToast({ title: answer.sale ? t('labels.stock.sale_done', { label: answer.sale.label }) : t('labels.stock.movement_done'), color: 'success' })
        for (const warning of answer.warnings || []) addToast({ title: labelsWarningText(t, warning), color: 'warning' })
        load()
      }} />}
    </>
  )
}
