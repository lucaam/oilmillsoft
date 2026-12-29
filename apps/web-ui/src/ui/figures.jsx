import { Box, Group, Paper, Skeleton, Text } from '@mantine/core'

// A figure in its tile: the name, the value (`<testSubj>-value`) or its skeleton while loading,
// and what goes under it. Extra props (data-*) go to the tile.
export function StatTile({ title, value, loading = false, testSubj, children, ...rest }) {
  return (
    <Paper withBorder p="md" data-test-subj={testSubj} {...rest}>
      <Text size="sm" c="dimmed">{title}</Text>
      {loading
        ? <Skeleton h={28} w="60%" mt={4} />
        : <Text fz="xl" fw={700} data-test-subj={testSubj ? `${testSubj}-value` : undefined}>{value}</Text>}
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
