import { useTranslation } from 'react-i18next'
import { Group, Stack, Text, Tooltip } from '@mantine/core'
import { IconAlertTriangle, IconCircleCheck, IconClock, IconClockExclamation, IconEye, IconListSearch } from '@tabler/icons-react'
import useLayoutMode from '../../hooks/useLayoutMode'
import { formatDate, formatPercent } from '../../lib/format'
import { DataTable, StatusBadge } from '../../ui'
import { ChecksHealth } from './SianChecks'
import {
  DUE_TONES, STATUS_TONES, codeLabel, documentLabel, kgText, litersText, manualPendingText, placeLabel, subjectLabel, tanksLabel,
} from './sianApi'
import classes from './SianOperationsTable.module.css'

// The badge of a line's state, with what it means for the review (needs_review, a revision, a
// manual entry, one waiting for a second user with its number and day, a cancellation by discard
// or because the fact is gone).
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
        <StatusBadge tone="neutral" data-test-subj={`sian-revision-${line.id}`}>
          {t(line.action === 'cancel' ? 'sian.revision_cancel' : 'sian.revision_badge', { revision: line.revision })}
        </StatusBadge>
      )}
      {line.manual_entry && <StatusBadge variant="outline">{t('sian.manual_badge')}</StatusBadge>}
      {line.manual_pending && (
        <Tooltip label={t('sian.manual_pending.help', { user: line.confirmed_by ?? '—' })} multiline maw={280}>
          <StatusBadge tone="warning" variant="outline" tabIndex={0} data-test-subj={`sian-manual-pending-${line.id}`}>
            {t('sian.manual_pending.badge', { entry: manualPendingText(t, line.manual_pending) })}
          </StatusBadge>
        </Tooltip>
      )}
      {line.cancel_kind && <StatusBadge variant="outline">{t(`sian.cancel_kinds.${line.cancel_kind}`)}</StatusBadge>}
    </Group>
  )
}

const DUE_ICONS = { overdue: IconAlertTriangle, soon: IconClock, ok: IconCircleCheck, late: IconClockExclamation }

// The deadline of a line (`sian-due-badge`, data-due-state): danger when overdue (or uploaded
// late), warning within the warning days, plain otherwise, each with its icon and its word before
// the date; "—" for a line with no deadline.
export function DueBadge({ line }) {
  const { t } = useTranslation()
  if (!line?.due_date || line.due_state === 'none') return <span data-test-subj="sian-due-badge" data-due-state="none">—</span>
  const Icon = DUE_ICONS[line.due_state]
  const date = formatDate(line.due_date)
  const badge = (
    <StatusBadge tone={DUE_TONES[line.due_state] ?? 'neutral'} variant={line.due_state === 'ok' ? 'outline' : 'light'}
      leftSection={Icon ? <Icon size={12} aria-hidden /> : undefined} data-due-state={line.due_state} data-test-subj="sian-due-badge">
      {t(`sian.due_badge.${line.due_state}`, { date, defaultValue: date })}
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
// bulk actions, "Apri" (`sian-op-open`) opening the line's flyout. The columns read least start
// hidden, the column chooser of `tableId` shows them: olives (only on a milling's lines), litres,
// document and, outside the outcome view (`outcomeView`, ordered by date), the date of the fact
// (the deadline orders the other tabs) and the SIAN number. Subject, place, state and SIAN number
// wrap at their width rather than widen the table. A card on the phone is titled by the subject,
// with the code as a badge, and is itself "Apri": a tap or Enter anywhere on it opens the line.
export default function SianOperationsTable({
  tableId, items, total, loading, page, pageSize, onPage, sort, onSort, selectable, selectedIds, onSelect, onOpen, showChecks = true,
  showOutcome = false, outcomeView = false, noItemsMessage,
}) {
  const { t } = useTranslation()
  const { cards } = useLayoutMode()
  const open = { name: t('sian.open'), icon: IconListSearch, onClick: (line) => onOpen(line), 'data-test-subj': 'sian-op-open' }

  const columns = [
    { field: 'due_date', name: t('sian.columns.due'), sortable: true, width: '11rem', render: (_value, line) => <DueBadge line={line} /> },
    { field: 'operation_date', name: t('sian.columns.date'), sortable: true, width: '6rem', defaultHidden: !outcomeView, render: (day) => formatDate(day) },
    {
      field: 'code', name: t('sian.columns.code'), hideable: false, mobileOptions: { header: false },
      render: (_code, line) => (
        <Tooltip label={line.code?.description || t('sian.needs_code_hint')} multiline maw={320}>
          {cards
            ? <StatusBadge variant="outline" tabIndex={0} data-test-subj={`sian-code-${line.id}`}>{codeLabel(line)}</StatusBadge>
            : <Text component="strong" fw={700} size="sm" tabIndex={0} data-test-subj={`sian-code-${line.id}`}>{codeLabel(line)}</Text>}
        </Tooltip>
      ),
    },
    { field: 'customer', name: t('sian.columns.subject'), width: '10rem', mobileOptions: { enlarge: true }, render: (_customer, line) => subjectLabel(line, t) },
    {
      field: 'tank', name: t('sian.columns.place'), width: '9rem',
      render: (_tank, line) => (line.lot?.lot_code ? (
        <span>
          {tanksLabel(line) && `${tanksLabel(line)} · `}
          <span className={classes.code} data-test-subj={`sian-op-lot-${line.id}`}>{line.lot.lot_code}</span>
        </span>
      ) : placeLabel(line)),
    },
    { field: 'olives_kg', name: t('sian.columns.olives'), align: 'right', defaultHidden: true, render: (value) => kgText(value) },
    // a pomace line has its kg in pomace_kg, never oil
    {
      field: 'oil_kg', name: t('sian.columns.oil'), align: 'right',
      render: (value, line) => {
        const oil = <span data-test-subj={`sian-oil-${line.id}`}>{line.is_pomace ? `${kgText(line.pomace_kg)} ${t('sian.columns.pomace')}` : kgText(value)}</span>
        if (!line.measured?.beyond_tolerance) return oil
        return <Stack gap={2} align="flex-end">{oil}<MeasuredBadge line={line} /></Stack>
      },
    },
    { field: 'oil_liters', name: t('sian.columns.liters'), align: 'right', defaultHidden: true, render: (value) => litersText(value) },
    { field: 'document_type', name: t('sian.columns.document'), defaultHidden: true, render: (_value, line) => documentLabel(line, t) },
    {
      field: 'status', name: t('sian.columns.status'), width: '9rem', hideable: false, mobileOptions: { header: false },
      render: (_status, line) => <StatusBadges line={line} />,
    },
    ...(showChecks ? [{
      field: 'checks_summary', name: t('sian.columns.checks'), mobileOptions: { header: false }, render: (_summary, line) => <ChecksHealth line={line} />,
    }] : []),
    ...(showOutcome ? [{
      field: 'sian_operation_number', name: t('sian.columns.sian_number'), width: '12rem', defaultHidden: !outcomeView,
      render: (number, line) => (
        <Stack gap={0}>
          <span data-test-subj={`sian-number-${line.id}`}>{number || '—'}</span>
          {line.outcome_message && <Text size="xs" c="dimmed">{line.outcome_message}</Text>}
        </Stack>
      ),
    }] : []),
  ]

  return (
    <DataTable
      tableId={tableId}
      caption={t('sian.table_caption')}
      items={items}
      columns={columns}
      loading={loading}
      searchable={false}
      pagination={{ total, pageIndex: page, pageSize, onChange: (next) => onPage(next.pageIndex, next.pageSize) }}
      sort={sort}
      onSortChange={onSort}
      selection={onSelect ? {
        selected: selectedIds,
        onChange: onSelect,
        isSelectable: (line) => (selectable ? selectable(line) : true),
        notSelectableLabel: t('sian.not_selectable'),
      } : undefined}
      cards={cards}
      primaryAction={cards ? undefined : () => open}
      cardAction={open}
      rowProps={(line) => ({ 'data-test-subj': `sian-op-row-${line.id}` })}
      noItemsMessage={noItemsMessage}
      data-test-subj="sian-operations-table"
    />
  )
}
