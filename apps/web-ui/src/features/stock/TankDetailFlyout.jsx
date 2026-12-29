import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, List, Progress, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { IconAlertTriangle, IconArrowBackUp, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, describeError, nextPagePath } from '../../lib/api'
import { formatDateTime, formatPercent, toNumber } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ConfirmModal, DataTable, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import SianTankClassificationsLink from '../sian/SianTankClassificationsLink'
import TankQualificationBadge, { originLabel } from './TankQualificationBadge'
import ReverseMovementModal from './ReverseMovementModal'
import { kgText, litersText, ownerKey, ownerLabel, signedText, stockErrorText, tankLabel, warningText } from './stockFormat'

const PAGE_SIZE = 50

// The fill of a tank in percent, 0 to 100, from `fill_percent` (or the older
// `fill_percentage`), strings or numbers.
export const fillOf = (tank) => Math.max(0, Math.min(100, toNumber(tank?.fill_percent ?? tank?.fill_percentage) ?? 0))
export const fillColor = (fill) => (fill >= 95 ? 'red' : fill >= 75 ? 'yellow' : 'green')

// One tank: its level, the stock of each owner, its movements newest first and the reversal of
// a reversible one (can(user, 'stock.adjust')); a movement made by another action says which one
// corrects it. Retiring the tank: can(user, 'stock.admin'). Movements are never edited nor
// deleted. `refreshKey`: a change elsewhere, the movements reload; onChanged() after a reversal
// or a retirement.
export default function TankDetailFlyout({ tank, user, refreshKey = 0, onClose, onChanged }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [movements, setMovements] = useState([])
  const [next, setNext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reversing, setReversing] = useState(null)
  const [retireAsked, setRetireAsked] = useState(false)
  const controller = useRef(null)
  const label = tankLabel(tank)
  const canReverse = can(user, 'stock.adjust')
  const retired = Boolean(tank.retired_at)

  const load = useCallback(async (more = null) => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const data = await apiFetch(more ?? `/tank-movements/?tank=${tank.id}&page_size=${PAGE_SIZE}`, { signal: request.signal })
      const rows = Array.isArray(data) ? data : data?.results || []
      setMovements((previous) => (more ? [...previous, ...rows] : rows))
      setNext(Array.isArray(data) ? null : nextPagePath(data?.next))
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(describeError(failure, t('tanks.movements_load_failed')))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [tank.id, t])

  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load, refreshKey])

  // retiring or putting back in use: the opposite of what the tank is now
  const retire = async () => {
    const retiring = !retired
    try {
      await apiFetch(`/storage-tanks/${tank.id}/`, { method: 'PATCH', body: { retired_at: retiring ? new Date().toISOString() : null } })
    } catch (failure) {
      throw stockErrorText(t, failure, 'tanks.retire_failed')
    }
    setRetireAsked(false)
    notify.success(t(retiring ? 'tanks.retired_done' : 'tanks.unretired_done', { tank: label }))
    onChanged?.()
  }

  const owners = useMemo(() => (tank.owners || []).map((owner) => ({ ...owner, key: ownerKey(owner) })), [tank.owners])
  const ownerColumns = [
    { field: 'key', name: t('tanks.owner'), render: (_key, owner) => ownerLabel(owner, t) },
    { field: 'kg', name: t('tanks.kg'), align: 'right', render: (value) => kgText(value) },
    { field: 'liters', name: t('tanks.liters'), align: 'right', render: (value) => litersText(value) },
  ]

  const movementColumns = [
    { field: 'moved_at', name: t('tanks.date'), render: (value) => formatDateTime(value) },
    {
      field: 'kind',
      name: t('tanks.type'),
      render: (kind, movement) => (
        <Group gap={4} wrap="wrap">
          <span>{t(`stock.kinds.${kind}`, { defaultValue: kind })}</span>
          {movement.reversed_by_id && <StatusBadge tone="warning" data-test-subj="tanks-movement-reversed">{t('stock.reversed')}</StatusBadge>}
          {Array.isArray(movement.qualification_after) && movement.qualification_after.length > 0 && (
            <StatusBadge variant="outline" data-test-subj="tanks-movement-mixed">
              {t('stock.qualification.mixed_into', { origin: originLabel(t, movement.qualification_after[0]) })}
            </StatusBadge>
          )}
        </Group>
      ),
    },
    { field: 'owner', name: t('tanks.owner'), render: (owner) => ownerLabel(owner, t) },
    { field: 'signed_kg', name: t('tanks.kg'), align: 'right', render: (value) => signedText(value) },
    { field: 'signed_liters', name: t('tanks.liters'), align: 'right', render: (value) => signedText(value, 'L') },
    { field: 'reason', name: t('tanks.reason'), render: (value, movement) => [movement.document_ref, value || movement.notes].filter(Boolean).join(' · ') || '—' },
    {
      name: t('tanks.actions'),
      render: (movement) => {
        if (movement.reversible && !movement.reversed_by_id && canReverse) {
          return (
            <Button
              variant="subtle"
              color="red"
              size="xs"
              leftSection={<IconArrowBackUp size={14} />}
              onClick={() => setReversing(movement)}
              disabled={offline.disabled}
              data-test-subj="tanks-reverse-movement"
            >
              {t('tanks.reverse')}
            </Button>
          )
        }
        if (movement.source_action && !movement.reversed_by_id) {
          return (
            <Text size="xs" c="dimmed" data-test-subj="tanks-movement-source-action">
              {t(`stock.source_action.${movement.source_action}`, { defaultValue: movement.source_action })}
            </Text>
          )
        }
        return null
      },
    },
  ]

  const fill = fillOf(tank)
  const details = [
    [t('tanks.level'), `${litersText(tank.current_liters)} · ${kgText(tank.current_kg)}`],
    [t('tanks.capacity'), litersText(tank.capacity_liters)],
    [t('tanks.free'), litersText(tank.free_liters)],
    [t('tanks.sian_code'), tank.sian_code || '—'],
    [t('tanks.material'), tank.material || '—'],
    [t('tanks.location'), tank.location || '—'],
    [t('tanks.notes'), tank.notes || '—'],
  ]
  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} data-test-subj="tanks-detail-close">{t('tanks.close')}</Button>
      <Group gap="sm">
        <SianTankClassificationsLink tank={tank} user={user} />
        {can(user, 'stock.admin') && (
          <Button
            variant={retired ? 'default' : 'light'}
            color={retired ? undefined : 'red'}
            onClick={() => setRetireAsked(true)}
            disabled={offline.disabled}
            data-test-subj={retired ? 'tanks-unretire' : 'tanks-retire'}
          >
            {t(retired ? 'tanks.unretire' : 'tanks.retire')}
          </Button>
        )}
      </Group>
    </Group>
  )

  return (
    <FormDrawer title={tank.name ? `${label} · ${tank.name}` : label} size="lg" onClose={onClose} footer={footer} data-test-subj={`tanks-detail-${tank.code}`}>
      {(retired || (tank.origins || []).length > 0) && (
        <Group gap="xs">
          {retired && (
            <StatusBadge data-test-subj="tanks-detail-retired">{t('tanks.retired_since', { date: formatDateTime(tank.retired_at, { dateStyle: 'short' }) })}</StatusBadge>
          )}
          <TankQualificationBadge tank={tank} />
        </Group>
      )}
      <Stack gap={4}>
        <Group justify="space-between">
          <Text size="sm" fw={500}>{t('tanks.fill')}</Text>
          <Text size="sm">{formatPercent(fill)}</Text>
        </Group>
        <Progress.Root size="md">
          <Progress.Section value={fill} color={fillColor(fill)} aria-label={t('tanks.fill_aria', { tank: label })} />
        </Progress.Root>
      </Stack>
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={4} component="dl" m={0}>
        {details.map(([title, value]) => (
          <Box key={title} display="contents">
            <Text component="dt" size="sm" c="dimmed">{title}</Text>
            <Text component="dd" size="sm" m={0}>{value}</Text>
          </Box>
        ))}
      </SimpleGrid>
      {(tank.warnings || []).length > 0 && (
        <Box data-test-subj="tanks-detail-warnings">
          <Text size="sm" fw={600}>{t('tanks.warnings')}</Text>
          <List size="sm" spacing={2} icon={<IconAlertTriangle size={16} color="var(--mantine-color-yellow-6)" />}>
            {tank.warnings.map((warning, index) => <List.Item key={`${warning.code}-${index}`}>{warningText(t, warning)}</List.Item>)}
          </List>
        </Box>
      )}
      <Title order={3} size="h5">{t('tanks.owners')}</Title>
      <Box data-test-subj="tanks-owners">
        <DataTable
          items={owners}
          itemId="key"
          columns={ownerColumns}
          searchable={false}
          stickyHeader={false}
          caption={t('tanks.owners')}
          rowProps={(owner) => ({ 'data-test-subj': `tanks-owner-row-${owner.key}` })}
          noItemsMessage={t('tanks.no_owners')}
        />
      </Box>
      <Title order={3} size="h5">{t('tanks.movements')}</Title>
      {error && (
        <ErrorAlert error={error} data-test-subj="tanks-movements-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={() => load()} data-test-subj="tanks-movements-retry">
            {t('tanks.retry')}
          </Button>
        </ErrorAlert>
      )}
      <Box data-test-subj="tanks-movements">
        <DataTable
          items={movements}
          columns={movementColumns}
          searchable={false}
          stickyHeader={false}
          loading={loading}
          caption={t('tanks.movements')}
          rowProps={(movement) => ({ 'data-test-subj': `tanks-movement-row-${movement.id}` })}
          noItemsMessage={error ? t('tanks.movements_load_failed') : t('tanks.no_movements')}
        />
      </Box>
      {next && (
        <Group>
          <Button variant="subtle" onClick={() => load(next)} loading={loading} data-test-subj="tanks-movements-more">{t('tanks.more_movements')}</Button>
        </Group>
      )}
      {retireAsked && (
        <ConfirmModal
          title={t(retired ? 'tanks.unretire_title' : 'tanks.retire_title', { tank: label })}
          confirmLabel={t(retired ? 'tanks.unretire' : 'tanks.retire')}
          cancelLabel={t('stock.cancel')}
          danger={!retired}
          onlineOnly
          onConfirm={retire}
          onClose={() => setRetireAsked(false)}
          data-test-subj="tanks-retire-modal"
        >
          {t(retired ? 'tanks.unretire_confirm' : 'tanks.retire_confirm', { tank: label })}
        </ConfirmModal>
      )}
      {reversing && (
        <ReverseMovementModal
          movement={{ ...reversing, storage_tank: reversing.storage_tank ?? tank }}
          onCancel={() => setReversing(null)}
          onDone={(_answer, info) => {
            setReversing(null)
            notify.success(t('tanks.reversed_done'), info || undefined)
            load()
            onChanged?.()
          }}
        />
      )}
    </FormDrawer>
  )
}
