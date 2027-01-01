import { Box, Group, Paper, Skeleton, Text } from '@mantine/core'

// A figure in its tile: the name, the value (`<testSubj>-value`, in `color` when given, for a state
// the scheme's var(--app-text-danger) and the like) or its skeleton while loading, and what goes
// under it; titlePosition="bottom" puts the name under the value. Extra props (data-*, p,
// withBorder) go to the tile.
export function StatTile({ title, value, color, titlePosition = 'top', loading = false, testSubj, children, ...rest }) {
  const below = titlePosition === 'bottom'
  const name = <Text size="sm" c="dimmed" mt={below ? 4 : undefined}>{title}</Text>
  const figure = loading
    ? <Skeleton h={28} w="60%" mt={below ? undefined : 4} />
    : <Text fz="xl" fw={700} c={color} data-test-subj={testSubj ? `${testSubj}-value` : undefined}>{value}</Text>
  return (
    <Paper withBorder p="md" data-test-subj={testSubj} {...rest}>
      {below ? figure : name}
      {below ? name : figure}
      {children}
    </Paper>
  )
}

// A short list of figures: each name above its value, as a description list.
export function Figures({ items }) {
  return (
    <Group component="dl" gap="xl" my={0}>
      {items.map((item) => (
        <Box key={item.title}>
          <Text component="dt" size="xs" c="dimmed">{item.title}</Text>
          <Text component="dd" m={0} fw={600}>{item.description}</Text>
        </Box>
      ))}
    </Group>
  )
}
