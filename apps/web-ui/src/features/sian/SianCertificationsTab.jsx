import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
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
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import SianReasonModal from './SianReasonModal'
import { PAGE_SIZE, STATUS_COLORS, kgText, paths, sianErrorText, tankText, useIdempotentSend } from './sianApi'

const KG = /^\d{1,7}([.,]\d{1,2})?$/

// The certification of the mill's DOP/IGP oil (`sian-certify-flyout`, fields `sian-certify-<field>`,
// `sian-certify-save`): the tank, the kg certified, the certificate's number and date, the control body,
// the day of the change (default today). Its line is a C9 (origin 13 → 12, guida SIAN v6 p. 70; domain
// fix of wave H, A-2). 409 certification_not_dop, tank_mixed_origin, certification_exceeds_stock.
// Props: { onClose(), onDone(item) }
function CertifyFlyout({ onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const { tanks } = useStockTanks()
  const sender = useIdempotentSend()
  const [form, setForm] = useState({ tank_id: '', kg: '', certificate_number: '', certificate_date: '', certifying_body: '', certified_on: millToday() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value })
    setError('')
  }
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

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="sian-certify-title" data-test-subj="sian-certify-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="sian-certify-title">{t('sian.certifications.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s" color="subdued"><p>{t('sian.certifications.flyout_help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" id="sian-certify-form" onSubmit={submit} noValidate>
          <EuiFormRow label={t('sian.fields.tank')} fullWidth>
            <EuiSelect fullWidth value={form.tank_id} hasNoInitialSelection disabled={busy} onChange={set('tank_id')}
              options={tanks.map((tank) => ({ value: String(tank.id), text: tankText(tank) }))} data-test-subj="sian-certify-tank" />
          </EuiFormRow>
          <EuiFormRow label={t('sian.certifications.kg')} fullWidth isInvalid={form.kg !== '' && !KG.test(form.kg.trim())}>
            <EuiFieldText fullWidth inputMode="decimal" append="kg" value={form.kg} disabled={busy} onChange={set('kg')} data-test-subj="sian-certify-kg" />
          </EuiFormRow>
          <EuiFormRow label={t('sian.certifications.certificate_number')} fullWidth>
            <EuiFieldText fullWidth maxLength={40} value={form.certificate_number} disabled={busy} onChange={set('certificate_number')}
              data-test-subj="sian-certify-certificate_number" />
          </EuiFormRow>
          <EuiFormRow label={t('sian.certifications.certificate_date')} fullWidth>
            <EuiFieldText fullWidth type="date" max={millToday()} value={form.certificate_date} disabled={busy} onChange={set('certificate_date')}
              data-test-subj="sian-certify-certificate_date" />
          </EuiFormRow>
          <EuiFormRow label={t('sian.certifications.certifying_body')} fullWidth>
            <EuiFieldText fullWidth maxLength={120} value={form.certifying_body} disabled={busy} onChange={set('certifying_body')}
              data-test-subj="sian-certify-certifying_body" />
          </EuiFormRow>
          <EuiFormRow label={t('sian.certifications.certified_on')} fullWidth helpText={t('sian.certifications.certified_on_help')}
            isInvalid={form.certificate_date !== '' && form.certified_on !== '' && form.certificate_date > form.certified_on}
            error={t('sian.certifications.before_certificate')}>
            <EuiFieldText fullWidth type="date" max={millToday()} value={form.certified_on} disabled={busy} onChange={set('certified_on')}
              data-test-subj="sian-certify-certified_on" />
          </EuiFormRow>
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-certify-error" />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="sian-certify-cancel">{t('sian.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="sian-certify-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="sian-certify-save">
                {t('sian.certifications.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The tab "Certificazioni DOP/IGP" of the registry (`sian-tab-certifications`; domain fix of wave H, A-2):
// the certifications of the mill's DOP/IGP oil by the control body, newest first
// (`sian-certifications`, rows `sian-certification-row-<id>`), each with its C9 line
// (`sian-certification-line-<id>`, opens its flyout) and whether the tank's oil is still the oil
// certified (`sian-certification-in-force-<id>`: a later load makes it "atto a divenire" again).
// "Registra certificazione" (`sian-certify-open`, can(user, 'sian.edit')); "Annulla"
// (`sian-certification-void-<id>`, can(user, 'sian.classify_reverse'), ADMINS) with a reason (409
// certification_in_use when a lot was bottled from it). A failed read is an error.
// Props: { user, onOpenOperation(id), refreshKey }
export default function SianCertificationsTab({ user, onOpenOperation, refreshKey = 0 }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    addToast({ title: t('sian.certifications.void_done', { id: item.id }), color: 'success' })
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
        <EuiButtonEmpty size="xs" flush="left" css={target} onClick={() => onOpenOperation?.(operation.id)} data-test-subj={`sian-certification-line-${item.id}`}>
          <strong>{operation.code ?? '?'}</strong>{' '}
          <EuiBadge color={STATUS_COLORS[operation.status] ?? 'default'}>{t(`sian.statuses.${operation.status}`, { defaultValue: operation.status })}</EuiBadge>
        </EuiButtonEmpty>
      ) : '—'),
    },
    {
      field: 'in_force',
      name: t('sian.certifications.columns.state'),
      render: (inForce, item) => (
        <EuiBadge color={item.voided ? 'default' : inForce ? 'success' : 'warning'} data-test-subj={`sian-certification-in-force-${item.id}`}>
          {t(`sian.certifications.state_${item.voided ? 'voided' : inForce ? 'in_force' : 'superseded'}`)}
        </EuiBadge>
      ),
    },
    ...(canVoid ? [{
      name: t('sian.certifications.columns.actions'),
      width: '110px',
      render: (item) => (item.voided ? null : (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" color="danger" iconType="editorUndo" css={target} onClick={() => setVoiding(item)} data-test-subj={`sian-certification-void-${item.id}`}>
            {t('sian.certifications.void')}
          </EuiButtonEmpty>
        </OnlineOnly>
      )),
    }] : []),
  ]

  return (
    <>
      <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('sian.certifications.description')}</p></EuiText></EuiFlexItem>
        {canRecord && (
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButton size="s" fill iconType="check" css={target} onClick={() => setCertifying(true)} data-test-subj="sian-certify-open">
                {t('sian.certifications.open')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-certifications-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-certifications-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <EuiBasicTable
        tableCaption={t('sian.certifications.caption')}
        items={items}
        itemId="id"
        columns={columns}
        loading={loading}
        rowProps={(item) => ({ 'data-test-subj': `sian-certification-row-${item.id}` })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
        onChange={({ page: next }) => { if (next) setPage(next.index) }}
        noItemsMessage={error ? t('sian.certifications.load_failed') : loading && !data ? t('sian.loading') : (
          <EuiEmptyPrompt iconType="check" titleSize="xs" title={<h3>{t('sian.certifications.empty')}</h3>} data-test-subj="sian-certifications-empty" />
        )}
        data-test-subj="sian-certifications"
      />
      {certifying && (
        <CertifyFlyout
          onClose={() => setCertifying(false)}
          onDone={(item) => {
            setCertifying(false)
            addToast({ title: t('sian.certifications.done', { code: item?.operation?.code ?? '—', kg: kgText(item?.kg) }), color: 'success' })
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
    </>
  )
}
