import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiHorizontalRule,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { ENTRIES_PATH, OUTCOME_COLORS, POLICY_PATH, TEMPERATURES_PATH, celsiusText, errorText, loadRegisters } from './haccpApi'

// The tab "Temperature" (parere-ondata-g.md §4.2): the paste in the malaxer and the other points
// of the millings (`haccp-temperatures-table`, rows `haccp-temperature-row-<id>`, read only: the
// readings are WG-Q's, recorded on the queue or by the probes), the "a freddo" limit in force
// (`haccp-cold-limit`, strict: a reading at the limit is not "a freddo") and, below, the storage
// room's entries of the `temperature` register (`haccp-room-table`) with the mill's own thresholds
// (`haccp-room-thresholds`, no legal value), or `haccp-room-inactive` while the register is off.
// Props: { user }
export default function TemperaturesTab() {
  const { t } = useTranslation()
  const [readings, setReadings] = useState(null)
  const [room, setRoom] = useState(null)
  const [register, setRegister] = useState(null)
  const [policy, setPolicy] = useState(null)
  const [error, setError] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page_size: '100' })
      if (dateFrom) query.set('date_from', dateFrom)
      if (dateTo) query.set('date_to', dateTo)
      const [paste, entries, registers, section] = await Promise.all([
        apiFetch(`${TEMPERATURES_PATH}?${query}`),
        apiFetch(`${ENTRIES_PATH}?register=temperature&include_voided=false&page_size=50`),
        loadRegisters(),
        apiFetch(POLICY_PATH),
      ])
      if (!mounted.current) return
      setReadings(paste)
      setRoom(entries)
      setRegister(registers.find((row) => row.code === 'temperature') ?? null)
      setPolicy(section)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.temperatures.load_failed'))
    }
  }, [dateFrom, dateTo])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.', 'quality.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  if (error && !readings) return <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-temperatures-error" />
  if (!readings) return <EuiSkeletonText lines={6} />

  const columns = [
    { field: 'measured_at', name: t('haccp.temperatures.columns.measured_at'), render: (value) => formatDateTime(value) },
    { name: t('haccp.temperatures.columns.line'), render: (reading) => `${reading.line.code} · ${reading.line.name}` },
    {
      name: t('haccp.temperatures.columns.milling'),
      render: (reading) => (reading.queue_number ? t('haccp.ncs.ticket', { number: reading.queue_number, campaign: reading.campaign }) : '—'),
    },
    { field: 'point', name: t('haccp.temperatures.columns.point'), render: (point) => t(`haccp.temperatures.points.${point}`, { defaultValue: point }) },
    {
      field: 'celsius',
      name: t('haccp.temperatures.columns.celsius'),
      render: (value, reading) => (
        <EuiBadge color={reading.at_or_above_cold_limit ? 'warning' : 'hollow'} data-test-subj="haccp-temperature-value">{celsiusText(value)}</EuiBadge>
      ),
    },
    { field: 'source', name: t('haccp.temperatures.columns.source'), render: (source) => t(`haccp.temperatures.sources.${source}`, { defaultValue: source }) },
  ]
  const roomColumns = [
    { field: 'occurred_at', name: t('haccp.entries.columns.occurred_at'), render: (value) => formatDateTime(value) },
    { field: 'area', name: t('haccp.area.temperature') },
    { name: t('haccp.temperatures.columns.celsius'), render: (entry) => celsiusText(entry.values?.celsius) },
    {
      field: 'outcome',
      name: t('haccp.entries.columns.outcome'),
      render: (outcome) => (outcome ? <EuiBadge color={OUTCOME_COLORS[outcome] ?? 'hollow'}>{t(`haccp.outcomes.${outcome}`)}</EuiBadge> : '—'),
    },
  ]
  const low = policy?.haccp_storage_min_celsius
  const high = policy?.haccp_storage_max_celsius

  return (
    <>
      <EuiTitle size="xs"><h3>{t('haccp.temperatures.paste_title')}</h3></EuiTitle>
      <EuiText size="s" color="subdued">
        <p>{t('haccp.temperatures.paste_help')}</p>
        <p data-test-subj="haccp-cold-limit">
          {readings.cold_max_c ? t('haccp.temperatures.cold_limit', { value: celsiusText(readings.cold_max_c) }) : t('haccp.temperatures.cold_limit_missing')}
        </p>
      </EuiText>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="m" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('haccp.temperatures.from')}>
            <EuiFieldText type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} data-test-subj="haccp-temperatures-from" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('haccp.temperatures.to')}>
            <EuiFieldText type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} data-test-subj="haccp-temperatures-to" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <EuiBasicTable
        items={readings.results}
        columns={columns}
        noItemsMessage={<span data-test-subj="haccp-temperatures-empty">{t('haccp.temperatures.empty')}</span>}
        rowProps={(reading) => ({ 'data-test-subj': `haccp-temperature-row-${reading.id}` })}
        data-test-subj="haccp-temperatures-table"
      />
      <EuiHorizontalRule margin="l" />
      <EuiTitle size="xs"><h3>{t('haccp.temperatures.room_title')}</h3></EuiTitle>
      <EuiText size="s" color="subdued">
        <p data-test-subj="haccp-room-thresholds">
          {low || high
            ? t('haccp.temperatures.room_thresholds', { low: low ? celsiusText(low) : '—', high: high ? celsiusText(high) : '—' })
            : t('haccp.temperatures.room_no_thresholds')}
        </p>
      </EuiText>
      <EuiSpacer size="s" />
      {register && !register.is_active && (
        <>
          <EuiCallOut size="s" color="warning" iconType="lock" title={t('haccp.temperatures.room_inactive')} data-test-subj="haccp-room-inactive" />
          <EuiSpacer size="s" />
        </>
      )}
      <EuiBasicTable
        items={room?.results ?? []}
        columns={roomColumns}
        noItemsMessage={t('haccp.entries.empty')}
        rowProps={(entry) => ({ 'data-test-subj': `haccp-room-row-${entry.id}` })}
        data-test-subj="haccp-room-table"
      />
    </>
  )
}
