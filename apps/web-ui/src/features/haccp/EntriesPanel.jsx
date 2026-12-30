import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, Group, Skeleton, Stack, Text, Tooltip } from '@mantine/core'
import { IconDownload, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import EntryFlyout from './EntryFlyout'
import NcFlyout from './NcFlyout'
import { ENTRIES_PATH, OUTCOME_TONES, REASON_MAX, VOID_REASON_MIN, downloadFile, entryPath, errorText, ncLabel, valueText } from './haccpApi'

const PAGE_SIZE = 50

// The latest entries of a register kept by entries: instant, area, the register's values,
// outcome, operator, the non-conformity or the warning of a KO without one, the attachment and the
// void with a reason. A new entry (haccp.write, an active register only); after a KO without a
// non-conformity the warning offers the pre-filled one. Props: { user, register, onChanged() }
export default function EntriesPanel({ user, register, onChanged }) {
  const { t } = useTranslation()
  const canWrite = can(user, 'haccp.write')
  const [page, setPage] = useState(null)
  const [error, setError] = useState('')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [recorded, setRecorded] = useState(null) // the last entry saved with its warnings
  const [proposal, setProposal] = useState(null)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ register: register.code, page_size: String(PAGE_SIZE), include_voided: String(includeVoided) })
      const data = await apiFetch(`${ENTRIES_PATH}?${query}`)
      if (!mounted.current) return
      setPage(data)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.entries.load_failed'))
    }
  }, [register.code, includeVoided])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  const fields = register.fields ?? []
  const download = async (entry) => {
    try {
      await downloadFile(`${entryPath(entry.id)}attachment/`, `allegato-${entry.id}`)
    } catch (err) {
      notify.error(errorText(err, 'haccp.download_failed'))
    }
  }

  const columns = [
    { field: 'occurred_at', name: t('haccp.entries.columns.occurred_at'), render: (value) => formatDateTime(value) },
    { field: 'area', name: t(`haccp.area.${register.code}`, { defaultValue: t('haccp.area.default') }), render: (value) => value || '—' },
    {
      name: t('haccp.entries.columns.values'),
      render: (entry) => (
        <Stack gap={0} data-test-subj="haccp-entry-values">
          {fields.filter((field) => entry.values?.[field.name] !== undefined).map((field) => (
            <Text key={field.name} size="xs">{t(`haccp.fields.${field.name}`)}: {valueText(field, entry.values[field.name], t)}</Text>
          ))}
          {entry.values?.recipients_count !== undefined && <Text size="xs">{t('haccp.entries.recipients', { count: entry.values.recipients_count })}</Text>}
          {entry.tank && <Text size="xs">{t('haccp.entries.tank', { code: entry.tank.code })}</Text>}
        </Stack>
      ),
    },
    {
      field: 'outcome',
      name: t('haccp.entries.columns.outcome'),
      render: (outcome, entry) => (
        <Group gap={4} wrap="wrap">
          {outcome
            ? <StatusBadge tone={OUTCOME_TONES[outcome] ?? 'neutral'} data-test-subj="haccp-entry-outcome">{t(`haccp.outcomes.${outcome}`)}</StatusBadge>
            : <Text size="xs" c="dimmed">—</Text>}
          {entry.voided_at && <StatusBadge data-test-subj="haccp-entry-voided">{t('haccp.entries.voided')}</StatusBadge>}
          {entry.ko_without_nc && <StatusBadge tone="warning" data-test-subj="haccp-entry-ko-badge">{t('haccp.warnings.ko_without_nc')}</StatusBadge>}
          {entry.non_conformity && <StatusBadge data-test-subj="haccp-entry-nc">{t('haccp.entries.nc', { label: ncLabel(entry.non_conformity) })}</StatusBadge>}
        </Group>
      ),
    },
    { name: t('haccp.entries.columns.operator'), render: (entry) => entry.operator_text || entry.operator_username || '—' },
  ]
  const actions = [
    {
      name: t('haccp.entries.download'),
      available: (entry) => Boolean(entry.attachment),
      render: (entry) => (
        <Tooltip label={t('haccp.entries.download')}>
          <ActionIcon variant="subtle" aria-label={t('haccp.entries.download')} onClick={() => download(entry)} data-test-subj="haccp-entry-download">
            <IconDownload size={18} />
          </ActionIcon>
        </Tooltip>
      ),
    },
    {
      name: t('haccp.entries.void'),
      available: (entry) => canWrite && !entry.voided_at,
      render: (entry) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setVoiding(entry)} data-test-subj="haccp-entry-void">{t('haccp.entries.void')}</Button>
        </OnlineOnly>
      ),
    },
  ]

  const saved = (entry) => {
    setCreating(false)
    setRecorded(entry)
    load()
    onChanged?.()
  }
  const warnings = recorded?.warnings ?? []

  return (
    <Stack gap="md" data-test-subj="haccp-entries">
      {!register.is_active && <Notice title={t('haccp.entries.inactive')} data-test-subj="haccp-register-inactive" />}
      {warnings.includes('ko_without_nc') && recorded.nc_proposal && (
        <Notice title={t('haccp.warnings.ko_without_nc')} data-test-subj="haccp-entry-ko-warning">
          <Text size="sm">{t('haccp.entries.ko_help')}</Text>
          {canWrite && (
            <OnlineOnly>
              <Button size="xs" mt="xs" onClick={() => setProposal(recorded.nc_proposal)} data-test-subj="haccp-entry-open-nc">{t('haccp.entries.open_nc')}</Button>
            </OnlineOnly>
          )}
        </Notice>
      )}
      {warnings.includes('temperature_out_of_range') && (
        <Notice title={t('haccp.warnings.temperature_out_of_range')} data-test-subj="haccp-entry-range-warning" />
      )}
      <Group justify="space-between" align="center" wrap="wrap">
        <Checkbox label={t('haccp.entries.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          data-test-subj="haccp-entries-include-voided" />
        {canWrite && register.is_active && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="haccp-entry-new">{t('haccp.entries.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {error && !page && <ErrorAlert error={error} data-test-subj="haccp-entries-error" />}
      {!error && !page && <Stack gap="xs">{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>}
      {page && (
        <>
          <Box data-test-subj="haccp-entries-table">
            <DataTable
              items={page.results}
              columns={columns}
              actions={actions}
              searchable={false}
              stickyHeader={false}
              caption={register.name}
              noItemsMessage={t('haccp.entries.empty')}
              rowProps={(entry) => ({ 'data-test-subj': `haccp-entry-row-${entry.id}`, opacity: entry.voided_at ? 0.6 : undefined })}
            />
          </Box>
          {page.count > page.results.length && (
            <Text size="xs" c="dimmed">{t('haccp.entries.shown', { shown: page.results.length, count: page.count })}</Text>
          )}
        </>
      )}
      {creating && <EntryFlyout register={register} onClose={() => setCreating(false)} onSaved={saved} />}
      {voiding && (
        <ReasonModal
          title={t('haccp.entries.void_title')}
          description={t('haccp.entries.void_message')}
          label={t('haccp.void.reason')}
          confirmLabel={t('haccp.void.confirm')}
          minLength={VOID_REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="haccp-void"
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            try {
              await apiFetch(`${entryPath(voiding.id)}void/`, { method: 'POST', body: { reason } })
            } catch (err) {
              throw errorText(err, 'haccp.void.failed')
            }
            setVoiding(null)
            notify.success(t('haccp.entries.voided_toast'))
            load()
            onChanged?.()
          }}
        />
      )}
      {proposal && (
        <NcFlyout
          user={user}
          proposal={proposal}
          onClose={() => setProposal(null)}
          onSaved={(nc) => {
            setProposal(null)
            setRecorded(null)
            notify.success(t('haccp.ncs.opened_toast', { label: ncLabel(nc) }))
            load()
            onChanged?.()
          }}
        />
      )}
    </Stack>
  )
}
