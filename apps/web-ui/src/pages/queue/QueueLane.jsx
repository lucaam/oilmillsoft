import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButtonEmpty, EuiFlexGroup, EuiFlexItem, EuiPanel, EuiProgress, EuiSpacer, EuiText, EuiTitle } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import TicketCard from './TicketCard'

// One lane of the board (`queue-lane-<lane>`): its name and count (`queue-lane-count-<lane>`),
// the capacity on the milling lane, its cards in order. The collected lane is compact rows,
// closed by default (`queue-lane-toggle-collected`). `header={false}` in the tab layout,
// where the tab carries name and count.
export default function QueueLane({ lane, tickets, capacity, header = true, open = true, onToggle, cardProps }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const collected = lane === 'collected'
  const showCards = !collected || open
  const capacityText = capacity?.total ? `${capacity.used}/${capacity.total}` : null

  return (
    <EuiPanel color="subdued" paddingSize="s" hasShadow={false} data-test-subj={`queue-lane-${lane}`} css={{ minWidth: 0, height: '100%' }}>
      {header && (
        <>
          <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              <EuiTitle size="xxs"><h2>{t(`queue.board.lane.${lane}`)}</h2></EuiTitle>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
                {lane === 'milling' && capacityText && (
                  <EuiFlexItem grow={false}>
                    <EuiBadge color={capacity.full ? 'warning' : 'hollow'} data-test-subj="queue-lane-capacity">{capacityText}</EuiBadge>
                  </EuiFlexItem>
                )}
                <EuiFlexItem grow={false}>
                  <EuiBadge color="hollow" data-test-subj={`queue-lane-count-${lane}`}>{tickets.length}</EuiBadge>
                </EuiFlexItem>
                {collected && onToggle && (
                  <EuiFlexItem grow={false}>
                    <EuiButtonEmpty
                      size={touch ? 'm' : 'xs'}
                      iconType={open ? 'arrowUp' : 'arrowDown'}
                      iconSide="right"
                      aria-expanded={open}
                      data-test-subj="queue-lane-toggle-collected"
                      onClick={onToggle}
                      css={touch ? TOUCH_TARGET : undefined}
                    >
                      {open ? t('queue.board.hide') : t('queue.board.show')}
                    </EuiButtonEmpty>
                  </EuiFlexItem>
                )}
              </EuiFlexGroup>
            </EuiFlexItem>
          </EuiFlexGroup>
          {lane === 'milling' && capacity?.total ? (
            <EuiProgress size="xs" color={capacity.full ? 'warning' : 'primary'} value={Math.min(capacity.used, capacity.total)} max={capacity.total} aria-label={t('queue.board.capacity_label', { used: capacity.used, total: capacity.total })} />
          ) : null}
          <EuiSpacer size="s" />
        </>
      )}
      {showCards && (tickets.length === 0 ? (
        <EuiText size="s" color="subdued" data-test-subj="queue-lane-empty"><p>{t('queue.board.lane_empty')}</p></EuiText>
      ) : (
        <EuiFlexGroup direction="column" gutterSize="s" responsive={false}>
          {tickets.map((ticket) => (
            <EuiFlexItem key={ticket.id} grow={false}>
              <TicketCard ticket={ticket} compact={collected} {...cardProps(ticket)} />
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ))}
    </EuiPanel>
  )
}
