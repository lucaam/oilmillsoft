import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import moment from 'moment'
import 'moment/locale/it'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiButtonIcon,
  EuiCallOut,
  EuiCheckbox,
  EuiDatePicker,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGrid,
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
  EuiStat,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { describeError } from '../../lib/api'
import { formatNumber } from '../../lib/format'
import { useOfflineOperation } from '../../offline/useOfflineOperation'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { recall } from '../../offline/sessionCache'
import { decimalInput, defaultTare, isDecimal, sameKg, weighingPreview } from './weighingMath'

// the Italian locale only registers the month names: dates are formatted per picker instance
moment.locale('en')

const MAX_BOXES = 999
const emptyForm = (customerId = '') => ({
  customer_id: customerId ? String(customerId) : '',
  occurred_at: moment(),
  gross_kg: '',
  tare_mode: 'crates',
  box_count: '',
  tare_kg: '',
  tare_confirmed: false,
  movement_type: '1',
})

// From an operation the server refused (outbox "Edit"): the form as it was sent.
export function formFromBody(body = {}) {
  const manual = body.tare_kg !== undefined && body.tare_kg !== null
  return {
    ...emptyForm(body.customer_id),
    occurred_at: body.occurred_at ? moment(body.occurred_at) : moment(),
    gross_kg: body.gross_kg ?? '',
    tare_mode: manual ? 'manual' : 'crates',
    box_count: body.box_count ? String(body.box_count) : '',
    tare_kg: manual ? String(body.tare_kg) : '',
    tare_confirmed: Boolean(body.tare_confirmed),
    movement_type: String(body.movement_type ?? 1),
  }
}

// What weighings/manual receives: kilos as decimal strings, never a price (§3.1), the time of
// the weighing with its offset. Crates only when the operator counted them (otherwise the
// backend derives them from the gross weight).
export function manualWeighingFields(form) {
  const boxes = Number.parseInt(form.box_count, 10)
  const fields = {
    customer_id: Number(form.customer_id),
    occurred_at: moment.isMoment(form.occurred_at) ? form.occurred_at.format() : form.occurred_at,
    gross_kg: decimalInput(form.gross_kg),
    movement_type: Number(form.movement_type),
  }
  if (form.tare_mode === 'manual') {
    fields.tare_kg = decimalInput(form.tare_kg)
    fields.tare_confirmed = Boolean(form.tare_confirmed)
  } else if (Number.isInteger(boxes) && boxes >= 1) {
    fields.box_count = boxes
  }
  return fields
}

// The manual weighing (docs/specs/fase-2-ux-offline.md §2.4 "Muletto, nuova pesata su touch"):
// customer, gross, crates with − and +, the tare computed read-only, the net, "Save". Full width
// on touch and phone, large fields, no autoFocus (it would open the keyboard). It goes through
// submit('weighing.create_manual'): online it is sent at once, offline it waits on the device.
//   onDone({ ok, queued, data, opId, fields }) after the server or the outbox took it.
export default function ManualWeighingFlyout({ settings, initialCustomerId = '', initialForm = null, onClose, onDone }) {
  const { t, i18n } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const { submit, busy } = useOfflineOperation()
  const { online } = useConnectivity()
  const [form, setForm] = useState(() => initialForm ?? emptyForm(initialCustomerId))
  const [error, setError] = useState('')
  const big = touch || layout === 'phone'
  const set = (change) => {
    setForm((previous) => ({ ...previous, ...change }))
    setError('')
  }

  const parsedBoxes = Number.parseInt(form.box_count, 10)
  const userBoxes = Number.isInteger(parsedBoxes) && parsedBoxes >= 1 ? Math.min(parsedBoxes, MAX_BOXES) : null
  const preview = useMemo(() => weighingPreview({
    grossKg: decimalInput(form.gross_kg),
    mode: form.tare_mode,
    boxCount: userBoxes,
    boxTareKg: settings.boxTareKg,
    limitKg: settings.limitKg,
    manualTareKg: decimalInput(form.tare_kg),
  }), [form.gross_kg, form.tare_mode, form.tare_kg, userBoxes, settings.boxTareKg, settings.limitKg])
  const shownBoxes = userBoxes ?? preview.autoBoxes ?? 1

  const stepBoxes = (delta) => set({ box_count: String(Math.min(MAX_BOXES, Math.max(1, shownBoxes + delta))) })

  const validate = () => {
    if (!form.customer_id) return t('weighings.customer_required')
    if (!form.occurred_at || (moment.isMoment(form.occurred_at) && !form.occurred_at.isValid())) return t('weighings.date_required')
    if (!isDecimal(form.gross_kg, 3, { positive: true })) return t('weighings.gross_required')
    if (form.tare_mode === 'manual') {
      if (!isDecimal(form.tare_kg, 3)) return t('weighings_lifecycle.tare_required')
      // offline the device says what the server would answer (online the server decides)
      const typed = decimalInput(form.tare_kg)
      if (!online && !form.tare_confirmed && !sameKg(typed, defaultTare(decimalInput(form.gross_kg), settings.boxTareKg, settings.limitKg))) {
        return t('weighings_lifecycle.tare_confirm_required')
      }
    }
    return ''
  }

  const save = async (event) => {
    event?.preventDefault()
    if (busy) return
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    const fields = manualWeighingFields(form)
    // numbers only in the label of the outbox (never names): the picker remembered it
    const customerNumber = recall('customers', fields.customer_id)?.customer_number ?? null
    try {
      const result = await submit('weighing.create_manual', { fields, customerNumber })
      if (!result) return // a second press while the first was being sent
      onDone?.({ ...result, fields, customerNumber })
    } catch (submitError) {
      setError(describeError(submitError, t('weighings.create_failed')))
    }
  }

  const pickerLocale = i18n.language === 'it' ? 'it' : 'en'
  const touchCss = big ? TOUCH_TARGET : undefined
  // EUI fixes the height of its controls: in touch mode they grow to the touch target
  const formCss = big ? {
    '.euiFormControlLayout, .euiFieldText, .euiFieldNumber, .euiSelect, .euiDatePicker': { minHeight: 48, height: 48 },
    '.euiComboBox__inputWrap': { minHeight: 48 },
  } : undefined

  return (
    <EuiFlyout
      onClose={onClose}
      size={big ? '100%' : 'm'}
      maxWidth={big ? false : undefined}
      ownFocus
      aria-labelledby="manual-weighing-title"
      data-test-subj="manual-weighing-flyout"
    >
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="manual-weighing-title">{t('weighings.manual_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {settings.failed && (
          <>
            <EuiCallOut size="s" color="warning" iconType="warning" title={t('weighings_lifecycle.settings_unavailable')} data-test-subj="manual-weighing-settings-warning" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id="manual-weighing-form" onSubmit={save} isInvalid={Boolean(error)} error={error} css={formCss}>
          <EuiFormRow label={t('weighings.customer')} fullWidth>
            <CustomerComboBox
              value={form.customer_id}
              onChange={(id) => set({ customer_id: id ? String(id) : '' })}
              data-test-subj="manual-weighing-customer"
              aria-label={t('weighings.customer')}
            />
          </EuiFormRow>
          <EuiFlexGrid columns={big ? 1 : 2} gutterSize="m">
            <EuiFlexItem>
              <EuiFormRow label={t('weighings.gross')} fullWidth>
                <EuiFieldNumber
                  fullWidth
                  append="kg"
                  min={0.001}
                  step={0.001}
                  inputMode="decimal"
                  value={form.gross_kg}
                  onChange={(event) => set({ gross_kg: event.target.value })}
                  placeholder="400"
                  data-test-subj="manual-weighing-gross"
                />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('weighings.date_time')} fullWidth>
                <EuiDatePicker
                  fullWidth
                  showTimeSelect
                  selected={form.occurred_at}
                  onChange={(date) => set({ occurred_at: date })}
                  dateFormat="DD/MM/YYYY HH:mm"
                  timeFormat="HH:mm"
                  locale={pickerLocale}
                  data-test-subj="manual-weighing-date"
                />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGrid>
          <EuiFormRow label={t('weighings.tare_method')} fullWidth>
            <EuiButtonGroup
              legend={t('weighings.tare_method')}
              isFullWidth
              buttonSize={big ? 'm' : 's'}
              idSelected={form.tare_mode}
              onChange={(id) => set({ tare_mode: id, tare_confirmed: false })}
              options={[
                { id: 'crates', label: t('weighings.tare_by_crates'), 'data-test-subj': 'manual-weighing-tare-mode-crates' },
                { id: 'manual', label: t('weighings.tare_manual'), 'data-test-subj': 'manual-weighing-tare-mode-manual' },
              ]}
              data-test-subj="manual-weighing-tare-mode"
              css={big ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
            />
          </EuiFormRow>
          {form.tare_mode === 'crates' ? (
            <EuiFlexGrid columns={big ? 1 : 2} gutterSize="m">
              <EuiFlexItem>
                <EuiFormRow label={t('weighings.box_count')} fullWidth helpText={userBoxes ? undefined : t('weighings.box_count_auto', { count: shownBoxes })}>
                  <EuiFieldNumber
                    fullWidth
                    min={1}
                    max={MAX_BOXES}
                    step={1}
                    inputMode="numeric"
                    value={form.box_count}
                    placeholder={String(shownBoxes)}
                    onChange={(event) => set({ box_count: event.target.value })}
                    data-test-subj="manual-weighing-box-count"
                    prepend={(
                      <EuiButtonIcon
                        iconType="minus"
                        display="base"
                        size={big ? 'm' : 's'}
                        aria-label={t('weighings_lifecycle.box_decrement')}
                        isDisabled={shownBoxes <= 1}
                        onClick={() => stepBoxes(-1)}
                        data-test-subj="manual-weighing-box-decrement"
                        css={touchCss}
                      />
                    )}
                    append={(
                      <EuiButtonIcon
                        iconType="plus"
                        display="base"
                        size={big ? 'm' : 's'}
                        aria-label={t('weighings_lifecycle.box_increment')}
                        isDisabled={shownBoxes >= MAX_BOXES}
                        onClick={() => stepBoxes(1)}
                        data-test-subj="manual-weighing-box-increment"
                        css={touchCss}
                      />
                    )}
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('weighings.computed_tare')} fullWidth>
                  <EuiFieldText fullWidth append="kg" value={preview.tare} readOnly data-test-subj="manual-weighing-tare-preview" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGrid>
          ) : (
            <EuiFlexGrid columns={big ? 1 : 2} gutterSize="m">
              <EuiFlexItem>
                <EuiFormRow label={t('weighings.manual_tare')} fullWidth>
                  <EuiFieldNumber
                    fullWidth
                    append="kg"
                    min={0}
                    step={0.001}
                    inputMode="decimal"
                    value={form.tare_kg}
                    placeholder={defaultTare(decimalInput(form.gross_kg), settings.boxTareKg, settings.limitKg) || settings.boxTareKg}
                    onChange={(event) => set({ tare_kg: event.target.value, tare_confirmed: false })}
                    data-test-subj="manual-weighing-tare"
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label=" " fullWidth hasEmptyLabelSpace={!big}>
                  <EuiCheckbox
                    id="manual-weighing-tare-confirmed"
                    checked={form.tare_confirmed}
                    onChange={(event) => set({ tare_confirmed: event.target.checked })}
                    label={t('weighings.tare_confirm')}
                    data-test-subj="manual-weighing-tare-confirmed"
                    css={big ? { minHeight: 48, alignItems: 'center' } : undefined}
                  />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGrid>
          )}
          <EuiSpacer size="m" />
          <EuiFlexGrid columns={big ? 1 : 2} gutterSize="m">
            <EuiFlexItem>
              <EuiStat
                titleSize={big ? 'l' : 'm'}
                title={preview.net ? `${formatNumber(preview.net, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg` : '—'}
                description={t('weighings.net_preview')}
                reverse
                data-test-subj="manual-weighing-net-preview"
                data-net-kg={preview.net}
              />
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('weighings.movement_type')} fullWidth>
                <EuiSelect
                  fullWidth
                  value={form.movement_type}
                  onChange={(event) => set({ movement_type: event.target.value })}
                  options={[
                    { value: '1', text: t('weighings.type_entry') },
                    { value: '2', text: t('weighings.type_exit') },
                  ]}
                  data-test-subj="manual-weighing-movement-type"
                />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGrid>
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" gutterSize="m" responsive={false} direction={big ? 'columnReverse' : 'row'}>
          <EuiFlexItem grow={big}>
            <EuiButtonEmpty size={big ? 'm' : 's'} onClick={onClose} data-test-subj="manual-weighing-cancel" css={touchCss}>{t('common.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={big}>
            <EuiButton
              type="submit"
              form="manual-weighing-form"
              fill
              fullWidth={big}
              size={big ? 'm' : 's'}
              iconType="save"
              isLoading={busy || settings.loading}
              data-test-subj="manual-weighing-submit"
              css={touchCss}
            >
              {t('weighings.manual_submit')}
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
