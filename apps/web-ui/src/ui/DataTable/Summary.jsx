import { Badge, Button, Group, Pill, Stack, Text } from '@mantine/core'
import { IconClock, IconEraser } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { formatTime } from '../../lib/format'
import { bulkActionState, iconNode, mantineColor } from './actions'

function BulkButton({ bulk, selected, clearSelection }) {
  const { disabled, reason } = bulkActionState(bulk, selected)
  const subject = bulk['data-test-subj'] || 'data-table-bulk-action'
  const button = (
    <Button
      color={mantineColor(bulk.color)}
      leftSection={iconNode(bulk.icon, 16)}
      disabled={disabled}
      title={reason ?? undefined}
      onClick={() => {
        if (!disabled) bulk.onClick(selected, clearSelection)
      }}
      data-test-subj={subject}
    >
      {bulk.name} ({selected.length})
    </Button>
  )
  if (!reason) return button
  // written under the button too: a touch screen has no hover for the title
  return (
    <Stack gap={2} align="flex-start">
      {button}
      <Text size="xs" c="dimmed" data-test-subj={`${subject}-disabled-reason`}>{reason}</Text>
    </Stack>
  )
}

// "n of m", the active chips and filters (each removable), "Reset filters", the time of data
// that is not fresh and the bulk actions on the selected rows.
export default function Summary({ count, pills, onReset, stale, bulkActions, selected, clearSelection, touch }) {
  const { t } = useTranslation()
  return (
    <Group gap="xs" wrap="wrap" align="center" data-test-subj="data-table-summary">
      {count && (
        <Text size="sm" c="dimmed" aria-live="polite" data-test-subj="data-table-count">
          {count.filtered ? t('table.count_filtered', { shown: count.shown, total: count.total }) : t('table.count', { count: count.total })}
        </Text>
      )}
      {pills.map((pill) => (
        <Pill
          key={pill.key}
          size="md"
          withRemoveButton
          onRemove={pill.onRemove}
          removeButtonProps={{
            'aria-label': t('table.remove_filter', { filter: pill.text }),
            'aria-hidden': false,
            tabIndex: 0,
            'data-test-subj': `${pill.testSubj}-remove`,
          }}
          data-test-subj={pill.testSubj}
        >
          {pill.label}
        </Pill>
      ))}
      {onReset && (
        <Button variant="subtle" size={touch ? undefined : 'xs'} leftSection={<IconEraser size={14} />} onClick={onReset} data-test-subj="data-table-reset">
          {t('table.reset')}
        </Button>
      )}
      {stale && (
        <Badge color="yellow" leftSection={<IconClock size={12} />} data-test-subj="data-table-stale">
          {t('table.stale', { time: formatTime(stale) })}
        </Badge>
      )}
      {selected.length > 0 && bulkActions.length > 0 && (
        <Group gap="xs" ml="auto" align="flex-start">
          {bulkActions.map((bulk, index) => (
            <BulkButton key={`${index}-${bulk.name}`} bulk={bulk} selected={selected} clearSelection={clearSelection} />
          ))}
        </Group>
      )}
    </Group>
  )
}
