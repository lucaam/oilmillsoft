import { useTranslation } from 'react-i18next'
import { Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { IconEye, IconListSearch } from '@tabler/icons-react'
import { formatDate, formatPercent } from '../../lib/format'
import { StatusBadge } from '../../ui'
import { ChecksHealth } from './SianChecks'
import ServerTable from './ServerTable'
import { DUE_TONES, STATUS_TONES, codeLabel, documentLabel, kgText, litersText, placeLabel, subjectLabel } from './sianApi'

const PAGE_SIZES = [25, 50, 100]

// The badge of a line's state, with what it means for the review (needs_review, a revision, a
// manual entry, a cancellation by discard or because the fact is gone).
export function StatusBadges({ line }) {
  const { t } = useTranslation()
  return (
    <Group gap={4} wrap="wrap">
      <StatusBadge tone={STATUS_TONES[line.status] ?? 'neutral'} data-test-subj={`sian-status-${line.id}`} data-status={line.status}>
        {t(`sian.statuses.${line.status}`, { defaultValue: line.status })}
      </StatusBadge>
      {line.needs_review && (
        <StatusBadge tone="warning" leftSection={<IconEye size={12} />} data-test-subj={`sian-needs-review-${line.id}`}>{t('sian.needs_review')}</StatusBadge>
      )}
      {line.revision > 0 && (
        <StatusBadge tone="secondary" data-test-subj={`sian-revision-${line.id}`}>
          {t(line.action === 'cancel' ? 'sian.revision_cancel' : 'sian.revision_badge', { revision: line.revision })}
        </StatusBadge>
      )}
      {line.manual_entry && <StatusBadge variant="outline">{t('sian.manual_badge')}</StatusBadge>}
      {line.cancel_kind && <StatusBadge variant="outline">{t(`sian.cancel_kinds.${line.cancel_kind}`)}</StatusBadge>}
    </Group>
  )
}

// The deadline of a line (`sian-due-badge`, data-due-state): danger when overdue (or uploaded
// late), warning within the warning days, plain otherwise; "—" for a line with no deadline.
export function DueBadge({ line }) {
  const { t } = useTranslation()
  if (!line?.due_date || line.due_state === 'none') return <span data-test-subj="sian-due-badge" data-due-state="none">—</span>
  const badge = (
    <StatusBadge tone={DUE_TONES[line.due_state] ?? 'neutral'} variant={line.due_state === 'ok' ? 'outline' : 'light'}
      data-due-state={line.due_state} data-test-subj="sian-due-badge">
      {formatDate(line.due_date)}
    </StatusBadge>
  )
  // an exported line is due (soon or overdue) until its file is uploaded
  const state = line.status === 'exported' && ['soon', 'overdue'].includes(line.due_state) ? `${line.due_state}_exported` : line.due_state
  const help = t(`sian.due_states.${state}`, { defaultValue: '' })
  // the tooltip needs an element that takes its ref: StatusBadge does not
  return help ? <Tooltip label={help} multiline maw={280}><span tabIndex={0}>{badge}</span></Tooltip> : badge
}

// «misurato ≠ registrato» (`sian-measured-<id>`): the oil registered differs from the oil measured
// at the completion beyond the tolerance of the SIAN rules; the values in its tooltip.
export function MeasuredBadge({ line }) {
  const { t } = useTranslation()
  const measured = line?.measured
  if (!measured?.beyond_tolerance) return null
  const help = t('sian.measured.help', {
    measured: kgText(measured.oil_kg), registered: kgText(line.oil_kg), deviation: kgText(measured.deviation_kg),
    percent: formatPercent(measured.deviation_percent, 2), tolerance: formatPercent(measured.tolerance_percent, 2),
  })
  return (
    <Tooltip label={help} multiline maw={280}>
      <StatusBadge tone="warning" tabIndex={0} data-test-subj={`sian-measured-${line.id}`}>{t('sian.measured.badge')}</StatusBadge>
    </Tooltip>
  )
}

// The lines of the registry (`sian-operations-table`, rows `sian-op-row-<id>`), paginated and
// ordered on the server: controlled page, page size and order (a reload after an event keeps
// them), controlled selection by id (`selectedIds`, only the lines `selectable` says) for the
// bulk actions, "Apri" (`sian-op-open`) opening the line's flyout.
export default function SianOperationsTable({
  items, total, loading, page, pageSize, onPage, sort, onSort, selectable, selectedIds, onSelect, onOpen, showChecks = true,
  showOutcome = false, noItemsMessage,
}) {
  const { t } = useTranslation()

  const columns = [
    { field: 'due_date', name: t('sian.columns.due'), sortable: true, width: '8.5rem', render: (_value, line) => <DueBadge line={line} /> },
    { field: 'operation_date', name: t('sian.columns.date'), sortable: true, width: '7.5rem', render: (day) => formatDate(day) },
    {
      field: 'code', name: t('sian.columns.code'),
      render: (_code, line) => (
        <Tooltip label={line.code?.description || t('sian.needs_code_hint')} multiline maw={320}>
          <Text component="strong" fw={700} size="sm" tabIndex={0} data-test-subj={`sian-code-${line.id}`}>{codeLabel(line)}</Text>
        </Tooltip>
      ),
    },
    { field: 'customer', name: t('sian.columns.subject'), render: (_customer, line) => subjectLabel(line, t) },
    { field: 'tank', name: t('sian.columns.place'), render: (_tank, line) => placeLabel(line) },
    { field: 'olives_kg', name: t('sian.columns.olives'), align: 'right', render: (value) => kgText(value) },
    // a pomace line has its kg in pomace_kg, never oil
    {
      field: 'oil_kg', name: t('sian.columns.oil'), align: 'right',
      render: (value, line) => {
        const oil = <span data-test-subj={`sian-oil-${line.id}`}>{line.is_pomace ? `${kgText(line.pomace_kg)} ${t('sian.columns.pomace')}` : kgText(value)}</span>
        if (!line.measured?.beyond_tolerance) return oil
        return <Stack gap={2} align="flex-end">{oil}<MeasuredBadge line={line} /></Stack>
      },
    },
    { field: 'oil_liters', name: t('sian.columns.liters'), align: 'right', render: (value) => litersText(value) },
    { field: 'document_type', name: t('sian.columns.document'), render: (_value, line) => documentLabel(line, t) },
    { field: 'status', name: t('sian.columns.status'), render: (_status, line) => <StatusBadges line={line} /> },
    ...(showChecks ? [{ field: 'checks_summary', name: t('sian.columns.checks'), render: (_summary, line) => <ChecksHealth line={line} /> }] : []),
    ...(showOutcome ? [{
      field: 'sian_operation_number', name: t('sian.columns.sian_number'),
      render: (number, line) => (
        <Stack gap={0}>
          <span data-test-subj={`sian-number-${line.id}`}>{number || '—'}</span>
          {line.outcome_message && <Text size="xs" c="dimmed">{line.outcome_message}</Text>}
        </Stack>
      ),
    }] : []),
    {
      name: t('sian.columns.actions'), width: '6rem',
      render: (line) => (
        <Button variant="subtle" size="xs" leftSection={<IconListSearch size={14} />} onClick={() => onOpen(line)} data-test-subj="sian-op-open">{t('sian.open')}</Button>
      ),
    },
  ]

  return (
    <ServerTable
      caption={t('sian.table_caption')}
      items={items}
      total={total}
      columns={columns}
      loading={loading}
      page={page}
      pageSize={pageSize}
      pageSizes={PAGE_SIZES}
      onPage={(index, size) => onPage(size !== pageSize ? 0 : index, size)}
      sort={sort}
      onSort={onSort}
      selection={onSelect ? {
        selected: selectedIds,
        onChange: onSelect,
        selectable: (line) => (selectable ? selectable(line) : true),
        notSelectable: t('sian.not_selectable'),
      } : null}
      rowProps={(line) => ({ 'data-test-subj': `sian-op-row-${line.id}` })}
      noItemsMessage={noItemsMessage}
      data-test-subj="sian-operations-table"
    />
  )
}
