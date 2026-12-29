import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Divider, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { DataTable, DateField, ErrorAlert, Notice, StatusBadge } from '../../ui'
import { ENTRIES_PATH, OUTCOME_TONES, POLICY_PATH, TEMPERATURES_PATH, celsiusText, errorText, loadRegisters } from './haccpApi'

// The paste in the malaxer and the other points of the millings (read only: recorded on the queue
// or by the probes), the "a freddo" limit in force (strict: a reading at the limit is not "a
// freddo") and the storage room's entries with the mill's own thresholds (no legal value).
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

  if (error && !readings) return <ErrorAlert error={error} data-test-subj="haccp-temperatures-error" />
  if (!readings) return <Stack gap="xs">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>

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
      align: 'right',
      render: (value, reading) => (
        <StatusBadge tone={reading.at_or_above_cold_limit ? 'warning' : 'neutral'} data-test-subj="haccp-temperature-value">{celsiusText(value)}</StatusBadge>
      ),
    },
    { field: 'source', name: t('haccp.temperatures.columns.source'), render: (source) => t(`haccp.temperatures.sources.${source}`, { defaultValue: source }) },
  ]
  const roomColumns = [
    { field: 'occurred_at', name: t('haccp.entries.columns.occurred_at'), render: (value) => formatDateTime(value) },
    { field: 'area', name: t('haccp.area.temperature') },
    { name: t('haccp.temperatures.columns.celsius'), align: 'right', render: (entry) => celsiusText(entry.values?.celsius) },
    {
      field: 'outcome',
      name: t('haccp.entries.columns.outcome'),
      render: (outcome) => (outcome ? <StatusBadge tone={OUTCOME_TONES[outcome] ?? 'neutral'}>{t(`haccp.outcomes.${outcome}`)}</StatusBadge> : '—'),
    },
  ]
  const low = policy?.haccp_storage_min_celsius
  const high = policy?.haccp_storage_max_celsius

  return (
    <Stack gap="md">
      <Stack gap={4}>
        <Title order={3} size="h4">{t('haccp.temperatures.paste_title')}</Title>
        <Text size="sm" c="dimmed">{t('haccp.temperatures.paste_help')}</Text>
        <Text size="sm" c="dimmed" data-test-subj="haccp-cold-limit">
          {readings.cold_max_c ? t('haccp.temperatures.cold_limit', { value: celsiusText(readings.cold_max_c) }) : t('haccp.temperatures.cold_limit_missing')}
        </Text>
      </Stack>
      <Group gap="sm" align="flex-end" wrap="wrap">
        <DateField label={t('haccp.temperatures.from')} value={dateFrom} onChange={setDateFrom} data-test-subj="haccp-temperatures-from" />
        <DateField label={t('haccp.temperatures.to')} value={dateTo} onChange={setDateTo} data-test-subj="haccp-temperatures-to" />
      </Group>
      <Box data-test-subj="haccp-temperatures-table">
        <DataTable items={readings.results} columns={columns} searchable={false} stickyHeader={false} caption={t('haccp.temperatures.paste_title')}
          noItemsMessage={<Text size="sm" c="dimmed" ta="center" data-test-subj="haccp-temperatures-empty">{t('haccp.temperatures.empty')}</Text>}
          rowProps={(reading) => ({ 'data-test-subj': `haccp-temperature-row-${reading.id}` })} />
      </Box>
      <Divider />
      <Stack gap={4}>
        <Title order={3} size="h4">{t('haccp.temperatures.room_title')}</Title>
        <Text size="sm" c="dimmed" data-test-subj="haccp-room-thresholds">
          {low || high
            ? t('haccp.temperatures.room_thresholds', { low: low ? celsiusText(low) : '—', high: high ? celsiusText(high) : '—' })
            : t('haccp.temperatures.room_no_thresholds')}
        </Text>
      </Stack>
      {register && !register.is_active && <Notice title={t('haccp.temperatures.room_inactive')} data-test-subj="haccp-room-inactive" />}
      <Box data-test-subj="haccp-room-table">
        <DataTable items={room?.results ?? []} columns={roomColumns} searchable={false} stickyHeader={false} caption={t('haccp.temperatures.room_title')}
          noItemsMessage={t('haccp.entries.empty')} rowProps={(entry) => ({ 'data-test-subj': `haccp-room-row-${entry.id}` })} />
      </Box>
    </Stack>
  )
}
