import { useTranslation } from 'react-i18next'
import { Group, Stack, Table, Title, VisuallyHidden } from '@mantine/core'
import { StatusBadge } from '../../ui'
import { amountText, lineDescription, quantityText, unitPriceText } from './pricingFormat'

// The partita lines of a customer in the revenue page (minimum top-ups, services, containers),
// under its weighings in the expanded row: `row.partita_lines` of GET /revenue/customers/, already
// in the row's amount_due. Nothing without lines. A `milling` line is the milling of a manual
// partita (kilos typed by hand): no weighing row stands for it, so it is here, with its badge.
export default function RevenuePartitaLines({ lines }) {
  const { t } = useTranslation()
  if (!Array.isArray(lines) || lines.length === 0) return null
  return (
    <Stack gap={4} mt="sm">
      <Title order={4} size="h6">{t('price_list.revenue.title')}</Title>
      <Table verticalSpacing={4} fz="sm" tabularNums data-test-subj="revenue-partita-lines">
        <caption><VisuallyHidden>{t('price_list.revenue.title')}</VisuallyHidden></caption>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('price_list.revenue.partita')}</Table.Th>
            <Table.Th>{t('price_list.revenue.description')}</Table.Th>
            <Table.Th ta="right">{t('price_list.revenue.quantity')}</Table.Th>
            <Table.Th ta="right">{t('price_list.revenue.unit_price')}</Table.Th>
            <Table.Th ta="right">{t('price_list.revenue.amount')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {lines.map((line, index) => (
            <Table.Tr key={line.id ?? `${line.ticket_id}-${line.kind}-${index}`} data-test-subj="revenue-partita-line" data-kind={line.kind ?? ''}>
              <Table.Td>
                <Group gap={6} wrap="nowrap">
                  {t('price_list.revenue.partita_number', { number: line.queue_number ?? line.ticket_id })}
                  {line.closed && <StatusBadge size="sm" variant="outline">{t('price_list.revenue.closed')}</StatusBadge>}
                </Group>
              </Table.Td>
              <Table.Td>
                {line.kind === 'milling' ? (
                  <Group gap={6} wrap="wrap">
                    {lineDescription(line, t) || t('price_list.revenue.milling_line')}
                    <StatusBadge size="sm" variant="outline" title={t('price_list.revenue.milling_help')} data-test-subj="revenue-partita-line-milling">
                      {t('price_list.revenue.milling_badge')}
                    </StatusBadge>
                  </Group>
                ) : lineDescription(line, t)}
              </Table.Td>
              <Table.Td ta="right">{quantityText(line.quantity, line.unit, t)}</Table.Td>
              <Table.Td ta="right">{unitPriceText(line.unit_price, line.unit, t)}</Table.Td>
              <Table.Td ta="right">{amountText(line.amount)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  )
}
