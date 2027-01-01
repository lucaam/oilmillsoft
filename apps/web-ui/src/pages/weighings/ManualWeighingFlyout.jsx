import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, Group, NativeSelect, Paper, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { IconAlertTriangle, IconDeviceFloppy, IconMinus, IconPlus } from '@tabler/icons-react'
import useLayoutMode from '../../hooks/useLayoutMode'
import { describeError } from '../../lib/api'
import { formatNumber, formatWeight } from '../../lib/format'
import { withUndo } from '../../lib/undoStore'
import { useOfflineOperation } from '../../offline/useOfflineOperation'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { recall } from '../../offline/sessionCache'
import { CustomerPicker, DateField, DecimalInput, ErrorAlert, FormDrawer } from '../../ui'
import { decimalInput, decimalPlaces, defaultTare, isDecimal, sameKg, weighingPreview } from './weighingMath'
import { millLocalNow, millLocalOf, millLocalToIso } from './weighingModel'

// the tare the server would take, with the language's separator
const kgPlaceholder = (value) => (value ? formatNumber(value, { maximumFractionDigits: 3 }) : undefined)

const MAX_BOXES = 999
const FORM_ID = 'manual-weighing-form'
// the fields a check can refuse, in the order of the form: the first refused one takes the focus
const CHECKED_FIELDS = ['customer', 'gross', 'date', 'tare', 'confirm']
const emptyForm = (customerId = '') => ({
  customer_id: customerId ? String(customerId) : '',
  occurred_at: millLocalNow(),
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
    occurred_at: body.occurred_at ? millLocalOf(body.occurred_at) : millLocalNow(),
    gross_kg: body.gross_kg ?? '',
    tare_mode: manual ? 'manual' : 'crates',
    box_count: body.box_count ? String(body.box_count) : '',
    tare_kg: manual ? String(body.tare_kg) : '',
    tare_confirmed: Boolean(body.tare_confirmed),
    movement_type: String(body.movement_type ?? 1),
  }
}

// What weighings/manual receives: kilos as decimal strings, never a price, the time of the
// weighing with its offset. Crates only when the operator counted them (otherwise the backend
// derives them from the gross weight).
export function manualWeighingFields(form) {
  const boxes = Number.parseInt(form.box_count, 10)
  const fields = {
    customer_id: Number(form.customer_id),
    occurred_at: millLocalToIso(form.occurred_at),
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

// The manual weighing: customer, gross, crates with − and +, the tare computed read-only, the
// net, "Save". Full width on touch and phone, no autoFocus (it would open the keyboard); a save
// with missing fields marks each one and focuses the first. It goes through
// submit('weighing.create_manual'): online it is sent at once, offline it waits on the device.
//   onDone({ ok, queued, data, opId, fields, customerNumber }) after the server or the outbox took it.
export default function ManualWeighingFlyout({ settings, initialCustomerId = '', initialForm = null, onClose, onDone }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const { submit, busy } = useOfflineOperation()
  const { online } = useConnectivity()
  const [form, setForm] = useState(() => initialForm ?? emptyForm(initialCustomerId))
  // after a first "Save": every field says its own problem, and stops saying it once corrected
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState(null) // a refusal of the server
  const fieldRefs = useRef({})
  const fieldRef = (field) => (node) => { fieldRefs.current[field] = node }
  const big = touch || layout === 'phone'
  const set = (change) => {
    setForm((previous) => ({ ...previous, ...change }))
    setError(null)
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

  // { field: message } of every field the check refuses
  const check = () => {
    const found = {}
    if (!form.customer_id) found.customer = t('weighings.customer_required')
    if (!millLocalToIso(form.occurred_at)) found.date = t('weighings.date_required')
    if (decimalPlaces(decimalInput(form.gross_kg)) > 3) found.gross = t('weighings.gross_decimals')
    else if (!isDecimal(form.gross_kg, 3, { positive: true })) found.gross = t('weighings.gross_required')
    if (form.tare_mode === 'manual') {
      if (!isDecimal(form.tare_kg, 3)) {
        found.tare = t('weighings_lifecycle.tare_required')
      } else {
        // offline the device says what the server would answer (online the server decides)
        const typed = decimalInput(form.tare_kg)
        if (!online && !form.tare_confirmed && !sameKg(typed, defaultTare(decimalInput(form.gross_kg), settings.boxTareKg, settings.limitKg))) {
          found.confirm = t('weighings_lifecycle.tare_confirm_required')
        }
      }
    }
    return found
  }
  const problems = checked ? check() : {}

  const save = async (event) => {
    event?.preventDefault()
    if (busy) return
    const found = check()
    const refused = CHECKED_FIELDS.find((field) => found[field])
    if (refused) {
      // the errors on screen first, so the focused field is read out with its own
      flushSync(() => setChecked(true))
      fieldRefs.current[refused]?.focus()
      return
    }
    const fields = manualWeighingFields(form)
    // numbers only in the label of the outbox (never names): the picker remembered it
    const customerNumber = recall('customers', fields.customer_id)?.customer_number ?? null
    try {
      // the undo the page registers in onDone replaces the one before only once the server answered
      await withUndo(async () => {
        const result = await submit('weighing.create_manual', { fields, customerNumber })
        if (!result) return // a second press while the first was being sent
        onDone?.({ ...result, fields, customerNumber })
      })
    } catch (submitError) {
      setError(describeError(submitError, t('weighings.create_failed')))
    }
  }

  const errorOf = (field) => problems[field] ?? null
  const tareModes = [
    { id: 'crates', label: t('weighings.tare_by_crates') },
    { id: 'manual', label: t('weighings.tare_manual') },
  ]

  const footer = (
    <Group justify="space-between" gap="sm" grow={big}>
      <Button variant="default" onClick={onClose} data-test-subj="manual-weighing-cancel">{t('common.cancel')}</Button>
      <Button variant="filled" type="submit" form={FORM_ID} leftSection={<IconDeviceFloppy size={16} />} loading={busy || settings.loading} data-test-subj="manual-weighing-submit">
        {t('weighings.manual_submit')}
      </Button>
    </Group>
  )

  return (
    <FormDrawer title={t('weighings.manual_title')} size={big ? '100%' : 'md'} onClose={onClose} footer={footer} data-test-subj="manual-weighing-flyout">
      <form id={FORM_ID} onSubmit={save} noValidate>
        <Stack gap="md">
          <CustomerPicker
            ref={fieldRef('customer')}
            label={t('weighings.customer')}
            withAsterisk
            value={form.customer_id}
            onChange={(id) => set({ customer_id: id ? String(id) : '' })}
            error={errorOf('customer')}
            data-test-subj="manual-weighing-customer"
          />
          <SimpleGrid cols={big ? 1 : 2} spacing="md">
            <DecimalInput
              ref={fieldRef('gross')}
              label={t('weighings.gross')}
              description={t('weighings.gross_hint')}
              withAsterisk
              unit="kg"
              value={form.gross_kg}
              onChange={(value) => set({ gross_kg: value })}
              error={errorOf('gross')}
              data-test-subj="manual-weighing-gross"
            />
            <DateField
              ref={fieldRef('date')}
              withTime
              label={t('weighings.date_time')}
              withAsterisk
              value={form.occurred_at}
              onChange={(value) => set({ occurred_at: value })}
              error={errorOf('date')}
              data-test-subj="manual-weighing-date"
            />
          </SimpleGrid>
          <Box>
            <Text component="span" size="sm" fw={500} id="manual-weighing-tare-method">{t('weighings.tare_method')}</Text>
            <Button.Group role="group" aria-labelledby="manual-weighing-tare-method" mt={4} data-test-subj="manual-weighing-tare-mode">
              {tareModes.map((mode) => (
                <Button
                  key={mode.id}
                  flex={1}
                  variant={form.tare_mode === mode.id ? 'light' : 'default'}
                  aria-pressed={form.tare_mode === mode.id}
                  onClick={() => set({ tare_mode: mode.id, tare_confirmed: false })}
                  data-test-subj={`manual-weighing-tare-mode-${mode.id}`}
                >
                  {mode.label}
                </Button>
              ))}
            </Button.Group>
            {settings.failed && (
              <Group gap={4} mt={4} wrap="nowrap" c="var(--app-text-warning)" data-test-subj="manual-weighing-settings-warning">
                <IconAlertTriangle size={14} />
                <Text size="xs" inherit>{t('weighings_lifecycle.settings_unavailable')}</Text>
              </Group>
            )}
          </Box>
          {form.tare_mode === 'crates' ? (
            <SimpleGrid cols={big ? 1 : 2} spacing="md">
              <Stack gap={4}>
                <Group gap="xs" align="flex-end" wrap="nowrap">
                  <ActionIcon
                    variant="default"
                    aria-label={t('weighings_lifecycle.box_decrement')}
                    disabled={shownBoxes <= 1}
                    onClick={() => stepBoxes(-1)}
                    data-test-subj="manual-weighing-box-decrement"
                  >
                    <IconMinus size={18} />
                  </ActionIcon>
                  <TextInput
                    flex={1}
                    label={t('weighings.box_count')}
                    inputMode="numeric"
                    value={form.box_count}
                    placeholder={String(shownBoxes)}
                    onChange={(event) => set({ box_count: event.currentTarget.value.replace(/\D/g, '').slice(0, 3) })}
                    data-test-subj="manual-weighing-box-count"
                  />
                  <ActionIcon
                    variant="default"
                    aria-label={t('weighings_lifecycle.box_increment')}
                    disabled={shownBoxes >= MAX_BOXES}
                    onClick={() => stepBoxes(1)}
                    data-test-subj="manual-weighing-box-increment"
                  >
                    <IconPlus size={18} />
                  </ActionIcon>
                </Group>
                {!userBoxes && <Text size="xs" c="dimmed">{t('weighings.box_count_auto', { count: shownBoxes })}</Text>}
              </Stack>
              <DecimalInput label={t('weighings.computed_tare')} unit="kg" value={preview.tare} readOnly onChange={() => {}} data-test-subj="manual-weighing-tare-preview" />
            </SimpleGrid>
          ) : (
            <SimpleGrid cols={big ? 1 : 2} spacing="md">
              <DecimalInput
                ref={fieldRef('tare')}
                label={t('weighings.manual_tare')}
                withAsterisk
                unit="kg"
                value={form.tare_kg}
                placeholder={kgPlaceholder(defaultTare(decimalInput(form.gross_kg), settings.boxTareKg, settings.limitKg) || settings.boxTareKg)}
                onChange={(value) => set({ tare_kg: value, tare_confirmed: false })}
                error={errorOf('tare')}
                data-test-subj="manual-weighing-tare"
              />
              <Checkbox
                ref={fieldRef('confirm')}
                mt={big ? 0 : 'xl'}
                label={t('weighings.tare_confirm')}
                checked={form.tare_confirmed}
                onChange={(event) => set({ tare_confirmed: event.currentTarget.checked })}
                error={errorOf('confirm')}
                data-test-subj="manual-weighing-tare-confirmed"
              />
            </SimpleGrid>
          )}
          <SimpleGrid cols={big ? 1 : 2} spacing="md">
            <Paper withBorder p="sm" data-test-subj="manual-weighing-net-preview" data-net-kg={preview.net}>
              <Text size="xs" c="dimmed">{t('weighings.net_preview')}</Text>
              <Text size="xl" fw={700}>{preview.net ? `${formatWeight(preview.net)} kg` : '—'}</Text>
            </Paper>
            <NativeSelect
              label={t('weighings.movement_type')}
              value={form.movement_type}
              onChange={(event) => set({ movement_type: event.currentTarget.value })}
              data={[
                { value: '1', label: t('weighings.type_entry') },
                { value: '2', label: t('weighings.type_exit') },
              ]}
              data-test-subj="manual-weighing-movement-type"
            />
          </SimpleGrid>
          <ErrorAlert error={error} data-test-subj="manual-weighing-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}
