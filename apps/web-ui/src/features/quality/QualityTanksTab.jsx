import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Stack, Switch, Text, Tooltip } from '@mantine/core'
import { IconPrinter, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, apiFetchBlob, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, formatKg } from '../../lib/format'
import { openPdf } from '../../lib/print'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, EmptyState, ErrorAlert, StatusBadge, notify } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import { PAGE_SIZE, categoryLabel, codeText, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'

const STAGE_TONES = Object.freeze({ no_sample: 'danger', sampled: 'warning', sample_sent: 'info', report_received: 'secondary', classified: 'success' })
const DUE_TONES = Object.freeze({ overdue: 'danger', soon: 'warning' })

// The text of the "a freddo" of a tank's oil (the mentions its loads allow)
export function coldText(t, cold) {
  if (!cold) return t('quality.tanks.cold_empty')
  if (cold.first_cold_pressing) return t('quality.cold.first_cold_pressing')
  if (cold.cold_extraction) return t('quality.cold.cold_extraction')
  return t('quality.cold.none')
}

// The tab "Botti": for each tank the oil of each owner with its category in the register, the
// oil still pending and its classification deadline (by the oldest pending load still there),
// the stage of its classification, the "a freddo" of the tank and its sign (outdated after a
// classification, a load that changes the qualification or a transfer). "Stampa cartello"
// (can(user, 'quality.write')) records what the sign shows and opens its PDF. A failed read is an
// error, never "no tank". Reloaded on the quality, stock and SIAN events.
export default function QualityTanksTab({ user }) {
  const { t } = useTranslation()
  const { tanks } = useStockTanks()
  const [tankId, setTankId] = useState('')
  const [due, setDue] = useState('')
  const [outdated, setOutdated] = useState(false)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [printing, setPrinting] = useState(null)
  const canWrite = can(user, 'quality.write')

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      const query = listQuery({ tank_id: tankId, due_state: due, outdated: outdated ? 'true' : '' }, { page, pageSize })
      setData(await apiFetch(`${paths.tanks}?${query}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.tanks.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [tankId, due, outdated, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['quality.', 'stock.', 'sian.'], () => load()), [load])

  const print = async (view) => {
    if (printing) return
    setPrinting(view.tank.id)
    try {
      const { blob } = await apiFetchBlob(paths.sign(view.tank.id), { method: 'POST' })
      openPdf(blob, { filename: `cartello-${view.tank.code}.pdf` })
      notify.success(t('quality.tanks.sign_printed', { code: view.tank.code }))
      load()
    } catch (err) {
      notify.error(qualityErrorText(err, 'quality.tanks.sign_failed'))
    } finally {
      setPrinting(null)
    }
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    {
      field: 'tank', name: t('quality.tanks.tank'), width: '160px',
      render: (tank, view) => (
        <div data-test-subj={`quality-tank-code-${tank.id}`}>
          <Text size="sm"><strong>{tank.code}</strong>{tank.sian_code ? ` · ${tank.sian_code}` : ''}</Text>
          <Text size="xs" c="dimmed">{formatKg(view.kg)}</Text>
        </div>
      ),
    },
    {
      field: 'owners', name: t('quality.tanks.owners'),
      render: (owners, view) => (owners.length === 0 ? <Text size="sm" c="dimmed">{t('quality.tanks.empty_tank')}</Text> : (
        <Stack gap={4} data-test-subj={`quality-tank-owners-${view.tank.id}`}>
          {owners.map((owner, index) => (
            <Group key={owner.customer?.id ?? 'mill'} gap={4} wrap="wrap" data-test-subj={`quality-tank-owner-${view.tank.id}-${index}`}>
              <Text size="sm">{ownerLabel(owner.customer, owner.is_mill, t)} · {formatKg(owner.kg)}</Text>
              <StatusBadge tone={owner.category === 'pending' ? 'warning' : 'neutral'} variant={owner.category === 'pending' ? 'light' : 'outline'}
                data-test-subj={`quality-tank-category-${view.tank.id}-${index}`}>
                {categoryLabel(owner.category, t)}
              </StatusBadge>
              {owner.classification_state && (
                <StatusBadge tone={STAGE_TONES[owner.classification_state]} data-test-subj={`quality-tank-stage-${view.tank.id}-${index}`}>
                  {t(`quality.stages.${owner.classification_state}`)}
                </StatusBadge>
              )}
              {owner.due_on && (
                <Tooltip label={t('quality.tanks.due_help', { day: formatDate(owner.oldest_pending_on), kg: formatKg(owner.pending_kg) })}>
                  <Box component="span" display="inline-flex">
                    <StatusBadge tone={DUE_TONES[owner.due_state]} variant={DUE_TONES[owner.due_state] ? 'light' : 'outline'} data-test-subj={`quality-tank-due-${view.tank.id}-${index}`}>
                      {t(`quality.tanks.due_${owner.due_state}`, { day: formatDate(owner.due_on) })}
                    </StatusBadge>
                  </Box>
                </Tooltip>
              )}
              {owner.warnings.filter((warning) => warning.code === 'classified_tank_mixed').map((warning) => (
                <StatusBadge key={warning.code} tone="warning" data-test-subj={`quality-tank-warning-${view.tank.id}-${warning.code}`}>{codeText(warning.code)}</StatusBadge>
              ))}
            </Group>
          ))}
        </Stack>
      )),
    },
    {
      field: 'cold', name: t('quality.tanks.cold'), width: '170px',
      render: (cold, view) => <span data-test-subj={`quality-tank-cold-${view.tank.id}`}>{coldText(t, cold)}</span>,
    },
    {
      field: 'sign', name: t('quality.tanks.sign'), width: '190px',
      render: (sign, view) => (
        <Stack gap={2} align="flex-start">
          <StatusBadge tone={sign.outdated ? 'danger' : 'success'} data-test-subj={`quality-tank-sign-state-${view.tank.id}`}>
            {sign.outdated ? t('quality.tanks.sign_outdated') : t('quality.tanks.sign_current')}
          </StatusBadge>
          <Text size="xs" c="dimmed">
            {sign.printed_at ? t('quality.tanks.sign_printed_at', { date: formatDateTime(sign.printed_at) }) : t('quality.tanks.sign_never')}
          </Text>
        </Stack>
      ),
    },
    {
      name: t('quality.actions'), hideable: false, width: '170px',
      render: (view) => (canWrite ? (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPrinter size={14} />} loading={printing === view.tank.id} onClick={() => print(view)}
            data-test-subj={`quality-tank-sign-${view.tank.id}`}>
            {t('quality.tanks.print_sign')}
          </Button>
        </OnlineOnly>
      ) : null),
    },
  ]

  return (
    <Stack gap="md" data-test-subj="quality-tanks">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('quality.tanks.tank')}
          miw={200}
          value={tankId}
          onChange={(event) => { setTankId(event.currentTarget.value); setPage(0) }}
          data={[{ value: '', label: t('quality.tanks.due_any') }, ...tanks.map((tank) => ({ value: String(tank.id), label: tank.code }))]}
          data-test-subj="quality-tanks-tank"
        />
        <NativeSelect
          label={t('quality.tanks.due_filter')}
          miw={220}
          value={due}
          onChange={(event) => { setDue(event.currentTarget.value); setPage(0) }}
          data={[{ value: '', label: t('quality.tanks.due_any') }, { value: 'soon', label: t('quality.tanks.due_filter_soon') },
            { value: 'overdue', label: t('quality.tanks.due_filter_overdue') }]}
          data-test-subj="quality-tanks-due"
        />
        <Switch label={t('quality.tanks.outdated_only')} checked={outdated} onChange={(event) => { setOutdated(event.currentTarget.checked); setPage(0) }}
          mb={8} data-test-subj="quality-tanks-outdated" />
        <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => load()} loading={loading} data-test-subj="quality-tanks-reload">
          {t('quality.reload')}
        </Button>
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="quality-tanks-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={() => load()} data-test-subj="quality-tanks-retry">{t('quality.retry')}</Button>
        </ErrorAlert>
      )}
      {!(error && items.length === 0) && (
        <Box data-test-subj="quality-tanks-table">
          <DataTable
            tableId="quality-tanks"
            items={items}
            itemId={(view) => view.tank.id}
            columns={columns}
            loading={loading}
            searchable={false}
            caption={t('quality.tanks.caption')}
            noItemsMessage={<EmptyState title={t('quality.tanks.empty')} data-test-subj="quality-tanks-empty" />}
            rowProps={(view) => ({ 'data-test-subj': `quality-tank-row-${view.tank.code}` })}
            pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
          />
        </Box>
      )}
    </Stack>
  )
}
