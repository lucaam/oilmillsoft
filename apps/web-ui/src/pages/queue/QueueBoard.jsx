import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Button, SimpleGrid, Stack } from '@mantine/core'
import useLayoutMode from '../../hooks/useLayoutMode'
import QueueLane from './QueueLane'
import { LANES } from './queueModel'

// The four lanes: side by side from 992 px up, one at a time below, chosen with a row of
// buttons carrying their counts. No drag and drop: each card moves with its own buttons.
// `focusId`: the partita a notification points to; its lane opens.
export default function QueueBoard({ lanes, capacity, cardProps, focusId = null }) {
  const { t } = useTranslation()
  const { lanes: arrangement } = useLayoutMode()
  const [collectedOpen, setCollectedOpen] = useState(false)
  const [selected, setSelected] = useState('queued')
  const toggleCollected = () => setCollectedOpen((open) => !open)
  const focusLane = focusId === null ? null : LANES.find((lane) => lanes[lane].some((ticket) => ticket.id === focusId)) ?? null

  useEffect(() => {
    if (!focusLane) return
    setSelected(focusLane)
    if (focusLane === 'collected') setCollectedOpen(true)
  }, [focusId, focusLane])

  if (arrangement === 'tabs') {
    return (
      <Stack gap="xs" data-test-subj="queue-board" data-layout="tabs">
        {/* two by two on a phone: four in a row cut their names («In co», «Pront») */}
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing={6} role="group" aria-label={t('queue.board.lanes')}>
          {LANES.map((lane) => {
            const active = selected === lane
            return (
              <Button
                key={lane}
                variant={active ? 'light' : 'default'}
                fullWidth
                aria-pressed={active}
                onClick={() => setSelected(lane)}
                data-test-subj={`queue-lane-tab-${lane}`}
                px="xs"
                rightSection={(
                  <Badge component="span" size="sm" variant={active ? 'filled' : 'light'} data-test-subj={`queue-lane-count-${lane}`}>
                    {lane === 'milling' && capacity?.total ? `${capacity.used}/${capacity.total}` : lanes[lane].length}
                  </Badge>
                )}
              >
                {t(`queue.board.lane.${lane}`)}
              </Button>
            )
          })}
        </SimpleGrid>
        <QueueLane lane={selected} tickets={lanes[selected]} capacity={capacity} header={false} open cardProps={cardProps} />
      </Stack>
    )
  }

  return (
    <SimpleGrid cols={4} spacing="xs" data-test-subj="queue-board" data-layout="columns">
      {LANES.map((lane) => (
        <QueueLane
          key={lane}
          lane={lane}
          tickets={lanes[lane]}
          capacity={capacity}
          open={lane !== 'collected' || collectedOpen}
          onToggle={lane === 'collected' ? toggleCollected : undefined}
          cardProps={cardProps}
        />
      ))}
    </SimpleGrid>
  )
}
