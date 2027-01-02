import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconArrowBackUp, IconFileText, IconHistory, IconPackageExport, IconPlus, IconTag } from '@tabler/icons-react'
import { can } from '../../capabilities'
import useLayoutMode from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { FOUR_DIGIT_YEAR, apiDecimal, formatDate, formatDateTime, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge, WarningList, notify } from '../../ui'
import { DOP_ORIGINS, bottlingErrorText, capacityText, lineLiters, litersText, parseUnits, sumLiters, tankCertification } from '../bottling/bottlingModel'
import { printSign } from '../bottling/ddtPrint'
import LabelledModal from '../bottling/LabelledModal'
import { attemptKeys, codeText, kgText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { loadFormats, loadMillLots, loadMovements, loadTmcProposal, recordMillLot, recordMovement, recordSale, reverseMovement } from './labelsApi'
import { ADJUSTMENT_KINDS, CATEGORIES, CLASSIFIED_ONLY_KINDS, OFFICE_KINDS, REASON_KINDS, labelsErrorText, labelsWarningText, notForSale, reasonValid, unclassified } from './labelsModel'

const KG = /^\d{1,7}([.,]\d{1,2})?$/
// the codes asked so far with those of a new 409 confirmation_required: a write may be asked twice
const withCodes = (codes, warnings) => [...new Set([...codes, ...warnings.map((warning) => warning?.code).filter(Boolean)])]
// longer than a double-click: its second half lands on the confirmation that replaced "Registra"
const CONFIRM_ARM_MS = 600
const NO_ROWS = Object.freeze([])

// A confirmation the server asked for (`pending`: a new value at each answer, null without one).
// Its notice (noticeRef, focusable) is brought into view and focused by reveal(), when it appears
// and on Enter, which never confirms; the footer's button that confirms is `armed` only
// CONFIRM_ARM_MS after it appears.
function useConfirmation(pending) {
  const noticeRef = useRef(null)
  const [armedFor, setArmedFor] = useState(null)
  useEffect(() => {
    if (!pending) return undefined
    const timer = setTimeout(() => setArmedFor(pending), CONFIRM_ARM_MS)
    return () => clearTimeout(timer)
  }, [pending])
  const reveal = () => {
    const notice = noticeRef.current
    if (!notice) return
    notice.focus({ preventScroll: true })
    notice.scrollIntoView?.({ block: 'center' })
  }
  return { noticeRef, reveal, armed: Boolean(pending) && armedFor === pending }
}

// A lot of the mill's own oil: an L (or an L1 to label later) from the mill's oil in a tank, the
// TMC proposed by the policy (a practice), the harvest campaign when all of one harvest, the
// origin of the oil for a tank without a DOP/IGP certification.
function MillLotFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { active: tanks } = useStockTanks()
  const [formats, setFormats] = useState([])
  const [formatsError, setFormatsError] = useState(null)
  const [policy, setPolicy] = useState(null)
  const [policyError, setPolicyError] = useState(null)
  // a retry of a failed read (formats or rules) reads both again
  const [attempt, setAttempt] = useState(0)
  const [form, setForm] = useState({ tank_id: '', bulk_kg: '', category: 'evo', labelled: true, best_before: '', harvest_campaign: '', origin: null, units: {} })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [originError, setOriginError] = useState(null)
  // after an origin_required the origin chosen is always sent: the rules may have changed meanwhile
  const [originAsked, setOriginAsked] = useState(false)
  const [warnings, setWarnings] = useState([])
  // the codes the server asked to confirm so far, sent back together
  const [asked, setAsked] = useState([])
  const [pending, setPending] = useState(null)
  const keys = useRef(attemptKeys())
  const offline = useOnlineOnly()
  const confirmation = useConfirmation(asked.length > 0 ? asked : null)

  useEffect(() => {
    const request = new AbortController()
    setFormatsError(null)
    loadFormats({ signal: request.signal }).then(setFormats).catch((failure) => {
      if (failure?.name !== 'AbortError') setFormatsError(labelsErrorText(t, failure, 'labels.stock.lot_failed'))
    })
    setPolicyError(null)
    apiFetch('/admin-policy/bottling/', { signal: request.signal }).then(setPolicy).catch((failure) => {
      if (failure?.name !== 'AbortError') setPolicyError(labelsErrorText(t, failure, 'labels.stock.origins_failed'))
    })
    loadTmcProposal(millToday(), { signal: request.signal })
      .then((proposal) => setForm((previous) => (previous.best_before ? previous : { ...previous, best_before: proposal.best_before })))
      // only a proposal: without it the TMC is typed
      .catch(() => {})
    return () => request.abort()
  }, [t, attempt])

  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (key === 'origin' || key === 'tank_id') setOriginError(null)
    // what the server asked to confirm was about that tank and category
    if (key === 'tank_id' || key === 'category') {
      setWarnings([])
      setAsked([])
    }
  }
  const millTanks = tanks.filter((tank) => (tank.owners || []).some((owner) => owner.customer_id == null && Number(owner.kg) > 0))
  const certified = tankCertification(tanks.find((tank) => String(tank.id) === form.tank_id))
  // the DOP/IGP origins are of the lots of a DOP/IGP tank only: a DOP/IGP default of the rules is
  // not offered here, the first other origin is, and it is sent (the server would apply its default)
  const origins = (Array.isArray(policy?.origin_codes) ? policy.origin_codes : []).filter((code) => !DOP_ORIGINS.includes(code))
  const rulesDefault = policy?.default_origin_code ?? null
  const origin = form.origin ?? (origins.includes(rulesDefault) ? rulesDefault : (origins[0] ?? null))
  const lines = formats.map((format) => ({ format, units: parseUnits(form.units[format.id]) })).filter((line) => line.units)
  const liters = sumLiters(lines.map((line) => lineLiters(line.format.capacity_liters, line.units)))
  // the lot's origin is chosen from the rules: without them (still read, or failed) a tank without a
  // certification would get the rules' default from the server, possibly a DOP/IGP one
  const originKnown = certified || origins.length > 0
  const originField = !certified && origins.length > 0
  const valid = form.tank_id !== '' && KG.test(form.bulk_kg.trim()) && lines.length > 0 && (!form.harvest_campaign || /^\d{4}\/\d{4}$/.test(form.harvest_campaign))
    && originKnown

  const submit = async (event, acknowledge = []) => {
    event?.preventDefault?.()
    if (busy || !valid || offline.disabled) return
    setBusy(true)
    setError(null)
    const body = {
      tank_id: Number(form.tank_id), bulk_kg: apiDecimal(form.bulk_kg), category: form.category, labelled: form.labelled,
      best_before: form.best_before || null, harvest_campaign: form.harvest_campaign.trim(),
      ...(!certified && origin && (originAsked || origin !== rulesDefault) ? { origin_code: origin } : {}),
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
      if (failure instanceof ApiError && failure.code === 'confirmation_required') {
        const answered = failure.data?.warnings || []
        flushSync(() => {
          setWarnings(answered)
          setAsked((previous) => withCodes(previous, answered))
        })
        confirmation.reveal()
      }
      // the rules' DOP/IGP default the tank does not justify: the server asks for the origin, under
      // its field when the form shows it
      const asked = failure instanceof ApiError && failure.code === 'origin_required'
      if (asked) setOriginAsked(true)
      if (asked && originField) setOriginError(labelsErrorText(t, failure, 'labels.stock.lot_failed'))
      else setError(labelsErrorText(t, failure, 'labels.stock.lot_failed'))
    } finally {
      setBusy(false)
    }
  }

  const confirming = asked.length > 0
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="mill-lot-cancel">{t('labels.close')}</Button>
      {!pending && (
        <OnlineOnly>
          {confirming ? (
            <Button variant="filled" color="yellow" loading={busy} disabled={!confirmation.armed || !valid} onClick={() => submit(null, asked)}
              data-test-subj="mill-lot-confirm">
              {t('labels.stock.confirm')}
            </Button>
          ) : (
            <Button variant="filled" onClick={submit} loading={busy} disabled={!valid} data-test-subj="mill-lot-save">{t('labels.stock.record_lot')}</Button>
          )}
        </OnlineOnly>
      )}
    </Group>
  )

  return (
    <FormDrawer
      title={t('labels.stock.lot_new_title')}
      subtitle={t('labels.stock.lot_new_help')}
      onClose={onClose}
      // with a confirmation asked, Enter shows it: only the footer's button confirms
      onSubmit={(event) => (confirming ? confirmation.reveal() : submit(event))}
      busy={busy}
      footer={footer}
      data-test-subj="mill-lot-flyout"
    >
      {pending ? (
        <>
          <Notice tone="success" title={t('labels.stock.lot_done', { lot: pending.lot_code })} data-test-subj="mill-lot-done" />
          <WarningList warnings={warnings} textOf={(warning) => labelsWarningText(t, warning)} title={t('labels.warnings_title')} testSubj="mill-lot-warnings" />
        </>
      ) : (
        <>
          <ErrorAlert error={error} data-test-subj="mill-lot-error" />
          <NativeSelect
            label={t('labels.stock.tank')}
            description={millTanks.length ? undefined : t('labels.stock.no_mill_oil')}
            value={form.tank_id}
            onChange={(event) => set('tank_id')(event.currentTarget.value)}
            data={[
              ...(form.tank_id ? [] : [{ value: '', label: '', disabled: true }]),
              ...millTanks.map((tank) => {
                const mill = (tank.owners || []).find((owner) => owner.customer_id == null)
                return { value: String(tank.id), label: `${tankLabel(tank)} - ${tank.name} (${kgText(mill?.kg)})` }
              }),
            ]}
            disabled={busy}
            withAsterisk
            data-test-subj="mill-lot-tank"
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <DecimalInput
              label={t('labels.stock.bulk_kg')}
              unit="kg"
              value={form.bulk_kg}
              onChange={set('bulk_kg')}
              error={form.bulk_kg !== '' && !KG.test(form.bulk_kg.trim())}
              disabled={busy}
              withAsterisk
              data-test-subj="mill-lot-kg"
            />
            <NativeSelect
              label={t('labels.stock.category')}
              value={form.category}
              onChange={(event) => set('category')(event.currentTarget.value)}
              data={[...CATEGORIES, 'pending'].map((category) => ({ value: category, label: t(`labels.categories.${category}`) }))}
              disabled={busy}
              data-test-subj="mill-lot-category"
            />
          </SimpleGrid>
          <ErrorAlert error={policyError} onRetry={() => setAttempt((value) => value + 1)} data-test-subj="mill-lot-origins-error" />
          {originField && (
            <NativeSelect
              label={t('labels.stock.origin')}
              description={t('labels.stock.origin_help')}
              value={origin ?? ''}
              onChange={(event) => set('origin')(event.currentTarget.value)}
              data={origins.map((code) => ({ value: code, label: `${code} - ${t(`labels.origins.${code}`, { defaultValue: code })}` }))}
              error={originError}
              disabled={busy}
              data-test-subj="mill-lot-origin"
            />
          )}
          <Stack gap="xs">
            <Title order={4}>{t('labels.stock.formats')}</Title>
            <ErrorAlert error={formatsError} onRetry={() => setAttempt((value) => value + 1)} data-test-subj="mill-lot-formats-error" />
            <SimpleGrid cols={2} spacing="sm">
              {formats.map((format) => (
                <TextInput
                  key={format.id}
                  type="number"
                  min={0}
                  step={1}
                  label={`${format.code} - ${format.name} (${capacityText(format.capacity_liters)})`}
                  value={form.units[format.id] ?? ''}
                  onChange={(event) => {
                    const { value } = event.currentTarget
                    setForm((previous) => ({ ...previous, units: { ...previous.units, [format.id]: value } }))
                  }}
                  disabled={busy}
                  data-test-subj={`mill-lot-units-${format.code}`}
                />
              ))}
            </SimpleGrid>
            <Text size="sm" data-test-subj="mill-lot-liters">{t('labels.stock.liters', { liters: litersText(liters) })}</Text>
          </Stack>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <DateField
              label={t('labels.stock.best_before')}
              description={t('labels.stock.best_before_help')}
              value={form.best_before}
              onChange={set('best_before')}
              disabled={busy}
              data-test-subj="mill-lot-best-before"
            />
            <TextInput
              label={t('labels.stock.harvest_campaign')}
              description={t('labels.stock.harvest_help')}
              maxLength={9}
              value={form.harvest_campaign}
              onChange={(event) => set('harvest_campaign')(event.currentTarget.value)}
              disabled={busy}
              data-test-subj="mill-lot-harvest"
            />
          </SimpleGrid>
          <Switch
            label={t('labels.stock.labelled')}
            description={t('labels.stock.labelled_help')}
            checked={form.labelled}
            onChange={(event) => set('labelled')(event.currentTarget.checked)}
            disabled={busy}
            data-test-subj="mill-lot-labelled"
          />
          {warnings.length > 0 && (
            <Box ref={confirmation.noticeRef} tabIndex={-1} role="group" aria-label={t('labels.stock.to_confirm')} data-test-subj="mill-lot-confirmation">
              <WarningList warnings={warnings} textOf={(warning) => labelsWarningText(t, warning)} title={t('labels.warnings_title')} testSubj="mill-lot-warnings" />
            </Box>
          )}
        </>
      )}
    </FormDrawer>
  )
}

// The warnings a refused write asks to confirm, each with the server's detail: those of a 409
// confirmation_required, or the mix of a first 409 tank_mixed_origin (it names no warnings).
function confirmationsOf(failure) {
  const detail = failure.data?.detail
  let warnings = []
  if (failure.code === 'confirmation_required') warnings = failure.data?.warnings || []
  else if (failure.code === 'tank_mixed_origin') warnings = [{ ...failure.data, code: failure.code }]
  return warnings.filter((warning) => warning?.code).map((warning) => ({ detail, ...warning }))
}

// A warning to confirm: what confirming does (the mix), else its stock text, else what the server
// said (a code the UI does not know yet).
const confirmationText = (t, warning) => codeText(t, warning.code, ['labels.stock.confirmations', 'stock.warnings'], warning)
  ?? warning.detail ?? t('labels.warning_generic', { code: warning.code })

// A movement of a lot of the mill: a gift, a transfer to a shop, an emptying back to a tank (X), a
// breakage, a return (into quarantine); or a sale with a DDT (`finished-goods/sales/`). A return of
// a wholesale customer names it and its DDT; an emptying the server asks to confirm (409
// tank_mixed_origin, or confirmation_required with its warnings) is sent again with every code
// asked so far. A gift and a breakage only for can(user, 'stock.adjust').
function MovementFlyout({ lot, user, onClose, onSaved }) {
  const { t } = useTranslation()
  const { active: tanks } = useStockTanks()
  const formats = lot.stock.map((item) => item.format)
  const adjusts = can(user, 'stock.adjust')
  const kinds = [...OFFICE_KINDS, 'sale'].filter((kind) => (!notForSale(lot) || !CLASSIFIED_ONLY_KINDS.includes(kind))
    && (adjusts || !ADJUSTMENT_KINDS.includes(kind)))
  const [form, setForm] = useState({ kind: kinds[0], format_id: String(formats[0]?.id ?? ''), units: '', reason: '', tank_id: '', customer_id: '',
    document_number: '', document_date: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // what the server asked to confirm: the warnings of its last answer, the codes of all of them
  const [confirm, setConfirm] = useState(null)
  const confirmation = useConfirmation(confirm)
  const offline = useOnlineOnly()
  const keys = useRef(attemptKeys())
  const units = parseUnits(form.units)
  const item = lot.stock.find((row) => String(row.format.id) === form.format_id)
  const sale = form.kind === 'sale'
  const valid = form.format_id !== '' && units !== null && (!REASON_KINDS.includes(form.kind) || reasonValid(form.reason))
    && (form.kind !== 'emptying' || form.tank_id !== '') && (!sale || form.customer_id !== '')
    && (form.kind !== 'return' || !form.document_number.trim() || form.customer_id !== '')
  // a change that may change what the server says of the mix
  const change = (changes) => {
    setForm((previous) => ({ ...previous, ...changes }))
    setConfirm(null)
    setError(null)
  }
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))

  const submit = async (event, acknowledge = null) => {
    event?.preventDefault?.()
    if (busy || !valid || offline.disabled) return
    setBusy(true)
    setError(null)
    try {
      if (sale) {
        const body = { customer_id: Number(form.customer_id), lines: [{ run_id: lot.id, format_id: Number(form.format_id), units }] }
        const answer = await recordSale(body, { idempotencyKey: keys.current.keyFor(body) })
        onSaved({ sale: answer.note, warnings: answer.warnings })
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
      const answered = form.kind === 'emptying' && failure instanceof ApiError ? confirmationsOf(failure) : []
      if (answered.length) {
        flushSync(() => setConfirm((previous) => ({ warnings: answered, codes: withCodes(previous?.codes ?? [], answered) })))
        confirmation.reveal()
        return
      }
      setError(labelsErrorText(t, failure, 'labels.stock.movement_failed'))
    } finally {
      setBusy(false)
    }
  }

  // with a confirmation asked, the footer's button confirms it (a plain resend would be asked again)
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="fg-movement-cancel">{t('labels.close')}</Button>
      <OnlineOnly>
        {confirm ? (
          <Button variant="filled" color="yellow" onClick={() => submit(null, confirm.codes)} loading={busy} disabled={!confirmation.armed || !valid}
            data-test-subj="fg-movement-confirm-mix">
            {t('labels.stock.mix_confirm')}
          </Button>
        ) : (
          <Button variant="filled" onClick={submit} loading={busy} disabled={!valid} data-test-subj="fg-movement-save">{t('labels.stock.record')}</Button>
        )}
      </OnlineOnly>
    </Group>
  )

  return (
    // with a confirmation asked, Enter shows it: only the footer's button confirms
    <FormDrawer title={t('labels.stock.movement_title', { lot: lot.lot_code })} size="sm" onClose={onClose}
      onSubmit={(event) => (confirm ? confirmation.reveal() : submit(event))} busy={busy} footer={footer} data-test-subj="fg-movement-flyout">
      <ErrorAlert error={error} data-test-subj="fg-movement-error" />
      <NativeSelect
        label={t('labels.stock.kind')}
        description={t(`labels.stock.kind_help_${form.kind}`)}
        value={form.kind}
        onChange={(event) => change({ kind: event.currentTarget.value })}
        disabled={busy}
        data-test-subj="fg-movement-kind"
      >
        {kinds.map((kind) => <option key={kind} value={kind} data-test-subj={`fg-movement-kind-${kind}`}>{t(`labels.kinds.${kind}`)}</option>)}
      </NativeSelect>
      <NativeSelect
        label={t('labels.stock.format')}
        description={item ? t('labels.stock.available', { units: item.available_units }) : undefined}
        value={form.format_id}
        onChange={(event) => set('format_id')(event.currentTarget.value)}
        data={formats.map((format) => ({ value: String(format.id), label: `${format.code} (${capacityText(format.capacity_liters)})` }))}
        disabled={busy}
        data-test-subj="fg-movement-format"
      />
      <TextInput
        type="number"
        min={1}
        step={1}
        label={t('labels.stock.units')}
        description={units && item ? litersText(lineLiters(item.format.capacity_liters, units)) : undefined}
        value={form.units}
        onChange={(event) => set('units')(event.currentTarget.value)}
        disabled={busy}
        withAsterisk
        data-test-subj="fg-movement-units"
      />
      {form.kind === 'emptying' && (
        <NativeSelect
          label={t('labels.stock.into_tank')}
          value={form.tank_id}
          onChange={(event) => change({ tank_id: event.currentTarget.value })}
          data={[
            ...(form.tank_id ? [] : [{ value: '', label: '', disabled: true }]),
            ...tanks.map((tank) => ({ value: String(tank.id), label: `${tankLabel(tank)} - ${tank.name}` })),
          ]}
          disabled={busy}
          withAsterisk
          data-test-subj="fg-movement-tank"
        />
      )}
      {form.kind === 'return' && (
        <>
          <CustomerPicker
            label={t('labels.stock.return_customer')}
            description={t('labels.stock.return_customer_help')}
            value={form.customer_id}
            onChange={(value) => change({ customer_id: String(value || '') })}
            disabled={busy}
            data-test-subj="fg-movement-return-customer"
          />
          <SimpleGrid type="container" cols={{ base: 1, '24rem': 2 }} spacing="sm">
            <TextInput
              label={t('labels.stock.document_number')}
              maxLength={40}
              value={form.document_number}
              onChange={(event) => change({ document_number: event.currentTarget.value })}
              error={form.document_number.trim() && !form.customer_id ? t('labels.stock.document_needs_customer') : null}
              disabled={busy}
              data-test-subj="fg-movement-document_number"
            />
            <DateField
              label={t('labels.stock.document_date')}
              value={form.document_date}
              onChange={(value) => change({ document_date: value })}
              disabled={busy}
              data-test-subj="fg-movement-document_date"
            />
          </SimpleGrid>
        </>
      )}
      {sale && (
        <CustomerPicker
          label={t('labels.stock.buyer')}
          value={form.customer_id}
          onChange={(value) => set('customer_id')(String(value || ''))}
          disabled={busy}
          withAsterisk
          data-test-subj="fg-movement-customer"
        />
      )}
      {!sale && (
        <TextInput
          label={t('labels.stock.reason')}
          description={REASON_KINDS.includes(form.kind) ? t('labels.stock.reason_required') : t('labels.stock.reason_optional')}
          maxLength={200}
          value={form.reason}
          onChange={(event) => set('reason')(event.currentTarget.value)}
          error={REASON_KINDS.includes(form.kind) && form.reason !== '' && !reasonValid(form.reason)}
          disabled={busy}
          withAsterisk={REASON_KINDS.includes(form.kind)}
          data-test-subj="fg-movement-reason"
        />
      )}
      <Text size="xs" c="dimmed">{t('labels.no_personal_data')}</Text>
      {confirm && (
        <Box ref={confirmation.noticeRef} tabIndex={-1} role="group" aria-label={t('labels.stock.to_confirm')} data-test-subj="fg-movement-confirmation">
          <WarningList warnings={confirm.warnings} textOf={(warning) => confirmationText(t, warning)} title={t('labels.warnings_title')} testSubj="fg-movement-mix" />
        </Box>
      )}
    </FormDrawer>
  )
}

// The movements of a lot, reversed with a reason (can(user, 'stock.adjust')).
function Movements({ lot, user, version, onChanged }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState(null) // null until the first answer
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [reversing, setReversing] = useState(null)
  const canReverse = can(user, 'stock.adjust')

  useEffect(() => {
    const request = new AbortController()
    loadMovements(lot.id, { signal: request.signal })
      .then((list) => {
        setRows(list)
        setError(null)
      })
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setError(labelsErrorText(t, failure, 'labels.stock.load_failed'))
      })
    return () => request.abort()
  }, [lot.id, version, attempt, t])

  // the old error goes at once: a history never read shows its skeleton while the retry reads
  const retry = () => {
    setError(null)
    setAttempt((value) => value + 1)
  }

  const reverse = async (reason) => {
    try {
      await reverseMovement(reversing.id, reason)
    } catch (failure) {
      throw labelsErrorText(t, failure, 'labels.stock.movement_failed')
    }
    notify.success(t('labels.stock.reversed_done'))
    setReversing(null)
    onChanged()
  }

  const columns = [
    { field: 'occurred_at', name: t('labels.stock.when'), dataType: 'date', render: (value) => formatDateTime(value) },
    {
      field: 'kind', name: t('labels.stock.kind'), render: (kind, row) => (
        <Group gap={4} wrap="wrap">
          <span>{t(`labels.kinds.${kind}`, { defaultValue: kind })}</span>
          {row.quarantine && <StatusBadge tone="warning">{t('labels.stock.quarantine')}</StatusBadge>}
          {row.reversed && <StatusBadge>{t('labels.stock.reversed')}</StatusBadge>}
        </Group>
      ),
    },
    { field: 'format', name: t('labels.stock.format'), sortable: false, render: (format) => format?.code },
    { field: 'units', name: t('labels.stock.units'), align: 'right', render: (value, row) => `${row.direction > 0 ? '+' : '−'}${value}` },
    { field: 'liters', name: t('labels.stock.liters_short'), align: 'right', dataType: 'number', render: (value) => litersText(value) },
    {
      field: 'tank', name: t('labels.stock.tank'), sortable: false,
      render: (tank, row) => {
        if (tank) return `${tankLabel(tank)} (${kgText(row.kg)})`
        return row.delivery_note ? t('labels.stock.ddt', { label: row.delivery_note.label }) : '—'
      },
    },
  ]
  const actions = canReverse ? [{
    name: t('labels.stock.reverse'),
    isPrimary: true,
    available: (row) => row.reversible,
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button variant="subtle" size="xs" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => setReversing(row)} data-test-subj="fg-movement-reverse">
          {t('labels.stock.reverse')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Box data-test-subj={`fg-movements-${lot.lot_code}`}>
      <ErrorAlert error={error} onRetry={retry} data-test-subj="fg-movements-error" />
      {/* a failed read is its error, never an empty history under it */}
      {(!error || rows?.length > 0) && (
        <DataTable
          items={rows ?? NO_ROWS}
          loading={rows === null}
          columns={columns}
          actions={actions}
          searchable={false}
          caption={t('labels.stock.movements')}
          rowProps={(row) => ({ 'data-test-subj': `fg-movement-row-${row.id}` })}
        />
      )}
      {reversing && (
        <ReasonModal
          testSubj="fg-movement-reverse"
          title={t('labels.stock.reverse')}
          label={t('labels.stock.reverse_reason')}
          confirmLabel={t('labels.stock.reverse')}
          onClose={() => setReversing(null)}
          onConfirm={reverse}
        />
      )}
    </Box>
  )
}

// The lots of the mill's own oil with their stock per format, the returns in quarantine, the TMC;
// a new lot (can(user, 'labels.write')), a movement or a sale of a lot, its movements. A lot
// bottled without labels (L1) has its sign and its labelling; a lot without DDT is reversed
// (can(user, 'stock.adjust')), the server refusing it while other movements of it stand.
export default function StockTab({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  // in a card the two actions share the title's line: without their icons the lot code keeps its line
  const { cards } = useLayoutMode()
  const editable = can(user, 'labels.write')
  const [modal, setModal] = useState(null)
  const keys = useRef(attemptKeys())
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

  const sign = async (lot) => {
    try {
      await printSign(lot)
    } catch (failure) {
      notify.error(bottlingErrorText(t, failure, 'bottling.lots.sign_failed'))
    }
  }

  const reverse = async (reason) => {
    const path = `/bottling/runs/${modal.lot.id}/reverse/`
    try {
      await apiFetch(path, { method: 'POST', body: { reason }, idempotencyKey: keys.current.keyFor({ path, reason }) })
      keys.current.settle()
    } catch (failure) {
      keys.current.settle(failure)
      throw labelsErrorText(t, failure, 'bottling.lots.reverse_failed')
    }
    notify.success(t('bottling.lots.reversed_ok', { lot: modal.lot.lot_code }))
    setModal(null)
    load()
  }
  const columns = [
    {
      field: 'lot_code', name: t('labels.stock.lot'), render: (code, lot) => (
        <Group gap={4} wrap="wrap">
          <span>{code}</span>
          <StatusBadge variant="outline">{lot.operation}</StatusBadge>
          {(lot.cold_extraction || lot.first_cold_pressing) && <StatusBadge tone="info">{t('labels.stock.cold')}</StatusBadge>}
          {unclassified(lot) && <StatusBadge tone="warning" data-test-subj="fg-lot-unclassified">{t('labels.categories.pending')}</StatusBadge>}
          {lot.labelled_at && (
            <StatusBadge tone="success" data-test-subj="fg-lot-labelled-on">
              {t('bottling.lots.labelled_on', { date: formatDate(lot.labelled_at) })}
            </StatusBadge>
          )}
        </Group>
      ),
    },
    { field: 'performed_on', name: t('labels.stock.performed_on'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR) },
    { field: 'category', name: t('labels.stock.category'), render: (category) => t(`labels.categories.${category}`, { defaultValue: category }) },
    { field: 'best_before', name: t('labels.stock.best_before'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR) },
    {
      field: 'stock', name: t('labels.stock.stock'), sortable: false,
      render: (stock, lot) => (
        <Stack gap={0}>
          {stock.map((item) => (
            <Text key={item.format.id} size="sm" data-test-subj={`fg-lot-stock-${lot.lot_code}-${item.format.code}`}>
              {t('labels.stock.units_of', { units: item.available_units, produced: item.produced_units, format: item.format.code })}
              {item.quarantine_units ? ` · ${t('labels.stock.in_quarantine', { units: item.quarantine_units })}` : ''}
            </Text>
          ))}
        </Stack>
      ),
    },
  ]
  const actions = [
    {
      name: t('labels.stock.move'),
      isPrimary: true,
      available: () => editable,
      render: (lot) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={cards ? undefined : <IconPackageExport size={14} />} onClick={() => setMoving(lot)} data-test-subj="fg-lot-move">
            {t('labels.stock.move')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('labels.stock.history'),
      isPrimary: true,
      render: (lot) => (
        <Button variant="subtle" size="xs" leftSection={cards ? undefined : <IconHistory size={14} />} onClick={() => setOpen(open === lot.id ? null : lot.id)}
          data-test-subj="fg-lot-history">
          {t('labels.stock.history')}
        </Button>
      ),
    },
    {
      name: t('bottling.lots.sign'),
      icon: IconFileText,
      available: (lot) => lot.sign_available,
      onClick: sign,
      'data-test-subj': 'fg-lot-sign',
    },
    {
      name: t('bottling.lots.label'),
      icon: IconTag,
      available: (lot) => editable && lot.labellable,
      enabled: () => !offline.disabled,
      onClick: (lot) => setModal({ kind: 'labelled', lot }),
      'data-test-subj': 'fg-lot-labelled',
    },
    {
      name: t('labels.stock.reverse_lot'),
      icon: IconArrowBackUp,
      color: 'danger',
      available: (lot) => lot.reversible && can(user, 'stock.adjust'),
      enabled: () => !offline.disabled,
      onClick: (lot) => setModal({ kind: 'reverse', lot }),
      'data-test-subj': 'fg-lot-reverse',
    },
  ]

  const opened = live.find((lot) => lot.id === open)
  return (
    <Stack gap="md">
      <Group justify="flex-end">
        {editable && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="fg-lot-new">{t('labels.stock.lot_new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj="fg-lot-table">
        <DataTable
          tableId="labels-mill-lots"
          loading={loading && lots.length === 0}
          error={error && lots.length === 0 ? error : undefined}
          onRetry={load}
          items={live}
          columns={columns}
          actions={actions}
          rowHeader="lot_code"
          caption={t('labels.stock.caption')}
          searchProps={{ placeholder: t('labels.stock.search') }}
          initialSort={{ field: 'performed_on', direction: 'desc' }}
          noItemsMessage={t('labels.stock.empty')}
          rowProps={(lot) => ({ 'data-test-subj': `fg-lot-row-${lot.lot_code}` })}
        />
      </Box>
      {opened && (
        <Stack gap="xs">
          <Title order={3} size="h5">{t('labels.stock.movements_of', { lot: opened.lot_code })}</Title>
          <Movements key={opened.id} lot={opened} user={user} version={version} onChanged={load} />
        </Stack>
      )}
      {modal?.kind === 'labelled' && (
        <LabelledModal run={modal.lot} onClose={() => setModal(null)} onDone={() => {
          notify.success(t('bottling.lots.labelled_ok', { lot: modal.lot.lot_code }))
          setModal(null)
          load()
        }} />
      )}
      {modal?.kind === 'reverse' && (
        <ReasonModal
          testSubj="fg-lot-reverse"
          title={t('bottling.lots.reverse_title', { lot: modal.lot.lot_code })}
          description={t('labels.stock.reverse_lot_text')}
          confirmLabel={t('labels.stock.reverse_lot')}
          onClose={() => setModal(null)}
          onConfirm={reverse}
        />
      )}
      {creating && <MillLotFlyout onClose={() => setCreating(false)} onSaved={(answer) => {
        notify.success(t('labels.stock.lot_done', { lot: answer.lot_code }))
        load()
      }} />}
      {moving && <MovementFlyout lot={moving} user={user} onClose={() => setMoving(null)} onSaved={(answer) => {
        notify.success(answer.sale ? t('labels.stock.sale_done', { label: answer.sale.label }) : t('labels.stock.movement_done'))
        for (const warning of answer.warnings || []) notify.warning(labelsWarningText(t, warning))
        load()
      }} />}
    </Stack>
  )
}
