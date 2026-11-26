import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiTab,
  EuiTabs,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, apiFetchBlob, onDataChanged } from '../../lib/api'
import { openPdf } from '../../lib/print'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ReasonModal from '../credits/ReasonModal'
import { downloadCsv, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_MIN, SPREADING, cadastre, errorText, haText, m3Text } from './pomaceApi'
import { EventModal, NoticeFlyout, OrdinanceModal, ParcelFlyout, ReportModal, SendModal } from './SpreadingForms'

const SUBTABS = Object.freeze(['parcels', 'notices', 'events', 'ordinances'])

// The "Spandimento" tab of the by-products page (docs/specs/parere-ondata-g.md §2.3 points 4-7,
// §2.6 S-08...S-13; on /byproducts?tab=spreading): the spreading plan of L. 574/1996.
// - without a region in the administrative rules the spreading is off: `spreading-off` says so;
// - the rules in force (`spreading-status`): the region's rule set (not verified: a question for
//   the environmental consultant), the plant cycle, the limits in m³/ha/year per material, the days
//   of notice and of storage;
// - three parts (`spreading-subtab-<id>`):
//   - the plots (`spreading-parcels`, rows `spreading-parcel-<id>`): the cadastre, the hectares,
//     the holder (personal data: the STAFF only), the art. 5 exclusions and their check;
//   - the notices to the mayor (`spreading-notices`): draft, sent (`spreading-notice-send-<id>`),
//     withdrawn (`spreading-notice-withdraw-<id>`); the spreading year each covers; the technical
//     report every notice needs (art. 3: `spreading-notice-report-<id>`, its absence a warning
//     confirmed at the sending) and the PDF to sign (`spreading-notice-pdf-<id>`);
//   - the register (`spreading-events`): a spreading (`spreading-event-new`, with the declaration
//     of the conditions of the day of art. 5 c and e) refused by code (`notice_missing`, also
//     outside the notice's year, `notice_too_recent`, `spreading_limit_exceeded`, `limit_missing`,
//     `parcel_excluded`, `spreading_suspended`, `region_not_configured`, `stock_negative`,
//     `declaration_required`) or recorded with its warnings; the void (`spreading-event-void-<id>`,
//     stock.adjust); the CSV (`spreading-export`);
//   - the mayors' ordinances of art. 2 c. 2 (`spreading-ordinances`, rows
//     `spreading-ordinance-<id>`): a new one (`spreading-ordinance-new`) suspends the spreading in a
//     comune or reduces a limit; the revocation (`spreading-ordinance-revoke-<id>`, stock.adjust).
//     The ordinances in force are named in the head (`spreading-ordinances-in-force`).
// Contract: { user }; its own data through lib/api.js, writes with can(user, 'spreading.write')
// (the revocation of an ordinance also 'stock.adjust'), reloads on onDataChanged(['spreading.']).
export default function SpreadingTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const submissions = useSubmissionKeys()
  const [status, setStatus] = useState(null)
  const [parcels, setParcels] = useState([])
  const [notices, setNotices] = useState([])
  const [events, setEvents] = useState([])
  const [containers, setContainers] = useState([])
  const [ordinances, setOrdinances] = useState([])
  const [subtab, setSubtab] = useState('parcels')
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null)
  const canWrite = can(user, 'spreading.write')
  const canAdjust = can(user, 'stock.adjust')

  const load = useCallback(async () => {
    setError('')
    try {
      const head = await apiFetch(SPREADING.status)
      setStatus(head)
      if (!head.enabled) return
      const [plots, sent, register, tanks, acts] = await Promise.all([
        apiFetch(`${SPREADING.parcels}?include_inactive=true`), apiFetch(`${SPREADING.notices}?page_size=100`),
        apiFetch(`${SPREADING.events}?page_size=${PAGE_SIZE}`), apiFetch('/vegetation-water/containers/?include_inactive=false'),
        apiFetch(SPREADING.ordinances),
      ])
      setParcels(plots)
      setNotices(sent.results)
      setEvents(register.results)
      setContainers(tanks)
      setOrdinances(Array.isArray(acts) ? acts : [])
    } catch (err) {
      setError(errorText(err, 'pomace.spreading.load_failed'))
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['spreading.'], load), [load])

  const done = (message, warnings = []) => {
    setDialog(null)
    addToast({ title: message, color: warnings.length ? 'warning' : 'success',
      text: warnings.map((warning) => t(`pomace.warnings.${warning.code}`, { ...warning, defaultValue: warning.code })).join(' ') })
    load()
  }

  const post = async (name, path, body, fallbackKey) => {
    try {
      return await submissions.send(name, (idempotencyKey) => apiFetch(path, { method: 'POST', body, idempotencyKey }))
    } catch (err) {
      throw new Error(errorText(err, fallbackKey))
    }
  }

  const printNotice = async (notice) => {
    try {
      const { blob } = await apiFetchBlob(`${SPREADING.notices}${notice.id}/pdf/`, { method: 'POST' })
      openPdf(blob, { filename: `comunicazione-spandimento-${notice.id}.pdf` })
    } catch (err) {
      addToast({ title: errorText(err, 'pomace.spreading.pdf_failed'), color: 'danger' })
    }
  }

  const exportCsv = async () => {
    try {
      await downloadCsv(SPREADING.export, 'registro-spandimenti.csv')
    } catch (err) {
      addToast({ title: errorText(err, 'pomace.spreading.export_failed'), color: 'danger' })
    }
  }

  if (error && !status) {
    return (
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="spreading-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="spreading-retry">{t('pomace.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!status) return <EuiSkeletonText lines={6} data-test-subj="spreading-loading" />
  if (!status.enabled) {
    return (
      <EuiEmptyPrompt iconType="minusInCircle" title={<h2>{t('pomace.spreading.off_title')}</h2>}
        body={<p>{t('pomace.spreading.off_body')}</p>} data-test-subj="spreading-off" />
    )
  }

  const rules = status.rule_set
  const parcelColumns = [
    { name: t('pomace.spreading.cadastre'), render: (row) => <span data-test-subj={`spreading-parcel-cadastre-${row.id}`}>{row.comune_code} · {cadastre(row)}</span> },
    { field: 'area_ha', name: t('pomace.spreading.area'), align: 'right', render: (value, row) => `${haText(value)}${row.utilized_area_ha ? ` (${t('pomace.spreading.sau')} ${haText(row.utilized_area_ha)})` : ''}` },
    { name: t('pomace.spreading.holder'), render: (row) => row.holder?.full_name || row.holder_text || '—' },
    {
      name: t('pomace.spreading.exclusions'),
      render: (row) => (row.is_excluded ? (
        <EuiBadge color="danger" data-test-subj={`spreading-parcel-excluded-${row.id}`}>{t('pomace.spreading.excluded', { letters: row.exclusions.join(', ') })}</EuiBadge>
      ) : (row.check_stale ? <EuiBadge color="warning">{t('pomace.spreading.check_stale')}</EuiBadge> : <EuiBadge color="success">{t('pomace.spreading.not_excluded')}</EuiBadge>)),
    },
    { field: 'is_active', name: t('pomace.water.active'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
    { name: t('pomace.columns.actions'), render: (row) => (canWrite ? (
      <OnlineOnly showReason={false}>
        <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'parcel', parcel: row })} data-test-subj={`spreading-parcel-edit-${row.id}`}>{t('pomace.water.edit')}</EuiButtonEmpty>
      </OnlineOnly>
    ) : null) },
  ]
  const noticeColumns = [
    { field: 'comune_code', name: t('pomace.spreading.comune') },
    {
      name: t('pomace.spreading.period'),
      render: (row) => (
        <span data-test-subj={`spreading-notice-period-${row.id}`}>
          {`${row.period_from} → ${row.period_to}`}
          {row.year_from && <EuiText size="xs" color="subdued" component="span"><br />{t('pomace.spreading.notice_year', { from: row.year_from, to: row.year_to })}</EuiText>}
        </span>
      ),
    },
    { field: 'form', name: t('pomace.spreading.form') },
    { field: 'status', name: t('pomace.spreading.status'), render: (value, row) => (
      <EuiBadge color={value === 'sent' ? 'success' : value === 'draft' ? 'hollow' : 'default'} data-test-subj={`spreading-notice-status-${row.id}`}>
        {t(`pomace.spreading.statuses.${value}`)}{row.sent_on ? ` ${row.sent_on}` : ''}
      </EuiBadge>
    ) },
    { name: t('pomace.spreading.planned'), render: (row) => `${m3Text(row.planned_m3.vegetation_water)} · ${m3Text(row.planned_m3.wet_pomace)}` },
    // art. 3: the technical report goes with every notice, AV1 or AVS
    { name: t('pomace.spreading.report'), render: (row) => (row.has_report ? t('pomace.yes') : (
      <EuiText size="xs" color="warning" data-test-subj={`spreading-notice-report-missing-${row.id}`}>{t('pomace.spreading.report_missing_short')}</EuiText>
    )) },
    {
      name: t('pomace.columns.actions'),
      render: (row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="xs" iconType="document" onClick={() => printNotice(row)} data-test-subj={`spreading-notice-pdf-${row.id}`}>{t('pomace.spreading.pdf')}</EuiButtonEmpty>
          </EuiFlexItem>
          {canWrite && row.status === 'draft' && (
            <>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'notice', notice: row })} data-test-subj={`spreading-notice-edit-${row.id}`}>{t('pomace.water.edit')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'send', notice: row })} data-test-subj={`spreading-notice-send-${row.id}`}>{t('pomace.spreading.send')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            </>
          )}
          {canWrite && row.status !== 'withdrawn' && (
            <>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'report', notice: row })} data-test-subj={`spreading-notice-report-${row.id}`}>{t('pomace.spreading.attach_report')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'withdraw', notice: row })} data-test-subj={`spreading-notice-withdraw-${row.id}`}>{t('pomace.spreading.withdraw')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            </>
          )}
        </EuiFlexGroup>
      ),
    },
  ]
  const eventColumns = [
    { field: 'spread_on', name: t('pomace.columns.date') },
    { name: t('pomace.spreading.cadastre'), render: (row) => `${row.parcel.comune_code} · ${cadastre(row.parcel)}` },
    { field: 'material', name: t('pomace.spreading.material'), render: (value) => t(`pomace.spreading.materials.${value}`) },
    { field: 'm3', name: t('pomace.water.m3'), align: 'right', render: (value, row) => <span data-test-subj={`spreading-event-m3-${row.id}`}>{m3Text(value)}</span> },
    { name: t('pomace.water.container'), render: (row) => row.container?.code || '—' },
    { name: t('pomace.spreading.notice'), render: (row) => row.notice.protocol_number || `#${row.notice.id}` },
    { name: t('pomace.columns.actions'), render: (row) => (row.voided_at ? <EuiText size="xs" color="subdued">{t('pomace.spreading.voided')}</EuiText> : (canAdjust ? (
      <OnlineOnly showReason={false}>
        <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'void', event: row })} data-test-subj={`spreading-event-void-${row.id}`}>{t('pomace.spreading.void')}</EuiButtonEmpty>
      </OnlineOnly>
    ) : null)) },
  ]

  const effectOf = (row) => [
    row.suspended ? t('pomace.spreading.ordinance_suspends') : null,
    ...Object.entries(row.limits || {}).filter(([, value]) => value)
      .map(([material, value]) => t('pomace.spreading.ordinance_reduces', { material: t(`pomace.spreading.materials.${material}`), limit: m3Text(value) })),
  ].filter(Boolean).join(' · ')
  const ordinanceColumns = [
    { field: 'comune_code', name: t('pomace.spreading.comune') },
    { field: 'reference', name: t('pomace.spreading.ordinance_reference'), render: (value, row) => `${value} (${row.issued_on})` },
    { name: t('pomace.spreading.period'), render: (row) => `${row.valid_from} → ${row.valid_to || t('pomace.spreading.until_revoked')}` },
    { name: t('pomace.spreading.ordinance_effect'), render: (row) => <span data-test-subj={`spreading-ordinance-effect-${row.id}`}>{effectOf(row)}</span> },
    { name: t('pomace.spreading.status'), render: (row) => (row.revoked_at
      ? <EuiBadge color="default">{t('pomace.spreading.ordinance_revoked')}</EuiBadge>
      : <EuiBadge color="warning">{t('pomace.spreading.ordinance_active')}</EuiBadge>) },
    { name: t('pomace.columns.actions'), render: (row) => (!row.revoked_at && canAdjust ? (
      <OnlineOnly showReason={false}>
        <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'revoke', ordinance: row })} data-test-subj={`spreading-ordinance-revoke-${row.id}`}>
          {t('pomace.spreading.revoke')}
        </EuiButtonEmpty>
      </OnlineOnly>
    ) : null) },
  ]
  const inForce = status.ordinances || []
  const comuni = [...new Set(parcels.map((row) => row.comune_code))].sort()

  return (
    <div data-test-subj="spreading-tab">
      {inForce.length > 0 && (
        <>
          <EuiCallOut color="warning" iconType="warning" size="s" title={t('pomace.spreading.ordinances_in_force')} data-test-subj="spreading-ordinances-in-force">
            <p>{inForce.map((row) => `${row.comune_code}: ${row.reference} (${effectOf(row)})`).join('; ')}</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiPanel hasBorder paddingSize="m" data-test-subj="spreading-status">
        <EuiDescriptionList type="column" compressed listItems={[
          { title: t('pomace.spreading.rule_set'), description: <span data-test-subj="spreading-rule-set">{rules.name}</span> },
          { title: t('pomace.spreading.cycle'), description: status.plant_cycle ? t(`pomace.spreading.cycles.${status.plant_cycle}`) : t('pomace.spreading.cycle_unknown') },
          { title: t('pomace.spreading.limit_water'), description: <span data-test-subj="spreading-limit-vegetation_water">{status.limits.vegetation_water ? `${m3Text(status.limits.vegetation_water)}/ha` : t('pomace.spreading.limit_missing')}</span> },
          { title: t('pomace.spreading.limit_pomace'), description: <span data-test-subj="spreading-limit-wet_pomace">{status.limits.wet_pomace ? `${m3Text(status.limits.wet_pomace)}/ha` : t('pomace.spreading.limit_missing')}</span> },
          { title: t('pomace.spreading.lead'), description: t('pomace.spreading.days', { count: status.notice_lead_days }) },
          { title: t('pomace.spreading.year'), description: rules.year_mode === 'fixed' ? t('pomace.spreading.year_fixed', { day: rules.year_start_day, month: rules.year_start_month }) : t('pomace.spreading.year_rolling') },
        ]} />
        {!rules.verified && <EuiText size="xs" color="subdued"><p data-test-subj="spreading-unverified">{t('pomace.spreading.unverified')}</p></EuiText>}
        {!status.limits.wet_pomace && (
          <EuiText size="xs" color="subdued"><p data-test-subj="spreading-wet-pomace-note">{t('pomace.spreading.wet_pomace_note')}</p></EuiText>
        )}
      </EuiPanel>
      <EuiSpacer size="m" />
      <EuiTabs size="s">
        {SUBTABS.map((id) => (
          <EuiTab key={id} isSelected={subtab === id} onClick={() => setSubtab(id)} data-test-subj={`spreading-subtab-${id}`}>{t(`pomace.spreading.subtabs.${id}`)}</EuiTab>
        ))}
      </EuiTabs>
      <EuiSpacer size="m" />
      {canWrite && (
        <>
          <EuiFlexGroup gutterSize="s" responsive={false} wrap>
            {subtab === 'parcels' && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}>
                <EuiButton size="s" onClick={() => setDialog({ name: 'parcel' })} data-test-subj="spreading-parcel-new">{t('pomace.spreading.new_parcel')}</EuiButton>
              </OnlineOnly></EuiFlexItem>
            )}
            {subtab === 'notices' && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}>
                <EuiButton size="s" onClick={() => setDialog({ name: 'notice' })} isDisabled={!parcels.length} data-test-subj="spreading-notice-new">{t('pomace.spreading.new_notice')}</EuiButton>
              </OnlineOnly></EuiFlexItem>
            )}
            {subtab === 'events' && (
              <>
                <EuiFlexItem grow={false}><OnlineOnly showReason={false}>
                  <EuiButton size="s" fill onClick={() => setDialog({ name: 'event' })} isDisabled={!parcels.length} data-test-subj="spreading-event-new">{t('pomace.spreading.new_event')}</EuiButton>
                </OnlineOnly></EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiButtonEmpty size="s" iconType="download" onClick={exportCsv} data-test-subj="spreading-export">{t('pomace.spreading.export')}</EuiButtonEmpty>
                </EuiFlexItem>
              </>
            )}
            {subtab === 'ordinances' && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}>
                <EuiButton size="s" onClick={() => setDialog({ name: 'ordinance' })} isDisabled={!comuni.length} data-test-subj="spreading-ordinance-new">{t('pomace.spreading.new_ordinance')}</EuiButton>
              </OnlineOnly></EuiFlexItem>
            )}
          </EuiFlexGroup>
          <EuiSpacer size="s" />
        </>
      )}
      {subtab === 'parcels' && (
        <EuiBasicTable items={parcels} columns={parcelColumns} noItemsMessage={t('pomace.spreading.no_parcels')}
          rowProps={(row) => ({ 'data-test-subj': `spreading-parcel-${row.id}` })} data-test-subj="spreading-parcels" />
      )}
      {subtab === 'notices' && (
        <EuiBasicTable items={notices} columns={noticeColumns} noItemsMessage={t('pomace.spreading.no_notices')}
          rowProps={(row) => ({ 'data-test-subj': `spreading-notice-${row.id}` })} data-test-subj="spreading-notices" />
      )}
      {subtab === 'events' && (
        <EuiBasicTable items={events} columns={eventColumns} noItemsMessage={t('pomace.spreading.no_events')}
          rowProps={(row) => ({ 'data-test-subj': `spreading-event-${row.id}` })} data-test-subj="spreading-events" />
      )}
      {subtab === 'ordinances' && (
        <>
          <EuiText size="xs" color="subdued"><p>{t('pomace.spreading.ordinances_help')}</p></EuiText>
          <EuiSpacer size="s" />
          <EuiBasicTable items={ordinances} columns={ordinanceColumns} noItemsMessage={t('pomace.spreading.no_ordinances')}
            rowProps={(row) => ({ 'data-test-subj': `spreading-ordinance-${row.id}` })} data-test-subj="spreading-ordinances" />
        </>
      )}
      {dialog?.name === 'parcel' && <ParcelFlyout parcel={dialog.parcel} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.parcel_saved'))} />}
      {dialog?.name === 'notice' && (
        <NoticeFlyout notice={dialog.notice} parcels={parcels.filter((row) => row.is_active && !row.is_excluded)} onClose={() => setDialog(null)}
          onSaved={(notice) => done(t('pomace.spreading.notice_saved'), notice.warnings)} />
      )}
      {dialog?.name === 'send' && <SendModal notice={dialog.notice} onClose={() => setDialog(null)} onSaved={(notice) => done(t('pomace.spreading.notice_sent'), notice.warnings)} />}
      {dialog?.name === 'report' && <ReportModal notice={dialog.notice} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.report_saved'))} />}
      {dialog?.name === 'event' && (
        <EventModal parcels={parcels.filter((row) => row.is_active)} notices={notices.filter((row) => row.status === 'sent')} containers={containers}
          onClose={() => setDialog(null)} onSaved={(event) => done(t('pomace.spreading.event_saved'), event.warnings)} />
      )}
      {dialog?.name === 'withdraw' && (
        <ReasonModal title={t('pomace.spreading.withdraw_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmText={t('pomace.spreading.withdraw')} danger
          testSubj="spreading-withdraw" onCancel={() => setDialog(null)}
          onConfirm={async ({ reason }) => { await post(`withdraw:${dialog.notice.id}`, `${SPREADING.notices}${dialog.notice.id}/withdraw/`, { reason }, 'pomace.spreading.withdraw_failed'); done(t('pomace.spreading.withdrawn')) }} />
      )}
      {dialog?.name === 'ordinance' && (
        <OrdinanceModal comuni={comuni} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.ordinance_saved'))} />
      )}
      {dialog?.name === 'revoke' && (
        <ReasonModal title={t('pomace.spreading.revoke_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmText={t('pomace.spreading.revoke')} danger
          testSubj="spreading-revoke" onCancel={() => setDialog(null)}
          onConfirm={async ({ reason }) => { await post(`revoke:${dialog.ordinance.id}`, `${SPREADING.ordinances}${dialog.ordinance.id}/revoke/`, { reason }, 'pomace.spreading.revoke_failed'); done(t('pomace.spreading.revoked_toast')) }} />
      )}
      {dialog?.name === 'void' && (
        <ReasonModal title={t('pomace.spreading.void_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmText={t('pomace.spreading.void')} danger
          testSubj="spreading-void" onCancel={() => setDialog(null)}
          onConfirm={async ({ reason }) => { await post(`void:${dialog.event.id}`, `${SPREADING.events}${dialog.event.id}/void/`, { reason }, 'pomace.spreading.void_failed'); done(t('pomace.spreading.voided_toast')) }} />
      )}
    </div>
  )
}
