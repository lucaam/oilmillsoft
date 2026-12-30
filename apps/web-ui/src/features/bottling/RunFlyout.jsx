import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, NativeSelect, SimpleGrid, Skeleton, Stack, Switch, Text, TextInput, Textarea, Title } from '@mantine/core'
import { apiFetch, fetchAll } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, Notice } from '../../ui'
import { attemptKeys, isLateDate, kgText, parseKg, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import {
  CATEGORIES,
  CONFIRM_CATEGORIES,
  DOP_ORIGINS,
  NOT_PACKAGEABLE,
  REASON_MAX,
  REASON_MIN,
  bottlingErrorText,
  bottlingWarningText,
  capacityText,
  densityOutOfRange,
  densityText,
  impliedDensity,
  lineLiters,
  litersText,
  parseUnits,
  reasonValid,
  sumLiters,
  tankCertification,
  UNCLASSIFIED_WARNING,
} from './bottlingModel'

// "Registra confezionamento": the TL of a request. The tank with the customer's oil, the bulk kg
// measured, the units per format (from the request's lines), the date (never in the future; past
// the SIAN term a reason), the category (lampante not packageable, awaiting classification only
// once confirmed, sent as `acknowledge`), TL or TL1 (always TL for a tank of DOP/IGP oil), the
// best-before date and the harvest campaign. Litres are units x capacity, never kg / density; a
// density outside the policy's range is a warning only. Saved with its Idempotency-Key: the lot
// assigned stays on screen with the server's warnings. No undo: a TL is reversed.
// Props: { order, onClose, onSaved(answer) }.
export default function RunFlyout({ order, onClose, onSaved }) {
  const { t } = useTranslation()
  const today = millToday()
  const customerId = order.customer.id
  const tanks = useStockTanks()
  const [policy, setPolicy] = useState(null)
  const [formats, setFormats] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(() => ({
    tankId: order.preferred_tank ? String(order.preferred_tank.id) : '',
    kg: '',
    units: Object.fromEntries((order.lines || []).map((line) => [line.format.id, String(line.quantity)])),
    date: today,
    category: null, // null: the category of the register, else extra virgin
    origin: null, // null: the default of the rules
    confirmUnclassified: false,
    labelled: null,
    bestBefore: '',
    harvest: '',
    notes: '',
    reason: '',
  }))
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([apiFetch('/admin-policy/bottling/', { signal: controller.signal }), fetchAll('/packaging-formats/?active=1', { signal: controller.signal })])
      .then(([loadedPolicy, list]) => {
        setPolicy(loadedPolicy)
        setFormats(list.filter((fmt) => fmt.packaged))
      })
      .catch((failure) => {
        if (failure?.name === 'AbortError') return
        setLoadError(bottlingErrorText(t, failure, 'bottling.run.load_failed'))
      })
    return () => controller.abort()
  }, [t])

  // the tanks holding oil of the customer, with its kg there
  const ownTanks = useMemo(() => tanks.tanks
    .map((tank) => ({ tank, owner: (tank.owners || []).find((owner) => owner.customer_id === customerId) }))
    .filter(({ owner }) => owner && Number(owner.kg) > 0), [tanks.tanks, customerId])
  // the only tank with the customer's oil is chosen once the tanks are in
  useEffect(() => {
    if (!form.tankId && ownTanks.length === 1) setForm((previous) => ({ ...previous, tankId: String(ownTanks[0].tank.id) }))
  }, [ownTanks, form.tankId])

  // the category the register has for the customer's oil in the chosen tank (GET /quality/tanks/{id}/)
  const [register, setRegister] = useState(null)
  useEffect(() => {
    if (!form.tankId) return undefined
    const controller = new AbortController()
    apiFetch(`/quality/tanks/${form.tankId}/`, { signal: controller.signal })
      .then((view) => {
        const owner = (view?.owners || []).find((item) => item.customer?.id === customerId)
        setRegister({ tankId: form.tankId, category: owner?.category || null })
      })
      // only a proposal: without the register the office chooses the category
      .catch(() => {})
    return () => controller.abort()
  }, [form.tankId, customerId])

  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }
  const chosenTank = tanks.tanks.find((tank) => String(tank.id) === form.tankId)
  // a DOP/IGP lot is never a TL1 (guida SIAN v6 p. 105): labelled, whatever the policy's default
  const certified = tankCertification(chosenTank)
  const labelled = certified ? true : (form.labelled ?? policy?.bottling_default_labelled ?? true)
  const known = register?.tankId === form.tankId ? register.category : null
  const proposed = CATEGORIES.includes(known) && !NOT_PACKAGEABLE.includes(known) ? known : null
  const category = form.category ?? proposed ?? 'evo'
  const toConfirm = CONFIRM_CATEGORIES.includes(category)
  const lines = (formats || []).map((fmt) => ({ fmt, units: parseUnits(form.units[fmt.id]) })).filter((line) => line.units)
  const badUnits = Object.values(form.units).some((text) => String(text).trim() !== '' && parseUnits(text) === null)
  const liters = sumLiters(lines.map((line) => lineLiters(line.fmt.capacity_liters, line.units)))
  const kg = parseKg(form.kg)
  const density = kg && lines.length ? impliedDensity(kg, liters) : null
  const outOfRange = density && policy ? densityOutOfRange(density, policy.bottling_density_min, policy.bottling_density_max) : false
  const term = Number.isInteger(policy?.sian_reg_days) ? policy.sian_reg_days : undefined
  const late = isLateDate(form.date, today, term)
  const future = form.date > today
  const reasonOk = reasonValid(form.reason)
  const catering = lines.some((line) => line.fmt.for_catering)
  const chosen = ownTanks.find(({ tank }) => String(tank.id) === form.tankId)
  // the DOP/IGP origins are of the lots of a DOP/IGP tank only: a DOP/IGP default of the rules is
  // not offered here, the first other origin is, and it is sent (the server would apply its default)
  const origins = (Array.isArray(policy?.origin_codes) ? policy.origin_codes : []).filter((code) => !DOP_ORIGINS.includes(code))
  const rulesDefault = policy?.default_origin_code ?? null
  const defaultOrigin = origins.includes(rulesDefault) ? rulesDefault : (origins[0] ?? null)
  const origin = form.origin ?? defaultOrigin
  // after an origin_required the origin chosen is always sent: the rules may have changed meanwhile
  const [originAsked, setOriginAsked] = useState(false)
  const originField = !certified && origins.length > 0
  const valid = Boolean(form.tankId) && Boolean(kg) && lines.length > 0 && !badUnits && Boolean(form.date) && !future
    && (!late || reasonOk) && Boolean(category) && !NOT_PACKAGEABLE.includes(category) && (!toConfirm || form.confirmUnclassified)

  const save = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (busyRef.current || !valid || done) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const payload = {
      tank_id: Number(form.tankId),
      bulk_kg: kg,
      lines: lines.map((line) => ({ format_id: line.fmt.id, units: line.units })),
      category,
      labelled,
      ...(toConfirm && form.confirmUnclassified ? { acknowledge: [UNCLASSIFIED_WARNING] } : {}),
      ...(!certified && origin && (originAsked || origin !== rulesDefault) ? { origin_code: origin } : {}),
      ...(form.date !== today ? { performed_at: form.date } : {}),
      ...(form.bestBefore ? { best_before: form.bestBefore } : {}),
      ...(form.harvest.trim() ? { harvest_campaign: form.harvest.trim() } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(late ? { reason: form.reason.trim() } : {}),
    }
    try {
      const answer = await apiFetch(`/bottling/orders/${order.id}/runs/`, { method: 'POST', body: payload, idempotencyKey: keys.current.keyFor(payload) })
      keys.current.settle()
      setDone(answer)
      onSaved?.(answer)
    } catch (failure) {
      keys.current.settle(failure)
      if (failure?.code === 'origin_required') setOriginAsked(true)
      setError({ code: failure?.code || 'request', message: bottlingErrorText(t, failure, 'bottling.run.failed') })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const locked = busy || Boolean(done)
  let tankHelp
  if (chosen) tankHelp = t('bottling.run.available', { kg: kgText(chosen.owner.kg) })
  else if (ownTanks.length === 0 && !tanks.loading) tankHelp = t('bottling.run.no_tanks')
  let labelledHelp = labelled ? t('bottling.run.labelled_help') : t('bottling.run.unlabelled_help')
  if (certified) labelledHelp = t('bottling.run.dop_labelled_help')
  let dateError = null
  if (future) dateError = t('bottling.errors.invalid_date')
  else if (!form.date) dateError = t('bottling.run.date_required')

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={done ? 'bottling-run-done' : 'bottling-run-cancel'}>
        {t('bottling.close')}
      </Button>
      {!done && (
        <OnlineOnly>
          <Button variant="filled" onClick={save} loading={busy} disabled={!policy || !formats} data-test-subj="bottling-run-save">{t('bottling.run.save')}</Button>
        </OnlineOnly>
      )}
    </Group>
  )

  return (
    <FormDrawer
      title={t('bottling.run.title', { id: order.id, customer: order.customer.customer_number })}
      onClose={onClose}
      onSubmit={save}
      busy={busy}
      footer={footer}
      data-test-subj="bottling-run-flyout"
    >
      <ErrorAlert error={loadError} data-test-subj="bottling-run-load-error" />
      {!loadError && (!policy || !formats) && <Skeleton height={240} />}
      {policy && formats && (
        <>
          {error && (error.code !== 'origin_required' || !originField) && <ErrorAlert error={error.message} data-code={error.code} data-test-subj="bottling-run-error" />}
          <NativeSelect
            label={t('bottling.run.tank')}
            value={form.tankId}
            onChange={(event) => set('tankId')(event.currentTarget.value)}
            data={[
              ...(form.tankId ? [] : [{ value: '', label: '', disabled: true }]),
              ...ownTanks.map(({ tank, owner }) => ({ value: String(tank.id), label: `${tankLabel(tank)} · ${kgText(owner.kg)}` })),
            ]}
            description={tankHelp}
            error={submitted && !form.tankId ? t('bottling.run.tank_required') : null}
            disabled={locked}
            withAsterisk
            data-test-subj="bottling-run-tank"
          />
          <DecimalInput
            label={t('bottling.run.kg')}
            description={t('bottling.run.kg_help')}
            unit="kg"
            value={form.kg}
            onChange={set('kg')}
            error={submitted && !kg ? t('bottling.run.kg_invalid') : null}
            disabled={locked}
            withAsterisk
            data-test-subj="bottling-run-kg"
          />
          <Stack gap="xs">
            <Title order={4}>{t('bottling.run.units')}</Title>
            <SimpleGrid cols={2} spacing="sm">
              {formats.map((fmt) => {
                const typed = form.units[fmt.id] ?? ''
                const bad = typed.trim() !== '' && parseUnits(typed) === null
                return (
                  <TextInput
                    key={fmt.id}
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    label={`${fmt.name} (${capacityText(fmt.capacity_liters)})`}
                    value={typed}
                    onChange={(event) => set('units')({ ...form.units, [fmt.id]: event.currentTarget.value })}
                    error={bad ? t('bottling.form.quantity_invalid') : null}
                    disabled={locked}
                    data-test-subj={`bottling-run-units-${fmt.code}`}
                  />
                )
              })}
            </SimpleGrid>
            {submitted && lines.length === 0 && <Text size="sm" c="red">{t('bottling.form.lines_required')}</Text>}
          </Stack>
          <SimpleGrid cols={2} spacing="sm">
            <div>
              <Text size="xs" c="dimmed">{t('bottling.run.liters')}</Text>
              <Text fw={600} data-test-subj="bottling-run-liters">{litersText(liters)}</Text>
            </div>
            <div>
              <Text size="xs" c="dimmed">{t('bottling.run.density')}</Text>
              <Text fw={600} data-test-subj="bottling-run-density">{densityText(density)}</Text>
            </div>
          </SimpleGrid>
          {outOfRange && (
            <Notice
              tone="warning"
              title={t('bottling.warnings.density_out_of_range', { density: densityText(density), min: densityText(policy.bottling_density_min), max: densityText(policy.bottling_density_max) })}
              data-test-subj="bottling-run-density-warning"
            >
              {t('bottling.run.density_help')}
            </Notice>
          )}
          {catering && <Notice tone="info" title={t('bottling.formats.catering_note')} data-test-subj="bottling-run-catering" />}
          <DateField
            label={t('bottling.run.date')}
            max={today}
            value={form.date}
            onChange={set('date')}
            error={dateError}
            description={late ? t('bottling.run.late_help', { days: term ?? 6 }) : t('bottling.run.date_help')}
            disabled={locked}
            withAsterisk
            data-test-subj="bottling-run-date"
          />
          {late && (
            <Textarea
              label={t('bottling.run.late_reason')}
              description={t('bottling.reason.help')}
              autosize
              minRows={2}
              maxLength={REASON_MAX}
              value={form.reason}
              onChange={(event) => set('reason')(event.currentTarget.value)}
              error={submitted && !reasonOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : null}
              disabled={locked}
              withAsterisk
              data-test-subj="bottling-run-reason"
            />
          )}
          <NativeSelect
            label={t('bottling.run.category')}
            description={known ? t('bottling.run.category_register', { category: t(`bottling.categories.${known}`, { defaultValue: known }) }) : undefined}
            value={category}
            onChange={(event) => set('category')(event.currentTarget.value)}
            data={CATEGORIES.map((code) => ({
              value: code,
              label: NOT_PACKAGEABLE.includes(code) ? t('bottling.run.not_packageable', { category: t(`bottling.categories.${code}`) }) : t(`bottling.categories.${code}`),
              disabled: NOT_PACKAGEABLE.includes(code),
            }))}
            disabled={locked}
            withAsterisk
            data-test-subj="bottling-run-category"
          />
          {originField && (
            <NativeSelect
              label={t('bottling.run.origin')}
              description={t('bottling.run.origin_help')}
              value={origin ?? ''}
              onChange={(event) => set('origin')(event.currentTarget.value)}
              data={origins.map((code) => ({ value: code, label: `${code} - ${t(`labels.origins.${code}`, { defaultValue: code })}` }))}
              disabled={locked}
              // the rules' DOP/IGP default the tank does not justify: the server asks for the origin
              error={error?.code === 'origin_required' ? error.message : undefined}
              data-test-subj="bottling-run-origin"
            />
          )}
          {toConfirm && (
            <Notice tone="warning" title={t('bottling.warnings.tl_unclassified')} data-test-subj="bottling-run-unclassified">
              <Stack gap="xs">
                <Checkbox
                  label={t('bottling.run.unclassified_confirm')}
                  checked={form.confirmUnclassified}
                  onChange={(event) => set('confirmUnclassified')(event.currentTarget.checked)}
                  disabled={locked}
                  data-test-subj="bottling-run-unclassified-confirm"
                />
                {submitted && !form.confirmUnclassified && (
                  <Text size="sm" c="red" data-test-subj="bottling-run-unclassified-required">{t('bottling.run.unclassified_required')}</Text>
                )}
              </Stack>
            </Notice>
          )}
          {certified && (
            <Notice
              tone="info"
              title={t('bottling.run.dop_title', { certification: certified.certification.toUpperCase(), name: certified.name || '—' })}
              data-test-subj="bottling-run-dop"
            />
          )}
          <Switch
            label={t('bottling.run.labelled')}
            description={labelledHelp}
            checked={labelled}
            onChange={(event) => set('labelled')(event.currentTarget.checked)}
            disabled={locked || Boolean(certified)}
            data-test-subj="bottling-run-labelled"
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <DateField
              label={t('bottling.run.best_before')}
              description={t('bottling.run.best_before_help')}
              min={form.date}
              value={form.bestBefore}
              onChange={set('bestBefore')}
              disabled={locked}
              data-test-subj="bottling-run-best-before"
            />
            <TextInput
              label={t('bottling.run.harvest')}
              description={t('bottling.run.harvest_help')}
              maxLength={9}
              placeholder="2026/2027"
              value={form.harvest}
              onChange={(event) => set('harvest')(event.currentTarget.value)}
              disabled={locked}
              data-test-subj="bottling-run-harvest"
            />
          </SimpleGrid>
          <TextInput
            label={t('bottling.run.notes')}
            description={t('bottling.reason.help')}
            maxLength={500}
            value={form.notes}
            onChange={(event) => set('notes')(event.currentTarget.value)}
            disabled={locked}
            data-test-subj="bottling-run-notes"
          />
          {done && (
            <Notice tone="success" title={t('bottling.run.lot_assigned', { lot: done.lot_code })} data-test-subj="bottling-run-lot">
              <Stack gap={4}>
                <Text size="sm">{t('bottling.run.saved_text', { liters: litersText(done.run?.liters_obtained), density: densityText(done.run?.density_implied) })}</Text>
                {(done.warnings || []).length > 0 && (
                  <List size="sm">
                    {done.warnings.map((warning, index) => (
                      <List.Item key={`${warning.code}-${index}`} data-test-subj={`bottling-run-warning-${warning.code}`}>{bottlingWarningText(t, warning)}</List.Item>
                    ))}
                  </List>
                )}
                {done.run && !done.run.labelled && <Text size="sm">{t('bottling.run.sign_reminder')}</Text>}
              </Stack>
            </Notice>
          )}
        </>
      )}
    </FormDrawer>
  )
}
