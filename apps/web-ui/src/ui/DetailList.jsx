import { Box, SimpleGrid, Text } from '@mantine/core'

const keyOf = (item, index) => `${index}-${typeof item.title === 'string' ? item.title : ''}`

// A record's labels and values, read-only: items [{ title, description, testSubj? }], the testSubj
// on the pair. As rows, each label beside its value (above it on a phone); with `cols`
// ({ base: 2, xs: 4 }...) as tiles, the label above the value: a few figures side by side.
export default function DetailList({ items, cols, 'data-test-subj': testSubj }) {
  const tiles = Boolean(cols)
  return (
    <SimpleGrid
      component="dl"
      cols={cols ?? { base: 1, xs: 2 }}
      spacing={tiles ? 'sm' : 'xs'}
      verticalSpacing={tiles ? 'xs' : 6}
      m={0}
      data-test-subj={testSubj}
    >
      {items.map((item, index) => (
        <Box key={keyOf(item, index)} display={tiles ? undefined : 'contents'} data-test-subj={item.testSubj}>
          <Text component="dt" size={tiles ? 'xs' : 'sm'} c="dimmed">{item.title}</Text>
          <Text component="dd" size="sm" m={0} style={{ overflowWrap: 'anywhere' }}>{item.description}</Text>
        </Box>
      ))}
    </SimpleGrid>
  )
}
