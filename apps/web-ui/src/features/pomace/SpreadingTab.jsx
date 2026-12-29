import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Group, Paper, SimpleGrid, Skeleton, Stack, Tabs, Text, Tooltip } from '@mantine/core'
import { IconDownload, IconFileTypePdf, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, apiFetchBlob, onDataChanged } from '../../lib/api'
import { openPdf } from '../../lib/print'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, EmptyState, ErrorAlert, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import { downloadCsv, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_MIN, SPREADING, cadastre, downloadFile, errorText, haText, m3Text, warningsText } from './pomaceApi'
import { EventModal, NoticeFlyout, OrdinanceModal, ParcelFlyout, ReportModal, SendModal } from './SpreadingForms'
import { formatDate } from '../../lib/format'

const SUBTABS = Object.freeze(['parcels', 'notices', 'events', 'ordinances'])
const NOTICE_TONES = { sent: 'success', draft: 'neutral', withdrawn: 'neutral' }
const LIST = Object.freeze({ searchable: false, stickyHeader: false })

// An action in a row of these lists: a write, online only
function RowButton({ children, ...props }) {
  return (
    <OnlineOnly showReason={false}>
      <Button size="xs" variant="subtle" {...props}>{children}</Button>
    </OnlineOnly>
  )
}

// The spreading plan of L. 574/1996: off without a region in the administrative rules; else the
// rules in force (the region's rule set, the plant cycle, the limits per material, the days of
// notice), the plots with their exclusions, the notices to the mayor with their technical report,
// the register of the spreadings (refused or warned by code on the server) and the mayors'
// ordinances. Writes with spreading.write (voids and revocations also stock.adjust); the
// `spreading.` events reload.
export default function SpreadingTab({ user }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const offline = useOnlineOnly()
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
    if (warnings.length) notify.warning(message, warningsText(warnings))
    else notify.success(message)
    load()
  }

  const post = async (name, path, body, fallbackKey) => {
    try {
      return await submissions.send(name, (idempotencyKey) => apiFetch(path, { method: 'POST', body, idempotencyKey }))
    } catch (err) {
      throw errorText(err, fallbackKey)
    }
  }

  const printNotice = async (notice) => {
    try {
      const { blob } = await apiFetchBlob(`${SPREADING.notices}${notice.id}/pdf/`, { method: 'POST' })
      openPdf(blob, { filename: `comunicazione-spandimento-${notice.id}.pdf` })
    } catch (err) {
      notify.error(errorText(err, 'pomace.spreading.pdf_failed'))
    }
  }

  const downloadReport = async (notice) => {
    try {
      await downloadFile(`${SPREADING.notices}${notice.id}/report/`, `relazione-tecnica-${notice.id}`)
    } catch (err) {
      notify.error(errorText(err, 'pomace.download_failed'))
    }
  }

  const exportCsv = async () => {
    try {
      await downloadCsv(SPREADING.export, 'registro-spandimenti.csv')
    } catch (err) {
      notify.error(errorText(err, 'pomace.spreading.export_failed'))
    }
  }

  if (error && !status) {
    return (
      <ErrorAlert error={error} data-test-subj="spreading-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="spreading-retry">
          {t('pomace.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!status) {
    return <Stack gap="xs" data-test-subj="spreading-loading">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>
  }
  if (!status.enabled) {
    return <EmptyState title={t('pomace.spreading.off_title')} description={t('pomace.spreading.off_body')} data-test-subj="spreading-off" />
  }

  const rules = status.rule_set
  const parcelColumns = [
    { name: t('pomace.spreading.cadastre'), render: (row) => <span data-test-subj={`spreading-parcel-cadastre-${row.id}`}>{row.comune_code} · {cadastre(row)}</span> },
    { field: 'area_ha', name: t('pomace.spreading.area'), align: 'right', render: (value, row) => `${haText(value)}${row.utilized_area_ha ? ` (${t('pomace.spreading.sau')} ${haText(row.utilized_area_ha)})` : ''}` },
    { name: t('pomace.spreading.holder'), render: (row) => row.holder?.full_name || row.holder_text || '—' },
    {
      name: t('pomace.spreading.exclusions'),
      render: (row) => {
        if (row.is_excluded) {
          return <StatusBadge tone="danger" data-test-subj={`spreading-parcel-excluded-${row.id}`}>{t('pomace.spreading.excluded', { letters: row.exclusions.join(', ') })}</StatusBadge>
        }
        return row.check_stale
          ? <StatusBadge tone="warning">{t('pomace.spreading.check_stale')}</StatusBadge>
          : <StatusBadge tone="success">{t('pomace.spreading.not_excluded')}</StatusBadge>
      },
    },
    { field: 'is_active', name: t('pomace.water.active'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
  ]
  const parcelActions = canWrite ? [{
    name: t('pomace.water.edit'),
    render: (row) => <RowButton onClick={() => setDialog({ name: 'parcel', parcel: row })} data-test-subj={`spreading-parcel-edit-${row.id}`}>{t('pomace.water.edit')}</RowButton>,
  }] : undefined
  const noticeColumns = [
    { field: 'comune_code', name: t('pomace.spreading.comune') },
    {
      name: t('pomace.spreading.period'),
      render: (row) => (
        <Box data-test-subj={`spreading-notice-period-${row.id}`}>
          <span>{`${formatDate(row.period_from)} → ${formatDate(row.period_to)}`}</span>
          {row.year_from && <Text size="xs" c="dimmed">{t('pomace.spreading.notice_year', { from: formatDate(row.year_from), to: formatDate(row.year_to) })}</Text>}
        </Box>
      ),
    },
    { field: 'form', name: t('pomace.spreading.form') },
    { field: 'status', name: t('pomace.spreading.status'), render: (value, row) => (
      <StatusBadge tone={NOTICE_TONES[value] ?? 'neutral'} data-test-subj={`spreading-notice-status-${row.id}`}>
        {t(`pomace.spreading.statuses.${value}`)}{row.sent_on ? ` ${formatDate(row.sent_on)}` : ''}
      </StatusBadge>
    ) },
    { name: t('pomace.spreading.planned'), render: (row) => `${m3Text(row.planned_m3.vegetation_water)} · ${m3Text(row.planned_m3.wet_pomace)}` },
    // art. 3: the technical report goes with every notice, AV1 or AVS
    { name: t('pomace.spreading.report'), render: (row) => (row.has_report ? (
      <Group gap={4} wrap="nowrap">
        <span>{t('pomace.yes')}</span>
        <Tooltip label={t('pomace.spreading.download_report')}>
          <ActionIcon size="sm" variant="subtle" aria-label={t('pomace.spreading.download_report')} onClick={() => downloadReport(row)}
            data-test-subj={`spreading-notice-report-download-${row.id}`}>
            <IconDownload size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
    ) : (
      <StatusBadge tone="warning" data-test-subj={`spreading-notice-report-missing-${row.id}`}>{t('pomace.spreading.report_missing_short')}</StatusBadge>
    )) },
  ]
  // the PDF and the sending in the row, the rest in its menu
  const noticeActions = [
    {
      name: t('pomace.spreading.pdf'),
      render: (row) => (
        <Tooltip label={t('pomace.spreading.pdf')}>
          <ActionIcon variant="subtle" aria-label={t('pomace.spreading.pdf')} onClick={() => printNotice(row)} data-test-subj={`spreading-notice-pdf-${row.id}`}>
            <IconFileTypePdf size={18} />
          </ActionIcon>
        </Tooltip>
      ),
    },
    {
      name: t('pomace.spreading.send'),
      available: (row) => canWrite && row.status === 'draft',
      render: (row) => <RowButton onClick={() => setDialog({ name: 'send', notice: row })} data-test-subj={`spreading-notice-send-${row.id}`}>{t('pomace.spreading.send')}</RowButton>,
    },
    {
      name: t('pomace.water.edit'),
      available: (row) => canWrite && row.status === 'draft',
      enabled: () => !offline.disabled,
      onClick: (row) => setDialog({ name: 'notice', notice: row }),
      'data-test-subj': (row) => `spreading-notice-edit-${row.id}`,
    },
    {
      name: t('pomace.spreading.attach_report'),
      available: (row) => canWrite && row.status !== 'withdrawn',
      enabled: () => !offline.disabled,
      onClick: (row) => setDialog({ name: 'report', notice: row }),
      'data-test-subj': (row) => `spreading-notice-report-${row.id}`,
    },
    {
      name: t('pomace.spreading.withdraw'),
      color: 'danger',
      available: (row) => canWrite && row.status !== 'withdrawn',
      enabled: () => !offline.disabled,
      onClick: (row) => setDialog({ name: 'withdraw', notice: row }),
      'data-test-subj': (row) => `spreading-notice-withdraw-${row.id}`,
    },
  ]
  const eventColumns = [
    { field: 'spread_on', name: t('pomace.columns.date'), render: (day) => formatDate(day) },
    { name: t('pomace.spreading.cadastre'), render: (row) => `${row.parcel.comune_code} · ${cadastre(row.parcel)}` },
    { field: 'material', name: t('pomace.spreading.material'), render: (value) => t(`pomace.spreading.materials.${value}`) },
    { field: 'm3', name: t('pomace.water.m3'), align: 'right', render: (value, row) => <span data-test-subj={`spreading-event-m3-${row.id}`}>{m3Text(value)}</span> },
    { name: t('pomace.water.container'), render: (row) => row.container?.code || '—' },
    { name: t('pomace.spreading.notice'), render: (row) => row.notice.protocol_number || `#${row.notice.id}` },
  ]
  const eventActions = [
    {
      name: t('pomace.spreading.void'),
      available: (row) => !row.voided_at && canAdjust,
      render: (row) => <RowButton color="red" onClick={() => setDialog({ name: 'void', event: row })} data-test-subj={`spreading-event-void-${row.id}`}>{t('pomace.spreading.void')}</RowButton>,
    },
    {
      name: t('pomace.spreading.voided'),
      available: (row) => Boolean(row.voided_at),
      render: () => <Text size="xs" c="dimmed">{t('pomace.spreading.voided')}</Text>,
    },
  ]

  const effectOf = (row) => [
    row.suspended ? t('pomace.spreading.ordinance_suspends') : null,
    ...Object.entries(row.limits || {}).filter(([, value]) => value)
      .map(([material, value]) => t('pomace.spreading.ordinance_reduces', { material: t(`pomace.spreading.materials.${material}`), limit: m3Text(value) })),
  ].filter(Boolean).join(' · ')
  const ordinanceColumns = [
    { field: 'comune_code', name: t('pomace.spreading.comune') },
    { field: 'reference', name: t('pomace.spreading.ordinance_reference'), render: (value, row) => `${value} (${formatDate(row.issued_on)})` },
    { name: t('pomace.spreading.period'), render: (row) => `${formatDate(row.valid_from)} → ${row.valid_to ? formatDate(row.valid_to) : t('pomace.spreading.until_revoked')}` },
    { name: t('pomace.spreading.ordinance_effect'), render: (row) => <span data-test-subj={`spreading-ordinance-effect-${row.id}`}>{effectOf(row)}</span> },
    { name: t('pomace.spreading.status'), render: (row) => (row.revoked_at
      ? <StatusBadge>{t('pomace.spreading.ordinance_revoked')}</StatusBadge>
      : <StatusBadge tone="warning">{t('pomace.spreading.ordinance_active')}</StatusBadge>) },
  ]
  const ordinanceActions = [{
    name: t('pomace.spreading.revoke'),
    available: (row) => !row.revoked_at && canAdjust,
    render: (row) => <RowButton color="red" onClick={() => setDialog({ name: 'revoke', ordinance: row })} data-test-subj={`spreading-ordinance-revoke-${row.id}`}>{t('pomace.spreading.revoke')}</RowButton>,
  }]
  const inForce = status.ordinances || []
  const comuni = [...new Set(parcels.map((row) => row.comune_code))].sort()
  const facts = [
    [t('pomace.spreading.rule_set'), <span key="set" data-test-subj="spreading-rule-set">{rules.name}</span>],
    [t('pomace.spreading.cycle'), status.plant_cycle ? t(`pomace.spreading.cycles.${status.plant_cycle}`) : t('pomace.spreading.cycle_unknown')],
    [t('pomace.spreading.limit_water'), (
      <span key="water" data-test-subj="spreading-limit-vegetation_water">
        {status.limits.vegetation_water ? `${m3Text(status.limits.vegetation_water)}/ha` : t('pomace.spreading.limit_missing')}
      </span>
    )],
    [t('pomace.spreading.limit_pomace'), (
      <span key="pomace" data-test-subj="spreading-limit-wet_pomace">
        {status.limits.wet_pomace ? `${m3Text(status.limits.wet_pomace)}/ha` : t('pomace.spreading.limit_missing')}
      </span>
    )],
    [t('pomace.spreading.lead'), t('pomace.spreading.days', { count: status.notice_lead_days })],
    [t('pomace.spreading.year'), rules.year_mode === 'fixed'
      ? t('pomace.spreading.year_fixed', { day: rules.year_start_day, month: rules.year_start_month })
      : t('pomace.spreading.year_rolling')],
  ]

  return (
    <Stack gap="lg" data-test-subj="spreading-tab">
      {inForce.length > 0 && (
        <Notice title={t('pomace.spreading.ordinances_in_force')} data-test-subj="spreading-ordinances-in-force">
          {inForce.map((row) => `${row.comune_code}: ${row.reference} (${effectOf(row)})`).join('; ')}
        </Notice>
      )}
      <Paper withBorder p="md" data-test-subj="spreading-status">
        <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="sm" verticalSpacing="xs">
          {facts.map(([label, value]) => (
            <Box key={label}>
              <Text size="xs" c="dimmed">{label}</Text>
              <Text size="sm" fw={500}>{value}</Text>
            </Box>
          ))}
        </SimpleGrid>
        {!rules.verified && <Text size="xs" c="dimmed" mt="sm" data-test-subj="spreading-unverified">{t('pomace.spreading.unverified')}</Text>}
        {!status.limits.wet_pomace && <Text size="xs" c="dimmed" mt={4} data-test-subj="spreading-wet-pomace-note">{t('pomace.spreading.wet_pomace_note')}</Text>}
      </Paper>
      <Tabs value={subtab} onChange={(value) => value && setSubtab(value)} keepMounted={false}>
        <Tabs.List>
          {SUBTABS.map((id) => <Tabs.Tab key={id} value={id} data-test-subj={`spreading-subtab-${id}`}>{t(`pomace.spreading.subtabs.${id}`)}</Tabs.Tab>)}
        </Tabs.List>
      </Tabs>
      {canWrite && (
        <Group gap="sm" wrap="wrap">
          {subtab === 'parcels' && (
            <OnlineOnly showReason={false}>
              <Button variant="filled" onClick={() => setDialog({ name: 'parcel' })} data-test-subj="spreading-parcel-new">{t('pomace.spreading.new_parcel')}</Button>
            </OnlineOnly>
          )}
          {subtab === 'notices' && (
            <OnlineOnly showReason={false}>
              <Button variant="filled" onClick={() => setDialog({ name: 'notice' })} disabled={!parcels.length} data-test-subj="spreading-notice-new">{t('pomace.spreading.new_notice')}</Button>
            </OnlineOnly>
          )}
          {subtab === 'events' && (
            <>
              <OnlineOnly showReason={false}>
                <Button variant="filled" onClick={() => setDialog({ name: 'event' })} disabled={!parcels.length} data-test-subj="spreading-event-new">{t('pomace.spreading.new_event')}</Button>
              </OnlineOnly>
              <Button variant="subtle" leftSection={<IconDownload size={16} />} onClick={exportCsv} data-test-subj="spreading-export">{t('pomace.spreading.export')}</Button>
            </>
          )}
          {subtab === 'ordinances' && (
            <OnlineOnly showReason={false}>
              <Button variant="filled" onClick={() => setDialog({ name: 'ordinance' })} disabled={!comuni.length} data-test-subj="spreading-ordinance-new">{t('pomace.spreading.new_ordinance')}</Button>
            </OnlineOnly>
          )}
        </Group>
      )}
      {subtab === 'parcels' && (
        <Box data-test-subj="spreading-parcels">
          <DataTable items={parcels} columns={parcelColumns} actions={parcelActions} {...LIST} noItemsMessage={t('pomace.spreading.no_parcels')}
            rowProps={(row) => ({ 'data-test-subj': `spreading-parcel-${row.id}` })} />
        </Box>
      )}
      {subtab === 'notices' && (
        <Box data-test-subj="spreading-notices">
          <DataTable items={notices} columns={noticeColumns} actions={noticeActions} {...LIST} noItemsMessage={t('pomace.spreading.no_notices')}
            rowProps={(row) => ({ 'data-test-subj': `spreading-notice-${row.id}` })} />
        </Box>
      )}
      {subtab === 'events' && (
        <Box data-test-subj="spreading-events">
          <DataTable items={events} columns={eventColumns} actions={eventActions} {...LIST} noItemsMessage={t('pomace.spreading.no_events')}
            rowProps={(row) => ({ 'data-test-subj': `spreading-event-${row.id}` })} />
        </Box>
      )}
      {subtab === 'ordinances' && (
        <Stack gap="xs">
          <Text size="xs" c="dimmed">{t('pomace.spreading.ordinances_help')}</Text>
          <Box data-test-subj="spreading-ordinances">
            <DataTable items={ordinances} columns={ordinanceColumns} actions={ordinanceActions} {...LIST} noItemsMessage={t('pomace.spreading.no_ordinances')}
              rowProps={(row) => ({ 'data-test-subj': `spreading-ordinance-${row.id}` })} />
          </Box>
        </Stack>
      )}
      {dialog?.name === 'parcel' && <ParcelFlyout parcel={dialog.parcel} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.parcel_saved'))} />}
      {dialog?.name === 'notice' && (
        <NoticeFlyout notice={dialog.notice} parcels={parcels.filter((row) => row.is_active && !row.is_excluded)} leadDays={status.notice_lead_days}
          onClose={() => setDialog(null)}
          onSaved={(notice) => done(t('pomace.spreading.notice_saved'), notice.warnings)} />
      )}
      {dialog?.name === 'send' && <SendModal notice={dialog.notice} onClose={() => setDialog(null)} onSaved={(notice) => done(t('pomace.spreading.notice_sent'), notice.warnings)} />}
      {dialog?.name === 'report' && <ReportModal notice={dialog.notice} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.report_saved'))} />}
      {dialog?.name === 'event' && (
        <EventModal parcels={parcels.filter((row) => row.is_active)} notices={notices.filter((row) => row.status === 'sent')} containers={containers}
          onClose={() => setDialog(null)} onSaved={(event) => done(t('pomace.spreading.event_saved'), event.warnings)} />
      )}
      {dialog?.name === 'withdraw' && (
        <ReasonModal title={t('pomace.spreading.withdraw_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmLabel={t('pomace.spreading.withdraw')}
          testSubj="spreading-withdraw" onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            await post(`withdraw:${dialog.notice.id}`, `${SPREADING.notices}${dialog.notice.id}/withdraw/`, { reason }, 'pomace.spreading.withdraw_failed')
            done(t('pomace.spreading.withdrawn'))
          }} />
      )}
      {dialog?.name === 'ordinance' && (
        <OrdinanceModal comuni={comuni} onClose={() => setDialog(null)} onSaved={() => done(t('pomace.spreading.ordinance_saved'))} />
      )}
      {dialog?.name === 'revoke' && (
        <ReasonModal title={t('pomace.spreading.revoke_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmLabel={t('pomace.spreading.revoke')}
          testSubj="spreading-revoke" onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            await post(`revoke:${dialog.ordinance.id}`, `${SPREADING.ordinances}${dialog.ordinance.id}/revoke/`, { reason }, 'pomace.spreading.revoke_failed')
            done(t('pomace.spreading.revoked_toast'))
          }} />
      )}
      {dialog?.name === 'void' && (
        <ReasonModal title={t('pomace.spreading.void_title')} label={t('pomace.reason')} minLength={REASON_MIN} confirmLabel={t('pomace.spreading.void')}
          testSubj="spreading-void" onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            await post(`void:${dialog.event.id}`, `${SPREADING.events}${dialog.event.id}/void/`, { reason }, 'pomace.spreading.void_failed')
            done(t('pomace.spreading.voided_toast'))
          }} />
      )}
    </Stack>
  )
}
