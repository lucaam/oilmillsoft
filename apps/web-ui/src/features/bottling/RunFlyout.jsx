import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiDescriptionList,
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
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, fetchAll } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys, isLateDate, kgText, parseKg, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import {
  CATEGORIES,
  CONFIRM_CATEGORIES,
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

// "Registra confezionamento": the TL of a request (docs/specs/amministrazione-sian-pacchetti.md
// §8.3 "Esecuzione TL", §8.5; domain opinion §1, decisions 1-5). The tank with the customer's
// oil (`bottling-run-tank`), the bulk kg measured (`bottling-run-kg`), the units per format
// (`bottling-run-units-<formatCode>`, from the request's lines), the date (`bottling-run-date`:
// never in the future; past the SIAN term a reason, `bottling-run-reason`), the category
// (`bottling-run-category`: the codes of a milling, lampante not packageable, awaiting
// classification only once confirmed, `bottling-run-unclassified-confirm`, sent as `acknowledge`),
// TL or TL1 (`bottling-run-labelled`: always TL for a tank of DOP/IGP oil, `bottling-run-dop`), the
// best-before date and the harvest campaign. Preview of litres (`bottling-run-liters`: units x
// capacity, never kg / density) and density (`bottling-run-density`) with a warning outside the
// policy's range (`bottling-run-density-warning`): a warning only, the save goes on. Saved
// (`bottling-run-save`, POST /bottling/orders/{id}/runs/ with its Idempotency-Key): the lot
// assigned in an EuiCallOut success (`bottling-run-lot`) with the server's warnings. No undo:
// a TL is reversed. Props: { order, onClose, onSaved(answer) }.
export default function RunFlyout({ order, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    category: 'evo',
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
  useEffect(() => {
    if (!form.tankId && ownTanks.length === 1) setForm((previous) => ({ ...previous, tankId: String(ownTanks[0].tank.id) }))
  }, [ownTanks, form.tankId])

  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }
  const chosenTank = tanks.tanks.find((tank) => String(tank.id) === form.tankId)
  // a DOP/IGP lot is never a TL1 (guida v6 p. 105): labelled, whatever the policy's default
  const certified = tankCertification(chosenTank)
  const labelled = certified ? true : (form.labelled ?? policy?.bottling_default_labelled ?? true)
  const toConfirm = CONFIRM_CATEGORIES.includes(form.category)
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
  const valid = Boolean(form.tankId) && Boolean(kg) && lines.length > 0 && !badUnits && Boolean(form.date) && !future
    && (!late || reasonOk) && Boolean(form.category) && !NOT_PACKAGEABLE.includes(form.category) && (!toConfirm || form.confirmUnclassified)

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
      category: form.category,
      labelled,
      ...(toConfirm && form.confirmUnclassified ? { acknowledge: [UNCLASSIFIED_WARNING] } : {}),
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
      setError({ code: failure?.code || 'request', message: bottlingErrorText(t, failure, 'bottling.run.failed') })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const locked = busy || Boolean(done)
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="bottling-run-title" data-test-subj="bottling-run-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="bottling-run-title">{t('bottling.run.title', { id: order.id, customer: order.customer.customer_number })}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && <EuiCallOut size="s" color="danger" iconType="error" title={loadError} data-test-subj="bottling-run-load-error" />}
        {!loadError && (!policy || !formats) && <EuiSkeletonText lines={6} />}
        {policy && formats && (
          <EuiForm component="form" id="bottling-run-form" onSubmit={save} noValidate>
            <EuiFormRow label={t('bottling.run.tank')} fullWidth isInvalid={submitted && !form.tankId}
              error={submitted && !form.tankId ? t('bottling.run.tank_required') : undefined}
              helpText={chosen ? t('bottling.run.available', { kg: kgText(chosen.owner.kg) }) : (ownTanks.length === 0 && !tanks.loading ? t('bottling.run.no_tanks') : undefined)}>
              <EuiSelect fullWidth hasNoInitialSelection={!form.tankId} value={form.tankId} onChange={(event) => set('tankId')(event.target.value)}
                options={ownTanks.map(({ tank, owner }) => ({ value: String(tank.id), text: `${tankLabel(tank)} · ${kgText(owner.kg)}` }))}
                isLoading={tanks.loading} disabled={locked} data-test-subj="bottling-run-tank" />
            </EuiFormRow>
            <EuiFormRow label={t('bottling.run.kg')} fullWidth isInvalid={submitted && !kg} error={submitted && !kg ? t('bottling.run.kg_invalid') : undefined}
              helpText={t('bottling.run.kg_help')}>
              <EuiFieldNumber fullWidth min={0.01} step={0.01} inputMode="decimal" append="kg" value={form.kg} isInvalid={submitted && !kg}
                onChange={(event) => set('kg')(event.target.value)} disabled={locked} data-test-subj="bottling-run-kg" />
            </EuiFormRow>
            <EuiSpacer size="s" />
            <EuiText size="s"><h4>{t('bottling.run.units')}</h4></EuiText>
            {formats.map((fmt) => {
              const typed = form.units[fmt.id] ?? ''
              const bad = typed.trim() !== '' && parseUnits(typed) === null
              return (
                <EuiFormRow key={fmt.id} label={`${fmt.name} (${capacityText(fmt.capacity_liters)})`} fullWidth display="columnCompressed"
                  isInvalid={bad} error={bad ? t('bottling.form.quantity_invalid') : undefined}>
                  <EuiFieldNumber compressed={!touch} min={0} step={1} inputMode="numeric" value={typed} isInvalid={bad}
                    onChange={(event) => set('units')({ ...form.units, [fmt.id]: event.target.value })} disabled={locked}
                    data-test-subj={`bottling-run-units-${fmt.code}`} />
                </EuiFormRow>
              )
            })}
            {submitted && lines.length === 0 && <EuiText size="s" color="danger"><p>{t('bottling.form.lines_required')}</p></EuiText>}
            <EuiSpacer size="m" />
            <EuiDescriptionList type="column" compressed listItems={[
              { title: t('bottling.run.liters'), description: <span data-test-subj="bottling-run-liters">{litersText(liters)}</span> },
              { title: t('bottling.run.density'), description: <span data-test-subj="bottling-run-density">{densityText(density)}</span> },
            ]} />
            {outOfRange && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="bottling-run-density-warning"
                  title={t('bottling.warnings.density_out_of_range', { density: densityText(density), min: densityText(policy.bottling_density_min), max: densityText(policy.bottling_density_max) })}>
                  <p>{t('bottling.run.density_help')}</p>
                </EuiCallOut>
              </>
            )}
            {catering && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" iconType="iInCircle" title={t('bottling.formats.catering_note')} data-test-subj="bottling-run-catering" />
              </>
            )}
            <EuiSpacer size="m" />
            <EuiFormRow label={t('bottling.run.date')} fullWidth isInvalid={!form.date || future}
              error={future ? t('bottling.errors.invalid_date') : !form.date ? t('bottling.run.date_required') : undefined}
              helpText={late ? t('bottling.run.late_help', { days: term ?? 6 }) : t('bottling.run.date_help')}>
              <EuiFieldText fullWidth type="date" max={today} value={form.date} onChange={(event) => set('date')(event.target.value)} disabled={locked}
                data-test-subj="bottling-run-date" />
            </EuiFormRow>
            {late && (
              <EuiFormRow label={t('bottling.run.late_reason')} fullWidth isInvalid={submitted && !reasonOk}
                error={submitted && !reasonOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : undefined} helpText={t('bottling.reason.help')}>
                <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={form.reason} isInvalid={submitted && !reasonOk}
                  onChange={(event) => set('reason')(event.target.value)} disabled={locked} data-test-subj="bottling-run-reason" />
              </EuiFormRow>
            )}
            <EuiFormRow label={t('bottling.run.category')} fullWidth>
              <EuiSelect fullWidth value={form.category} onChange={(event) => set('category')(event.target.value)} disabled={locked}
                options={CATEGORIES.map((code) => ({ value: code, text: NOT_PACKAGEABLE.includes(code) ? t('bottling.run.not_packageable', { category: t(`bottling.categories.${code}`) }) : t(`bottling.categories.${code}`), disabled: NOT_PACKAGEABLE.includes(code) }))}
                data-test-subj="bottling-run-category" />
            </EuiFormRow>
            {toConfirm && (
              <>
                <EuiCallOut size="s" color="warning" iconType="warning" title={t('bottling.warnings.tl_unclassified')} data-test-subj="bottling-run-unclassified">
                  <EuiCheckbox id="bottling-run-unclassified-confirm" label={t('bottling.run.unclassified_confirm')} checked={form.confirmUnclassified}
                    onChange={(event) => set('confirmUnclassified')(event.target.checked)} disabled={locked} data-test-subj="bottling-run-unclassified-confirm" />
                </EuiCallOut>
                {submitted && !form.confirmUnclassified && (
                  <EuiText size="s" color="danger" data-test-subj="bottling-run-unclassified-required"><p>{t('bottling.run.unclassified_required')}</p></EuiText>
                )}
                <EuiSpacer size="s" />
              </>
            )}
            {certified && (
              <>
                <EuiCallOut size="s" iconType="iInCircle" data-test-subj="bottling-run-dop"
                  title={t('bottling.run.dop_title', { certification: certified.certification.toUpperCase(), name: certified.name || '—' })}>
                  <p>{t('bottling.run.dop_help')}</p>
                </EuiCallOut>
                <EuiSpacer size="s" />
              </>
            )}
            <EuiFormRow fullWidth helpText={certified ? t('bottling.run.dop_labelled_help') : labelled ? t('bottling.run.labelled_help') : t('bottling.run.unlabelled_help')}>
              <EuiSwitch label={t('bottling.run.labelled')} checked={labelled} onChange={(event) => set('labelled')(event.target.checked)} disabled={locked || Boolean(certified)}
                data-test-subj="bottling-run-labelled" />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" wrap responsive={false}>
              <EuiFlexItem css={{ minWidth: 180 }}>
                <EuiFormRow label={t('bottling.run.best_before')} fullWidth helpText={t('bottling.run.best_before_help')}>
                  <EuiFieldText fullWidth type="date" min={form.date} value={form.bestBefore} onChange={(event) => set('bestBefore')(event.target.value)}
                    disabled={locked} data-test-subj="bottling-run-best-before" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 160 }}>
                <EuiFormRow label={t('bottling.run.harvest')} fullWidth helpText={t('bottling.run.harvest_help')}>
                  <EuiFieldText fullWidth maxLength={9} placeholder="2026/2027" value={form.harvest} onChange={(event) => set('harvest')(event.target.value)}
                    disabled={locked} data-test-subj="bottling-run-harvest" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow label={t('bottling.run.notes')} fullWidth helpText={t('bottling.reason.help')}>
              <EuiFieldText fullWidth maxLength={500} value={form.notes} onChange={(event) => set('notes')(event.target.value)} disabled={locked}
                data-test-subj="bottling-run-notes" />
            </EuiFormRow>
            {error && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="danger" iconType="error" title={error.message} data-test-subj="bottling-run-error" data-code={error.code} />
              </>
            )}
            {done && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut color="success" iconType="check" title={t('bottling.run.lot_assigned', { lot: done.lot_code })} data-test-subj="bottling-run-lot">
                  <p>{t('bottling.run.saved_text', { liters: litersText(done.run?.liters_obtained), density: densityText(done.run?.density_implied) })}</p>
                  {(done.warnings || []).length > 0 && (
                    <ul>
                      {done.warnings.map((warning, index) => (
                        <li key={`${warning.code}-${index}`} data-test-subj={`bottling-run-warning-${warning.code}`}>{bottlingWarningText(t, warning)}</li>
                      ))}
                    </ul>
                  )}
                  {done.run && !done.run.labelled && <p>{t('bottling.run.sign_reminder')}</p>}
                </EuiCallOut>
              </>
            )}
          </EuiForm>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj={done ? 'bottling-run-done' : 'bottling-run-cancel'}>
              {t('bottling.close')}
            </EuiButtonEmpty>
          </EuiFlexItem>
          {!done && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" form="bottling-run-form" fill isLoading={busy} isDisabled={!policy || !formats} css={target} data-test-subj="bottling-run-save">
                  {t('bottling.run.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
