import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiBasicTable, EuiFlexGroup, EuiFlexItem, EuiSpacer, EuiTitle } from '@elastic/eui'
import { amountText, lineDescription, quantityText, unitPriceText } from './pricingFormat'

// Partita lines of a customer in the revenue page (docs/specs/fase-2-funzioni-competitor.md F3
// and §5.5): minimum top-ups, services and containers (`revenue-partita-line`), under the
// customer's weighings in the expanded row. Owner: WP-LIST.
// Contract: { lines }, i.e. `row.partita_lines` of GET /revenue/customers/ (already included in
// the row's amount_due, so in the page's totals and CSV). Nothing without lines.
// A `kind: "milling"` line is the milling of a manual partita (kilos typed by hand, no
// weighing): no weighing row stands for it, so it is here, with its badge
// (`revenue-partita-line-milling`); the milling of a weighed partita is in its weighings.
export default function RevenuePartitaLines({ lines }) {
  const { t } = useTranslation()
  if (!Array.isArray(lines) || lines.length === 0) return null
  const columns = [
    {
      field: 'queue_number',
      name: t('price_list.revenue.partita'),
      render: (value, line) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
          <EuiFlexItem grow={false}>{t('price_list.revenue.partita_number', { number: value ?? line.ticket_id })}</EuiFlexItem>
          {line.closed && <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('price_list.revenue.closed')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'description',
      name: t('price_list.revenue.description'),
      render: (_value, line) => (line.kind === 'milling' ? (
        <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>{lineDescription(line, t) || t('price_list.revenue.milling_line')}</EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow" title={t('price_list.revenue.milling_help')} data-test-subj="revenue-partita-line-milling">
              {t('price_list.revenue.milling_badge')}
            </EuiBadge>
          </EuiFlexItem>
        </EuiFlexGroup>
      ) : lineDescription(line, t)),
    },
    { field: 'quantity', name: t('price_list.revenue.quantity'), align: 'right', render: (value, line) => quantityText(value, line.unit, t) },
    { field: 'unit_price', name: t('price_list.revenue.unit_price'), align: 'right', render: (value, line) => unitPriceText(value, line.unit, t) },
    { field: 'amount', name: t('price_list.revenue.amount'), align: 'right', render: (value) => amountText(value) },
  ]
  return (
    <>
      <EuiSpacer size="m" />
      <EuiTitle size="xxs"><h4>{t('price_list.revenue.title')}</h4></EuiTitle>
      <EuiBasicTable
        compressed
        tableCaption={t('price_list.revenue.title')}
        items={lines}
        columns={columns}
        rowProps={(line) => ({ 'data-test-subj': 'revenue-partita-line', 'data-kind': line.kind ?? '' })}
        data-test-subj="revenue-partita-lines"
      />
    </>
  )
}
