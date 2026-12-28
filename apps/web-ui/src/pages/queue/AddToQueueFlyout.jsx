import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Paper, Stack, Tabs, Text, TextInput } from '@mantine/core'
import { IconCirclePlus, IconPlus } from '@tabler/icons-react'
import { CustomerPicker, EmptyState, ErrorAlert, FormDrawer, StatusBadge } from '../../ui'
import { formatDateTime, formatKg } from '../../lib/format'
import QueueProvenanceBadges from '../../features/provenance/QueueProvenanceBadges'
import { decimalText, isDecimalText, suggestionKey } from './queueModel'

// kilos as the API takes them: up to 8 digits and 2 decimals, more than zero
const KG_PATTERN = /^\d{1,8}(\.\d{1,2})?$/

// "Aggiungi partita": every suggestion of the server in FIFO order, each with its own "Accoda",
// and the manual entry. Errors stay in the panel, next to what caused them.
export default function AddToQueueFlyout({
  suggestions,
  suggestionsError,
  loading = false,
  busyKey = null,
  suggestionErrors = {},
  manualBusy = false,
  manualError = null,
  onEnqueueSuggestion,
  onEnqueueManual,
  onRetry,
  onClose,
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState('suggestions')
  const [customerId, setCustomerId] = useState('')
  const [kg, setKg] = useState('')
  const [formError, setFormError] = useState(null)
  const [kgError, setKgError] = useState(null)

  const submitManual = async (event) => {
    event.preventDefault()
    if (manualBusy) return
    if (!customerId) {
      setFormError(t('queue.select_customer'))
      return
    }
    setFormError(null)
    // as CompleteDialog: an empty or unreadable quantity is never sent as 0 kg
    const value = decimalText(kg)
    if (value === '') {
      setKgError(t('queue.board.kg_required'))
      return
    }
    if (!isDecimalText(value) || !KG_PATTERN.test(value) || Number(value) <= 0) {
      setKgError(t('queue.board.kg_invalid'))
      return
    }
    setKgError(null)
    const done = await onEnqueueManual?.({ customerId: Number(customerId), kg: value })
    if (done) {
      setCustomerId('')
      setKg('')
    }
  }

  let suggestionsBody
  if (suggestionsError && suggestions.length === 0) {
    suggestionsBody = (
      <ErrorAlert error={t('queue.board.suggestions_failed')} data-test-subj="queue-suggestions-error">
        <Button mt="xs" variant="default" onClick={onRetry} data-test-subj="queue-suggestions-retry">{t('queue.board.retry')}</Button>
      </ErrorAlert>
    )
  } else if (suggestions.length === 0) {
    suggestionsBody = <EmptyState compact title={t('queue.board.suggestions_empty')} data-test-subj="queue-suggestions-empty" />
  } else {
    suggestionsBody = (
      <Stack gap="xs">
        {suggestions.map((suggestion) => {
          const key = suggestionKey(suggestion)
          const name = suggestion.full_name || suggestion.masked || ''
          const error = suggestionErrors[key]
          return (
            <Paper key={key} withBorder p="xs" data-test-subj="queue-suggestion-card">
              <Stack gap="xs">
                <Group gap="sm" align="center" wrap="wrap">
                  <Box miw={0} flex={1}>
                    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                      <strong>{suggestion.customer_number}</strong>{name ? ` - ${name}` : ''}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {t('queue.board.suggestion_details', { count: suggestion.weighings_count ?? 0, kg: formatKg(suggestion.total_kg) })}
                    </Text>
                    <Group gap={4} wrap="wrap">
                      {suggestion.due_date && (
                        <StatusBadge tone={suggestion.is_overdue ? 'danger' : 'neutral'} variant={suggestion.is_overdue ? 'light' : 'outline'} data-test-subj="queue-suggestion-due">
                          {suggestion.is_overdue
                            ? t('queue.board.suggestion_overdue', { date: formatDateTime(suggestion.due_date, { dateStyle: 'short' }) })
                            : t('queue.board.suggestion_due', { date: formatDateTime(suggestion.due_date, { dateStyle: 'short' }) })}
                        </StatusBadge>
                      )}
                      <QueueProvenanceBadges provenance={suggestion.group} />
                    </Group>
                  </Box>
                  <Button
                    leftSection={<IconCirclePlus size={18} />}
                    data-test-subj="queue-suggestion-enqueue"
                    loading={busyKey === key}
                    disabled={Boolean(busyKey)}
                    onClick={() => onEnqueueSuggestion?.(suggestion)}
                  >
                    {t('queue.board.enqueue')}
                  </Button>
                </Group>
                <ErrorAlert error={error} data-test-subj="queue-suggestion-error" />
              </Stack>
            </Paper>
          )
        })}
      </Stack>
    )
  }

  return (
    <FormDrawer title={t('queue.board.add_title')} onClose={onClose} data-test-subj="queue-add-flyout">
      <Tabs value={tab} onChange={(value) => value && setTab(value)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="suggestions" data-test-subj="queue-add-tab-suggestions">{t('queue.board.tab_suggestions', { count: suggestions.length })}</Tabs.Tab>
          <Tabs.Tab value="manual" data-test-subj="queue-add-tab-manual">{t('queue.board.tab_manual')}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="suggestions" pt="md">
          <Stack gap="sm">
            <Text size="sm" c="dimmed">{t('queue.board.suggestions_hint')}</Text>
            {loading && suggestions.length === 0 ? <Text size="sm" c="dimmed">{t('queue.board.loading')}</Text> : suggestionsBody}
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="manual" pt="md">
          <form onSubmit={submitManual} noValidate data-test-subj="queue-quick-enqueue-form">
            <Stack gap="sm">
              <Text size="sm" c="dimmed">{t('queue.board.manual_hint')}</Text>
              <CustomerPicker
                label={t('queue.customer')}
                value={customerId}
                onChange={(value) => { setCustomerId(value); setFormError(null) }}
                error={formError}
                data-test-subj="queue-quick-enqueue-customer"
              />
              {/* text, not number: a number field reads "12,5" as empty in some browsers */}
              <TextInput
                label={t('queue.kg_placeholder')}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                rightSection="kg"
                value={kg}
                error={kgError}
                onChange={(event) => {
                  setKg(event.currentTarget.value)
                  setKgError(null)
                }}
                data-test-subj="queue-quick-enqueue-kg"
              />
              <ErrorAlert error={manualError} data-test-subj="queue-quick-enqueue-error" />
              <Group>
                <Button type="submit" leftSection={<IconPlus size={18} />} loading={manualBusy} data-test-subj="queue-quick-enqueue-submit">
                  {t('queue.insert')}
                </Button>
              </Group>
            </Stack>
          </form>
        </Tabs.Panel>
      </Tabs>
    </FormDrawer>
  )
}
