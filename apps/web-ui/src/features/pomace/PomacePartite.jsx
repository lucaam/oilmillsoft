import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Radio, Stack, Text, ThemeIcon, Title, Tooltip } from '@mantine/core'
import { IconInfoCircle, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import { formatEuro, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, DataTable, ErrorAlert, StatusBadge, notify } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, POMACE, errorText } from './pomaceApi'

// The values of customer_keeps_pomace: the customer, the mill, or the rule of the administrative
// rules (null)
const CHOICES = Object.freeze({ customer: true, mill: false, policy: null })
const choiceOf = (value) => Object.keys(CHOICES).find((key) => CHOICES[key] === value) ?? 'policy'

// Who keeps the pomace of each partita of the campaign with a production: the customer or the
// mill, by its own choice or by the rule. Changing it (byproducts.pomace) moves the pomace already
// produced to the new owner; the server refuses it once the customer took some
// (`pomace_already_moved`). Props: { user, defaultOwner ('mill' | 'customer'), onChanged() }
export default function PomacePartite({ user, defaultOwner, onChanged }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const [paging, setPaging] = useState({ pageIndex: 0, pageSize: PAGE_SIZE })
  // a queue number or a customer number, searched on the server
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null) // a page: { count, results }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // { partita, choice }
  const canWrite = can(user, 'byproducts.pomace')
  const partite = data?.results ?? null

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      const path = search ? `${POMACE.partite}?${new URLSearchParams({ search })}` : POMACE.partite
      const answer = await fetchPage(path, { page: paging.pageIndex + 1, pageSize: paging.pageSize, signal })
      setData(answer)
      setError('')
      if (answer.page !== paging.pageIndex + 1) setPaging((previous) => ({ ...previous, pageIndex: answer.page - 1 })) // the page asked is gone
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(errorText(err, 'pomace.partite.load_failed'))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [paging, search])

  // one read at a time: a newer one (another page, a data change) aborts the one before, whose late
  // answer would show the page left
  const current = useRef(null)
  const read = useCallback(() => {
    current.current?.abort()
    const request = new AbortController()
    current.current = request
    load(request.signal)
  }, [load])
  useEffect(() => {
    read()
    return () => current.current?.abort()
  }, [read])
  useEffect(() => onDataChanged(['pomace.'], read), [read])

  const save = async () => {
    const { partita, choice } = editing
    const value = CHOICES[choice]
    if (value === partita.customer_keeps_pomace) {
      setEditing(null)
      return
    }
    try {
      await submissions.send(`owner:${partita.ticket_id}`, (idempotencyKey) => apiFetch(`${POMACE.partite}${partita.ticket_id}/`, {
        method: 'PATCH', body: { customer_keeps_pomace: value }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'pomace.partite.save_failed')
    }
    setEditing(null)
    notify.success(t('pomace.partite.saved', { number: partita.queue_number }))
    read()
    onChanged?.()
  }

  const owner = (customerKeeps) => t(customerKeeps ? 'pomace.partite.owner_customer' : 'pomace.partite.owner_mill')
  const columns = [
    { field: 'queue_number', name: t('pomace.partite.partita'), render: (number) => t('pomace.partita', { number }) },
    { name: t('pomace.partite.customer'), render: (row) => (row.customer ? `${row.customer.customer_number} · ${row.customer.full_name || ''}` : '—') },
    { field: 'production_kg', name: t('pomace.partite.produced'), align: 'right', render: (value) => formatKg(value) },
    { field: 'returned_kg', name: t('pomace.partite.returned'), align: 'right', render: (value) => formatKg(value) },
    {
      name: t('pomace.partite.owner'),
      render: (row) => {
        // informative (DPR 633/72 art. 11): the pomace left to the mill worth more than 5 % of the price
        const overValue = (row.warnings ?? []).find((warning) => warning.code === 'pomace_value_over_5pct')
        const hint = overValue && t('pomace.warnings.pomace_value_over_5pct', {
          pomace_value: formatEuro(overValue.pomace_value), cash_amount: formatEuro(overValue.cash_amount),
        })
        return (
          <Group gap={6} wrap="nowrap">
            <StatusBadge tone="neutral" variant={row.customer_keeps ? 'light' : 'outline'} data-test-subj={`pomace-partita-owner-${row.ticket_id}`}>
              {owner(row.customer_keeps)}{row.customer_keeps_pomace === null ? ` · ${t('pomace.partite.by_policy')}` : ''}
            </StatusBadge>
            {overValue && (
              <Tooltip label={hint} multiline w={280}>
                <ThemeIcon variant="transparent" color="blue" size="sm" role="img" aria-label={hint} data-test-subj={`pomace-partita-value-${row.ticket_id}`}>
                  <IconInfoCircle size={16} />
                </ThemeIcon>
              </Tooltip>
            )}
          </Group>
        )
      },
    },
  ]
  // an own partita has no customer: its pomace is the mill's, never a choice
  const actions = canWrite ? [{
    name: t('pomace.partite.change'),
    available: (row) => Boolean(row.customer),
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button size="xs" variant="subtle" onClick={() => setEditing({ partita: row, choice: choiceOf(row.customer_keeps_pomace) })}
          data-test-subj={`pomace-partita-owner-edit-${row.ticket_id}`}>
          {t('pomace.partite.change')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Stack gap="sm">
      <Title order={3} size="h4">{t('pomace.partite.title')}</Title>
      {error && !partite ? (
        <ErrorAlert error={error} data-test-subj="pomace-partite-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={read} data-test-subj="pomace-partite-retry">
            {t('pomace.retry')}
          </Button>
        </ErrorAlert>
      ) : (
        <Box data-test-subj="pomace-partite">
          <DataTable items={partite ?? []} columns={columns} actions={actions} itemId="ticket_id" loading={loading}
            searchProps={{ placeholder: t('pomace.partite.search'), 'aria-label': t('pomace.partite.search'), 'data-test-subj': 'pomace-partite-search' }}
            onQueryChange={({ text }) => setSearch(text.trim())}
            error={error || undefined} onRetry={read}
            pagination={{ total: data?.count ?? 0, pageIndex: paging.pageIndex, pageSize: paging.pageSize, onChange: setPaging }}
            stickyHeader={false} caption={t('pomace.partite.title')} noItemsMessage={t('pomace.partite.empty')}
            rowProps={(row) => ({ 'data-test-subj': `pomace-partita-row-${row.ticket_id}` })} />
        </Box>
      )}
      {editing && (
        <ConfirmModal
          title={t('pomace.partite.modal_title', { number: editing.partita.queue_number })}
          confirmLabel={t('pomace.partite.save')}
          onlineOnly
          onConfirm={save}
          onClose={() => setEditing(null)}
          data-test-subj="pomace-partita-owner-modal"
        >
          <Stack gap="sm">
            <Text size="sm">{t('pomace.partite.modal_help')}</Text>
            <Radio.Group value={editing.choice} onChange={(choice) => setEditing((previous) => ({ ...previous, choice }))} name="pomace-partita-owner"
              label={t('pomace.partite.owner')}>
              <Stack gap="xs" mt="xs">
                {Object.keys(CHOICES).map((choice) => (
                  <Radio key={choice} value={choice} wrapperProps={{ 'data-test-subj': `pomace-partita-owner-choice-${choice}` }}
                    label={choice === 'policy'
                      ? t('pomace.partite.choice_policy', { owner: owner(defaultOwner === 'customer') })
                      : t(`pomace.partite.choice_${choice}`)} />
                ))}
              </Stack>
            </Radio.Group>
          </Stack>
        </ConfirmModal>
      )}
    </Stack>
  )
}
