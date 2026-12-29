import { Stack, Text, Title } from '@mantine/core'
import Leaf from './Leaf'

// Nothing to show yet: what is missing and, when there is one, the action that fills it.
export default function EmptyState({ title, description, action, icon, compact = false, 'data-test-subj': testSubj = 'empty-state' }) {
  return (
    <Stack align="center" gap="xs" py={compact ? 'md' : 'xl'} ta="center" data-test-subj={testSubj}>
      {icon ?? <Leaf size={compact ? 28 : 40} shade={3} />}
      <Title order={3} size={compact ? 'h5' : 'h4'} fw={600}>{title}</Title>
      {description && <Text size="sm" c="dimmed" maw={480}>{description}</Text>}
      {action}
    </Stack>
  )
}
