import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiFlexGroup, EuiFlexItem, EuiNotificationBadge, EuiSpacer, EuiTab, EuiTabs } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import QueueLane from './QueueLane'
import { LANES } from './queueModel'

// The four lanes (`queue-board`): side by side from 992 px up, one at a time below, as tabs
// with their counts (`queue-lane-tab-<lane>`, `queue-lane-count-<lane>`). No drag and drop:
// each card moves with its own buttons (decision UX-5). `focusId`: the partita a notification
// points to; its lane opens (its tab is selected, the collected lane unfolds).
export default function QueueBoard({ lanes, capacity, cardProps, focusId = null }) {
  const { t } = useTranslation()
  const { lanes: arrangement, touch } = useLayoutMode()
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
      <div data-test-subj="queue-board" data-layout="tabs">
        <EuiTabs size="m" expand css={{ overflowX: 'auto' }}>
          {LANES.map((lane) => (
            <EuiTab
              key={lane}
              isSelected={selected === lane}
              onClick={() => setSelected(lane)}
              data-test-subj={`queue-lane-tab-${lane}`}
              css={touch ? TOUCH_TARGET : undefined}
              append={(
                <EuiNotificationBadge color={selected === lane ? 'accent' : 'subdued'} data-test-subj={`queue-lane-count-${lane}`}>
                  {lane === 'milling' && capacity?.total ? `${capacity.used}/${capacity.total}` : lanes[lane].length}
                </EuiNotificationBadge>
              )}
            >
              {t(`queue.board.lane.${lane}`)}
            </EuiTab>
          ))}
        </EuiTabs>
        <EuiSpacer size="s" />
        <QueueLane lane={selected} tickets={lanes[selected]} capacity={capacity} header={false} open cardProps={cardProps} />
      </div>
    )
  }

  return (
    <EuiFlexGroup gutterSize="s" alignItems="stretch" responsive={false} data-test-subj="queue-board" data-layout="columns">
      {LANES.map((lane) => (
        <EuiFlexItem key={lane} css={{ minWidth: 0 }}>
          <QueueLane
            lane={lane}
            tickets={lanes[lane]}
            capacity={capacity}
            open={lane !== 'collected' || collectedOpen}
            onToggle={lane === 'collected' ? toggleCollected : undefined}
            cardProps={cardProps}
          />
        </EuiFlexItem>
      ))}
    </EuiFlexGroup>
  )
}
