import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButtonEmpty,
  EuiFlexGroup,
  EuiFlexItem,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ChecksHealth } from './SianChecks'
import { DUE_COLORS, STATUS_COLORS, codeLabel, documentLabel, kgText, litersText, placeLabel, subjectLabel } from './sianApi'

const PAGE_SIZES = [25, 50, 100]
const placeholderOrValue = (value) => value || '—'
// the columns the server orders by (?ordering=)
const SORTABLE = new Set(['due_date', 'operation_date'])

// The badge of a line's state, with what it means for the review (needs_review, a revision, a
// manual entry, a cancellation by discard or because the fact is gone).
export function StatusBadges({ line }) {
  const { t } = useTranslation()
  return (
    <EuiFlexGroup gutterSize="xs" wrap responsive={false} alignItems="center">
      <EuiFlexItem grow={false}>
        <EuiBadge color={STATUS_COLORS[line.status] ?? 'default'} data-test-subj={`sian-status-${line.id}`} data-status={line.status}>
          {t(`sian.statuses.${line.status}`, { defaultValue: line.status })}
        </EuiBadge>
      </EuiFlexItem>
      {line.needs_review && (
        <EuiFlexItem grow={false}><EuiBadge color="warning" iconType="eye" data-test-subj={`sian-needs-review-${line.id}`}>{t('sian.needs_review')}</EuiBadge></EuiFlexItem>
      )}
      {line.revision > 0 && (
        <EuiFlexItem grow={false}>
          <EuiBadge color="accent" data-test-subj={`sian-revision-${line.id}`}>
            {t(line.action === 'cancel' ? 'sian.revision_cancel' : 'sian.revision_badge', { revision: line.revision })}
          </EuiBadge>
        </EuiFlexItem>
      )}
      {line.manual_entry && <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('sian.manual_badge')}</EuiBadge></EuiFlexItem>}
      {line.cancel_kind && (
        <EuiFlexItem grow={false}><EuiBadge color="hollow">{t(`sian.cancel_kinds.${line.cancel_kind}`)}</EuiBadge></EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}

// The deadline of a line (`sian-due-badge`, data-due-state): danger when overdue (or uploaded
// late), warning within the warning days, plain otherwise; "—" for a line with no deadline.
export function DueBadge({ line }) {
  const { t } = useTranslation()
  if (!line?.due_date || line.due_state === 'none') return <span data-test-subj="sian-due-badge" data-due-state="none">—</span>
  return (
    <EuiToolTip content={t(`sian.due_states.${line.due_state}`, { defaultValue: '' })}>
      <EuiBadge tabIndex={0} color={DUE_COLORS[line.due_state] ?? 'hollow'} data-due-state={line.due_state} data-test-subj="sian-due-badge">
        {line.due_date}
      </EuiBadge>
    </EuiToolTip>
  )
}

// The lines of the registry (`sian-operations-table`, rows `sian-op-row-<id>`), paginated and
// ordered on the server: controlled page and page size (a reload after an event keeps them),
// controlled selection by id (`selectedIds`, only the lines `selectable` says) for the bulk
// actions, "Apri" (`sian-op-open`) opening the line's flyout.
// Props: { items, total, loading, page, pageSize, onPage(index, size), sort, onSort(field, direction),
//          selectable?(line), selectedIds?, onSelect?(ids), onOpen(line), showChecks?, showOutcome?,
//          noItemsMessage }
export default function SianOperationsTable({
  items, total, loading, page, pageSize, onPage, sort, onSort, selectable, selectedIds, onSelect, onOpen, showChecks = true,
  showOutcome = false, noItemsMessage,
}) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const selected = useMemo(() => (selectedIds ? items.filter((line) => selectedIds.has(line.id)) : []), [items, selectedIds])

  const columns = [
    {
      field: 'due_date', name: t('sian.columns.due'), sortable: true, width: '8.5rem',
      render: (_value, line) => <DueBadge line={line} />,
    },
    { field: 'operation_date', name: t('sian.columns.date'), sortable: true, width: '7.5rem' },
    {
      field: 'code', name: t('sian.columns.code'),
      render: (_code, line) => (
        <EuiToolTip content={line.code?.description || t('sian.needs_code_hint')}>
          <strong tabIndex={0} data-test-subj={`sian-code-${line.id}`}>{codeLabel(line)}</strong>
        </EuiToolTip>
      ),
    },
    { field: 'customer', name: t('sian.columns.subject'), render: (_customer, line) => subjectLabel(line, t) },
    { field: 'tank', name: t('sian.columns.place'), render: (_tank, line) => placeLabel(line) },
    { field: 'olives_kg', name: t('sian.columns.olives'), align: 'right', render: (value) => kgText(value) },
    // wave G (WG-S): a pomace line (G*/TG*) has its kg in pomace_kg, never oil
    { field: 'oil_kg', name: t('sian.columns.oil'), align: 'right', render: (value, line) => <span data-test-subj={`sian-oil-${line.id}`}>{line.is_pomace ? `${kgText(line.pomace_kg)} ${t('sian.columns.pomace')}` : kgText(value)}</span> },
    { field: 'oil_liters', name: t('sian.columns.liters'), align: 'right', render: (value) => litersText(value) },
    { field: 'document_type', name: t('sian.columns.document'), render: (_value, line) => documentLabel(line, t) },
    { field: 'status', name: t('sian.columns.status'), render: (_status, line) => <StatusBadges line={line} /> },
    ...(showChecks ? [{ field: 'checks_summary', name: t('sian.columns.checks'), render: (_summary, line) => <ChecksHealth line={line} /> }] : []),
    ...(showOutcome ? [{
      field: 'sian_operation_number', name: t('sian.columns.sian_number'),
      render: (number, line) => (
        <EuiFlexGroup direction="column" gutterSize="none" responsive={false}>
          <EuiFlexItem><span data-test-subj={`sian-number-${line.id}`}>{placeholderOrValue(number)}</span></EuiFlexItem>
          {line.outcome_message && <EuiFlexItem><EuiText size="xs" color="subdued">{line.outcome_message}</EuiText></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    }] : []),
    {
      name: t('sian.columns.actions'), width: '6rem',
      render: (line) => (
        <EuiButtonEmpty size="xs" iconType="inspect" css={target} onClick={() => onOpen(line)} data-test-subj="sian-op-open">{t('sian.open')}</EuiButtonEmpty>
      ),
    },
  ]

  const selection = onSelect ? {
    selectable: (line) => (selectable ? selectable(line) : true),
    selectableMessage: (allowed) => (allowed ? '' : t('sian.not_selectable')),
    selected,
    onSelectionChange: (rows) => onSelect(new Set(rows.map((line) => line.id))),
  } : undefined

  return (
    <EuiBasicTable
      tableCaption={t('sian.table_caption')}
      items={items}
      itemId="id"
      columns={columns}
      loading={loading}
      selection={selection}
      rowProps={(line) => ({ 'data-test-subj': `sian-op-row-${line.id}` })}
      pagination={{ pageIndex: page, pageSize, totalItemCount: total, pageSizeOptions: PAGE_SIZES, showPerPageOptions: true }}
      sorting={sort ? { sort } : undefined}
      onChange={({ page: next, sort: nextSort }) => {
        if (next && (next.index !== page || next.size !== pageSize)) onPage(next.size !== pageSize ? 0 : next.index, next.size)
        if (nextSort && SORTABLE.has(nextSort.field) && (nextSort.field !== sort?.field || nextSort.direction !== sort?.direction)) onSort(nextSort.field, nextSort.direction)
      }}
      noItemsMessage={noItemsMessage}
      data-test-subj="sian-operations-table"
    />
  )
}
