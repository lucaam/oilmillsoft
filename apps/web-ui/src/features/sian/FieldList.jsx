import { Table } from '@mantine/core'

// Label and value pairs of a record, read-only: [{ title, description }].
export default function FieldList({ items, 'data-test-subj': testSubj }) {
  return (
    <Table variant="vertical" layout="fixed" withTableBorder={false} verticalSpacing={4} data-test-subj={testSubj}>
      <Table.Tbody>
        {items.map((item, index) => (
          <Table.Tr key={`${index}-${typeof item.title === 'string' ? item.title : ''}`}>
            <Table.Th w="40%" fw={500} c="dimmed" fz="sm">{item.title}</Table.Th>
            <Table.Td fz="sm">{item.description}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  )
}
