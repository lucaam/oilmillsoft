import { Fragment } from 'react'
import { Box, SimpleGrid, Text } from '@mantine/core'

// Label and value pairs of a record ([{ title, description }]), two columns from 480 px up.
export default function DetailList({ items, 'data-test-subj': testSubj }) {
  return (
    <Box component="dl" m={0} data-test-subj={testSubj}>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs" verticalSpacing={6}>
        {items.map((item) => (
          <Fragment key={item.title}>
            <Text component="dt" size="sm" c="dimmed">{item.title}</Text>
            <Text component="dd" size="sm" m={0} style={{ overflowWrap: 'anywhere' }}>{item.description}</Text>
          </Fragment>
        ))}
      </SimpleGrid>
    </Box>
  )
}
