import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Group, List, Paper, Stack, Text, Tooltip } from '@mantine/core'
import { IconCheck, IconFlask, IconInfoCircle, IconListNumbers, IconPencil } from '@tabler/icons-react'
import { StatusBadge } from '../../ui'
import { formatDate, formatNumber } from '../../lib/format'
import { HEALTH_TONES, failedChecks, kgText, litersText } from './sianApi'

// The checks of a SIAN line: a block keeps the line from the confirmation, a warning is confirmed
// only once acknowledged. The details come from the backend (ids, kg, dates only).

// The details of a failed check, as a sentence (or '' when there is nothing to add).
export function checkDetail(t, result) {
  const category = (code) => t(`sian.categories.${code}`, { defaultValue: code ?? '—' })
  switch (result?.code) {
    case 'stock_non_negative':
      // a lot's packaged oil is counted in litres
      if (result.available_liters != null) {
        return t('sian.check_details.lot_stock', { available: litersText(result.available_liters), required: litersText(result.required_liters) })
      }
      return result.available_kg != null ? t('sian.check_details.stock', { available: kgText(result.available_kg), required: kgText(result.required_kg) }) : ''
    case 'olive_stock_non_negative':
      return result.available_kg != null
        ? t('sian.check_details.olive_stock', { available: kgText(result.available_kg), required: kgText(result.required_kg), day: formatDate(result.day) })
        : ''
    case 'deadline':
      return result.days_late ? t('sian.check_details.deadline', { count: result.days_late, date: formatDate(result.due_date) }) : ''
    case 'code_valid':
      if (result.needs_code) return result.suggested_code ? t('sian.check_details.suggested_code', { code: result.suggested_code }) : t('sian.check_details.needs_code')
      // a code the DOP/IGP oil cannot use (guida SIAN v6 §11.2)
      if (result.dop_forbidden) return t('sian.check_details.dop_forbidden', { code: result.operation_code ?? '' })
      return result.operation_code ? t('sian.check_details.code_validity', { code: result.operation_code, from: formatDate(result.valid_from), to: formatDate(result.valid_to) }) : ''
    case 'tank_code':
      return (result.missing || []).map((item) => t(`sian.check_details.tank_missing.${item}`, { defaultValue: item })).join(' · ')
    case 'subject_code':
      return result.has_cuaa === false ? t('sian.check_details.no_cuaa') : ''
    case 'density_range':
      return result.density ? t('sian.check_details.density', { density: formatNumber(result.density, { minimumFractionDigits: 4, maximumFractionDigits: 4 }) }) : ''
    case 'tl_t9_balance':
      return result.tl_liters != null ? t('sian.check_details.tl_t9', { tl: litersText(result.tl_liters), t9: litersText(result.t9_liters) }) : ''
    case 'older_drafts_pending':
    case 'chronological_order':
      return result.count ? t('sian.check_details.count', { count: result.count }) : ''
    case 'category_consistent':
      return [
        ...(result.problems || []).map((problem) => t(`sian.check_details.category.${problem}`, { defaultValue: problem })),
        // the start and the end of a change of category (T10/O0 from "in attesa", T11/O1)
        result.category_end ? t('sian.check_details.category_change', { from: category(result.category), to: category(result.category_end) }) : '',
        result.expected?.length ? t('sian.check_details.category_expected', { categories: result.expected.map(category).join(', ') }) : '',
      ].filter(Boolean).join(' · ')
    case 'origin_required': {
      if (!result.problem) return ''
      const problem = t(`sian.check_details.origin.${result.problem}`, { defaultValue: result.problem })
      const code = result.at_end ? result.origin_code_end : result.origin_code
      return [
        result.at_end ? t('sian.check_details.origin_at_end', { problem }) : problem,
        code ? t('sian.check_details.origin_code', { code }) : '',
      ].filter(Boolean).join(' · ')
    }
    case 'dop_fields_required':
      return (result.missing || []).length > 0
        ? t('sian.check_details.dop_missing', { fields: result.missing.map((name) => t(`sian.fields.dop.${name}`, { defaultValue: name })).join(', ') })
        : ''
    case 'original_registered':
      return result.original_id
        ? t('sian.check_details.original', { id: result.original_id, status: t(`sian.statuses.${result.original_status}`, { defaultValue: result.original_status ?? '—' }) })
        : t('sian.check_details.original_missing')
    case 'campaign_from_date':
      return result.expected ? t('sian.check_details.campaign', { campaign: result.campaign, expected: result.expected }) : ''
    case 'operation_in_future':
      return result.operation_date ? t('sian.check_details.operation_in_future', { date: formatDate(result.operation_date) }) : ''
    case 'document_required':
      // the molenda's T6 with the placeholder of the purchase invoice in its notes
      if (result.invoice_reference_missing) return t('sian.check_details.invoice_reference_missing')
      return result.document_type === 'see_notes' ? t('sian.check_details.see_notes') : ''
    case 'fascicolo':
      return result.threshold_missing ? t('sian.check_details.fascicolo_threshold') : ''
    case 'pending_correction':
      return t('sian.check_details.pending_correction')
    default:
      return ''
  }
}

export const checkLabel = (t, code) => t(`sian.checks.${code}`, { defaultValue: code })

// The queue, where the partita's card approves or cancels its oil correction (a literal path, as
// the registry's in SianDeadlinesPanel).
export const QUEUE_PATH = '/queue'

// "Apri la coda" (`sian-open-queue`) beside a failed pending_correction.
export function OpenQueueButton({ onClick }) {
  const { t } = useTranslation()
  return (
    <Button variant="subtle" size="xs" mt={4} leftSection={<IconListNumbers size={14} />} onClick={onClick} data-test-subj="sian-open-queue">
      {t('sian.actions.open_queue')}
    </Button>
  )
}

// What a check verifies, in a tooltip beside its label (the regulatory detail is in the manual).
export function CheckInfo({ code }) {
  const { t } = useTranslation()
  const help = t(`sian.check_help.${code}`, { defaultValue: '' })
  if (!help) return null
  return (
    <Tooltip label={help} multiline maw={320} withArrow>
      <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('sian.check_info')} data-test-subj={`sian-check-info-${code}`}>
        <IconInfoCircle size={16} />
      </ActionIcon>
    </Tooltip>
  )
}

// The state of the checks of a line in a table cell, with the failed checks in its tooltip
// (`sian-checks-<id>`, `data-state` block | warn | ok | unchecked).
export function ChecksHealth({ line }) {
  const { t } = useTranslation()
  const summary = line?.checks_summary ?? { state: 'unchecked', blocks: 0, warnings: 0 }
  const failed = failedChecks(line?.check_results)
  const text = summary.state === 'block'
    ? t('sian.checks_state.block', { count: summary.blocks })
    : summary.state === 'warn' ? t('sian.checks_state.warn', { count: summary.warnings }) : t(`sian.checks_state.${summary.state}`)
  const health = (
    <StatusBadge tone={HEALTH_TONES[summary.state] ?? 'neutral'} variant="dot" data-state={summary.state} data-test-subj={`sian-checks-${line.id}`}>
      {text}
    </StatusBadge>
  )
  if (failed.length === 0) return health
  return (
    <Tooltip position="left" multiline maw={320}
      label={<List size="xs">{failed.map((result) => <List.Item key={result.code}>{checkLabel(t, result.code)}</List.Item>)}</List>}>
      <span tabIndex={0}>{health}</span>
    </Tooltip>
  )
}

// The checks of a line in its flyout (`sian-op-checks`, one `sian-op-check-<code>` each): the
// failed ones first with what they verify, the backend's message and details, the action that
// fixes them (`onAction(name, result)`: 'subject_code', 'suggested_code', 'tank'); the passed
// ones in a short list. `canFix` says which actions the user may take.
export function ChecksList({ results, onAction, canFix = {} }) {
  const { t, i18n } = useTranslation()
  const failed = failedChecks(results)
  const passed = (results || []).filter((result) => result?.passed)
  if (!results || results.length === 0) {
    return <Text size="sm" c="dimmed" data-test-subj="sian-op-checks-none">{t('sian.flyout.checks_none')}</Text>
  }
  return (
    <Stack gap="xs" data-test-subj="sian-op-checks">
      {failed.map((result) => {
        const detail = checkDetail(t, result)
        const block = result.severity === 'block'
        // the backend's message is Italian: an Italian user reads it, anyone else the translation
        const message = i18n.language?.startsWith('it') && result.message ? result.message : ''
        return (
          <Paper key={result.code} withBorder p="sm" bg={block ? 'var(--mantine-color-red-light)' : 'var(--mantine-color-yellow-light)'}
            data-test-subj={`sian-op-check-${result.code}`} data-severity={result.severity}>
            <Group gap="xs" wrap="wrap">
              <StatusBadge tone={block ? 'danger' : 'warning'}>{t(`sian.severity.${result.severity}`)}</StatusBadge>
              <Text size="sm" fw={600}>{checkLabel(t, result.code)}</Text>
              <CheckInfo code={result.code} />
            </Group>
            <Stack gap={2} mt={4}>
              {message && <Text size="xs">{message}</Text>}
              {detail && <Text size="xs" data-test-subj={`sian-op-check-${result.code}-detail`}>{detail}</Text>}
            </Stack>
            {result.code === 'subject_code' && canFix.subjectCode && (
              <Button variant="subtle" size="xs" mt={4} leftSection={<IconPencil size={14} />} onClick={() => onAction?.('subject_code', result)} data-test-subj="sian-set-subject-code">
                {t('sian.actions.set_subject_code')}
              </Button>
            )}
            {result.code === 'code_valid' && result.suggested_code && canFix.code && (
              <Button variant="subtle" size="xs" mt={4} leftSection={<IconCheck size={14} />} onClick={() => onAction?.('suggested_code', result)} data-test-subj="sian-use-suggested-code">
                {t('sian.actions.use_suggested_code', { code: result.suggested_code })}
              </Button>
            )}
            {result.code === 'tank_code' && (
              <Button variant="subtle" size="xs" mt={4} leftSection={<IconFlask size={14} />} onClick={() => onAction?.('tank', result)} data-test-subj="sian-open-tanks">
                {t('sian.actions.open_tanks')}
              </Button>
            )}
            {result.code === 'pending_correction' && <OpenQueueButton onClick={() => onAction?.('queue', result)} />}
          </Paper>
        )
      })}
      {passed.length > 0 && (
        <>
          <Text size="xs" c="dimmed" mt="xs">{t('sian.flyout.checks_passed', { count: passed.length })}</Text>
          <List size="xs" spacing={2} icon={<IconCheck size={12} />} data-test-subj="sian-op-checks-passed">
            {passed.map((result) => <List.Item key={result.code}>{checkLabel(t, result.code)}</List.Item>)}
          </List>
        </>
      )}
    </Stack>
  )
}
