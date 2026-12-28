import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core'
import { IconArrowBackUp, IconCheck } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, EmptyState, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import ServerTable from './ServerTable'
import SianReasonModal from './SianReasonModal'
import { PAGE_SIZE, STATUS_TONES, kgText, paths, sianErrorText, tankText, useIdempotentSend } from './sianApi'

const KG = /^\d{1,7}([.,]\d{1,2})?$/

// The certification of the mill's DOP/IGP oil (`sian-certify-flyout`, fields `sian-certify-<field>`,
// `sian-certify-save`): the tank, the kg certified, the certificate's number and date, the control
// body, the day of the change (default today). Its line is a C9 (origin 13 → 12).
function CertifyFlyout({ onClose, onDone }) {
  const { t } = useTranslation()
  const formId = useId()
  const { tanks } = useStockTanks()
  const sender = useIdempotentSend()
  const [form, setForm] = useState({ tank_id: '', kg: '', certificate_number: '', certificate_date: '', certifying_body: '', certified_on: millToday() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setValue = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError('')
  }
  const set = (key) => (event) => setValue(key)(event.currentTarget.value)
  const valid = form.tank_id !== '' && KG.test(form.kg.trim()) && form.certificate_number.trim() !== '' && form.certificate_date !== ''
    && form.certifying_body.trim() !== '' && form.certified_on !== '' && form.certificate_date <= form.certified_on

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    const body = {
      tank_id: Number(form.tank_id), kg: form.kg.trim().replace(',', '.'), certificate_number: form.certificate_number.trim(),
      certificate_date: form.certificate_date, certifying_body: form.certifying_body.trim(),
      ...(form.certified_on !== millToday() ? { certified_at: form.certified_on } : {}),
    }
    try {
      const item = await sender.send(`certify:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.certifications, {
        method: 'POST', body, idempotencyKey,
      }))
      onDone(item)
    } catch (err) {
      setError(sianErrorText(err, 'sian.certifications.failed'))
    } finally {
      setBusy(false)
    }
  }

  const tankOptions = tanks.map((tank) => ({ value: String(tank.id), label: tankText(tank) }))
  return (
    <FormDrawer
      size="sm"
      title={t('sian.certifications.new_title')}
      onClose={onClose}
      busy={busy}
      data-test-subj="sian-certify-flyout"
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="sian-certify-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button type="submit" form={formId} loading={busy} disabled={!valid} data-test-subj="sian-certify-save">{t('sian.certifications.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
    >
      <Text size="sm" c="dimmed">{t('sian.certifications.flyout_help')}</Text>
      <form id={formId} onSubmit={submit} noValidate>
        <Stack gap="sm">
          <NativeSelect label={t('sian.fields.tank')} value={form.tank_id} disabled={busy} onChange={set('tank_id')}
            data={form.tank_id ? tankOptions : [{ value: '', label: '—', disabled: true }, ...tankOptions]} data-test-subj="sian-certify-tank" />
          <DecimalInput label={t('sian.certifications.kg')} unit="kg" value={form.kg} disabled={busy} onChange={setValue('kg')}
            error={form.kg !== '' && !KG.test(form.kg.trim()) ? true : undefined} data-test-subj="sian-certify-kg" />
          <TextInput label={t('sian.certifications.certificate_number')} maxLength={40} value={form.certificate_number} disabled={busy} onChange={set('certificate_number')}
            data-test-subj="sian-certify-certificate_number" />
          <DateField label={t('sian.certifications.certificate_date')} max={millToday()} value={form.certificate_date} disabled={busy} onChange={setValue('certificate_date')}
            data-test-subj="sian-certify-certificate_date" />
          <TextInput label={t('sian.certifications.certifying_body')} maxLength={120} value={form.certifying_body} disabled={busy} onChange={set('certifying_body')}
            data-test-subj="sian-certify-certifying_body" />
          <DateField label={t('sian.certifications.certified_on')} description={t('sian.certifications.certified_on_help')} max={millToday()} value={form.certified_on}
            disabled={busy} onChange={setValue('certified_on')}
            error={form.certificate_date !== '' && form.certified_on !== '' && form.certificate_date > form.certified_on ? t('sian.certifications.before_certificate') : undefined}
            data-test-subj="sian-certify-certified_on" />
          <ErrorAlert error={error} data-test-subj="sian-certify-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// The tab "Certificazioni DOP/IGP" of the registry (`sian-tab-certifications`): the certifications
// of the mill's DOP/IGP oil by the control body, newest first
// (`sian-certifications`, rows `sian-certification-row-<id>`), each with its C9 line
// (`sian-certification-line-<id>`, opens its flyout) and whether the tank's oil is still the oil
// certified (`sian-certification-in-force-<id>`: a later load makes it "atto a divenire" again).
// "Registra certificazione" (`sian-certify-open`, can(user, 'sian.edit')); "Annulla"
// (`sian-certification-void-<id>`, can(user, 'sian.classify_reverse'), ADMINS) with a reason (409
// certification_in_use when a lot was bottled from it). A failed read is an error.
export default function SianCertificationsTab({ user, onOpenOperation, refreshKey = 0 }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [certifying, setCertifying] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const sender = useIdempotentSend()
  const canRecord = can(user, 'sian.edit')
  const canVoid = can(user, 'sian.classify_reverse')

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      setData(await apiFetch(`${paths.certifications}?page=${page + 1}&page_size=${PAGE_SIZE}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(sianErrorText(err, 'sian.certifications.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [page])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['sian.', 'stock.'], () => load()), [load])
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (refreshKey > 0) loadRef.current()
  }, [refreshKey])
  const items = useMemo(() => data?.results ?? [], [data])

  const voidOne = async ({ reason }) => {
    const item = voiding
    try {
      await sender.send(`void-certification:${item.id}`, (idempotencyKey) => apiFetch(paths.certificationVoid(item.id), {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(sianErrorText(err, 'sian.certifications.void_failed'))
    }
    setVoiding(null)
    notify.success(t('sian.certifications.void_done', { id: item.id }))
    load()
  }

  const columns = [
    { field: 'certified_at', name: t('sian.certifications.columns.date'), width: '120px', render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'tank', name: t('sian.fields.tank'), render: (tank) => tankText(tank) || '—' },
    { field: 'certification', name: t('sian.certifications.columns.denomination'),
      render: (value, item) => <span data-test-subj={`sian-certification-denomination-${item.id}`}>{`${String(value).toUpperCase()} ${item.certification_name}`}</span> },
    { field: 'kg', name: t('sian.fields.oil_kg'), align: 'right', render: (kg, item) => <span data-test-subj={`sian-certification-kg-${item.id}`}>{kgText(kg)}</span> },
    { field: 'certificate_number', name: t('sian.certifications.columns.certificate'),
      render: (number, item) => `${number} · ${formatDateTime(item.certificate_date, { dateStyle: 'short' })} · ${item.certifying_body}` },
    {
      field: 'operation',
      name: t('sian.certifications.columns.line'),
      render: (operation, item) => (operation ? (
        <Button variant="subtle" size="xs" px={4} onClick={() => onOpenOperation?.(operation.id)} data-test-subj={`sian-certification-line-${item.id}`}>
          <Group gap="xs" component="span" wrap="nowrap">
            <strong>{operation.code ?? '?'}</strong>
            <StatusBadge tone={STATUS_TONES[operation.status] ?? 'neutral'}>{t(`sian.statuses.${operation.status}`, { defaultValue: operation.status })}</StatusBadge>
          </Group>
        </Button>
      ) : '—'),
    },
    {
      field: 'in_force',
      name: t('sian.certifications.columns.state'),
      render: (inForce, item) => (
        <StatusBadge tone={item.voided ? 'neutral' : inForce ? 'success' : 'warning'} data-test-subj={`sian-certification-in-force-${item.id}`}>
          {t(`sian.certifications.state_${item.voided ? 'voided' : inForce ? 'in_force' : 'superseded'}`)}
        </StatusBadge>
      ),
    },
    ...(canVoid ? [{
      name: t('sian.certifications.columns.actions'),
      width: '110px',
      render: (item) => (item.voided ? null : (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" color="red" size="xs" leftSection={<IconArrowBackUp size={14} />} onClick={() => setVoiding(item)} data-test-subj={`sian-certification-void-${item.id}`}>
            {t('sian.certifications.void')}
          </Button>
        </OnlineOnly>
      )),
    }] : []),
  ]

  return (
    <Stack gap="sm">
      <Group gap="sm" justify="space-between" wrap="wrap">
        <Text size="sm" c="dimmed" style={{ flex: 1 }}>{t('sian.certifications.description')}</Text>
        {canRecord && (
          <OnlineOnly showReason={false}>
            <Button leftSection={<IconCheck size={16} />} onClick={() => setCertifying(true)} data-test-subj="sian-certify-open">
              {t('sian.certifications.open')}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="sian-certifications-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-certifications-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}
      <ServerTable
        caption={t('sian.certifications.caption')}
        items={items}
        total={data?.count ?? 0}
        columns={columns}
        loading={loading}
        page={page}
        pageSize={PAGE_SIZE}
        onPage={(index) => setPage(index)}
        rowProps={(item) => ({ 'data-test-subj': `sian-certification-row-${item.id}` })}
        noItemsMessage={error ? t('sian.certifications.load_failed') : loading && !data ? t('sian.loading') : (
          <EmptyState compact icon={<IconCheck size={28} stroke={1.5} aria-hidden />} title={t('sian.certifications.empty')} data-test-subj="sian-certifications-empty" />
        )}
        data-test-subj="sian-certifications"
      />
      {certifying && (
        <CertifyFlyout
          onClose={() => setCertifying(false)}
          onDone={(item) => {
            setCertifying(false)
            notify.success(t('sian.certifications.done', { code: item?.operation?.code ?? '—', kg: kgText(item?.kg) }))
            load()
          }}
        />
      )}
      {voiding && (
        <SianReasonModal
          title={t('sian.certifications.void_title', { id: voiding.id })}
          description={t('sian.certifications.void_help')}
          confirmText={t('sian.certifications.void')}
          danger
          testSubj="sian-certification-void"
          onConfirm={voidOne}
          onCancel={() => setVoiding(null)}
        />
      )}
    </Stack>
  )
}
