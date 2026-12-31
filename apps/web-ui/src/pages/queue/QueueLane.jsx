import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Progress, Stack, Text, Title } from '@mantine/core'
import { IconChevronDown, IconChevronUp, IconHourglass } from '@tabler/icons-react'
import { Notice, StatusBadge } from '../../ui'
import TicketCard from './TicketCard'

// One lane of the board: its name and count, the capacity on the milling lane, its cards in
// order. The collected lane is compact rows, closed by default. `header={false}` in the tab
// layout, where the tab carries name and count.
export default function QueueLane({ lane, tickets, capacity, header = true, open = true, onToggle, cardProps }) {
  const { t } = useTranslation()
  const collected = lane === 'collected'
  const showCards = !collected || open
  const capacityText = capacity?.total ? `${capacity.used}/${capacity.total}` : null

  return (
    <Paper bg="var(--app-page)" p="xs" miw={0} h="100%" data-test-subj={`queue-lane-${lane}`}>
      <Stack gap="xs">
        {header && (
          <Stack gap={6}>
            {/* as tall as a button in every lane: the toggle of the collected one does not lower its title */}
            <Group gap="xs" align="center" justify="space-between" wrap="wrap" mih="var(--app-control-height)" data-test-subj={`queue-lane-header-${lane}`}>
              <Title order={2} size="h4">{t(`queue.board.lane.${lane}`)}</Title>
              <Group gap={4} align="center" wrap="nowrap">
                {lane === 'milling' && capacityText && (
                  <StatusBadge tone={capacity.full ? 'warning' : 'neutral'} variant={capacity.full ? 'light' : 'outline'} data-test-subj="queue-lane-capacity">{capacityText}</StatusBadge>
                )}
                <StatusBadge variant="outline" data-test-subj={`queue-lane-count-${lane}`}>{tickets.length}</StatusBadge>
                {collected && onToggle && (
                  <Button
                    variant="subtle"
                    rightSection={open ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                    aria-expanded={open}
                    data-test-subj="queue-lane-toggle-collected"
                    onClick={onToggle}
                  >
                    {open ? t('queue.board.hide') : t('queue.board.show')}
                  </Button>
                )}
              </Group>
            </Group>
            {lane === 'milling' && capacity?.total ? (
              <Progress size="xs" color={capacity.full ? 'yellow' : 'brand.5'} value={(Math.min(capacity.used, capacity.total) / capacity.total) * 100} aria-label={t('queue.board.capacity_label', { used: capacity.used, total: capacity.total })} />
            ) : null}
          </Stack>
        )}
        {lane === 'queued' && capacity?.full && tickets.length > 0 && (
          <Notice tone="warning" p="xs" icon={<IconHourglass size={18} />} title={t('queue.board.capacity_full', { used: capacity.used, total: capacity.total })} data-test-subj="queue-lane-capacity-full">
            {t('queue.board.capacity_full_hint')}
          </Notice>
        )}
        {showCards && (tickets.length === 0 ? (
          <Text size="sm" c="dimmed" data-test-subj="queue-lane-empty">{t('queue.board.lane_empty')}</Text>
        ) : (
          <Stack gap="xs">
            {tickets.map((ticket) => <TicketCard key={ticket.id} ticket={ticket} compact={collected} {...cardProps(ticket)} />)}
          </Stack>
        ))}
      </Stack>
    </Paper>
  )
}
