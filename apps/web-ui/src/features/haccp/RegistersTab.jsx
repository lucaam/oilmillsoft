import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Paper, Skeleton, Stack, Text, ThemeIcon, Title, Tooltip } from '@mantine/core'
import { IconAlertTriangle, IconFolderOpen, IconRefresh, IconX } from '@tabler/icons-react'
import { onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { DataTable, ErrorAlert, Notice, StatusBadge } from '../../ui'
import EntriesPanel from './EntriesPanel'
import { errorText, loadRegisters } from './haccpApi'

// The registers of the HACCP opinion with obligation or good practice, active or not, the expected
// frequency, the last activity and the warnings. "Apri" shows the register below: its entries or,
// for a register kept by documents or by the non-conformities, the way to their tab.
// Props: { user, onOpenTab(tab) }
export default function RegistersTab({ user, onOpenTab }) {
  const { t } = useTranslation()
  const [registers, setRegisters] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await loadRegisters()
      if (!mounted.current) return
      setRegisters(data)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.registers.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  if (error && !registers) {
    return (
      <ErrorAlert error={error} data-test-subj="haccp-registers-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="haccp-registers-retry">
          {t('haccp.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!registers) {
    return <Stack gap="xs" data-test-subj="haccp-registers-loading">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>
  }

  const register = registers.find((row) => row.code === selected) ?? null
  const activity = (row) => {
    if (row.mode === 'non_conformities') return t('haccp.registers.open_ncs', { count: row.non_conformities_open })
    if (row.mode === 'documents') return t('haccp.registers.documents', { count: row.documents_count })
    return t('haccp.registers.entries', { count: row.entries_count })
  }
  const columns = [
    {
      field: 'name',
      name: t('haccp.registers.columns.name'),
      render: (name, row) => (
        <Group gap={6} wrap="wrap">
          <Text size="sm" fw={600}>{name}</Text>
          <StatusBadge tone={row.obligation === 'obligation' ? 'brand' : 'neutral'} data-test-subj="haccp-register-obligation">
            {t(`haccp.registers.obligation_${row.obligation}`)}
          </StatusBadge>
          {!row.verified && (
            <Tooltip label={t('haccp.registers.unverified_hint')}>
              <ThemeIcon variant="transparent" color="yellow" size="sm" role="img" aria-label={t('haccp.registers.unverified')} data-test-subj="haccp-register-unverified">
                <IconAlertTriangle size={16} />
              </ThemeIcon>
            </Tooltip>
          )}
        </Group>
      ),
    },
    {
      field: 'is_active',
      name: t('haccp.registers.columns.active'),
      render: (active) => (
        <StatusBadge tone={active ? 'success' : 'neutral'} data-test-subj="haccp-register-active">
          {active ? t('haccp.registers.active') : t('haccp.registers.inactive')}
        </StatusBadge>
      ),
    },
    {
      field: 'expected_frequency_days',
      name: t('haccp.registers.columns.frequency'),
      render: (days) => (days ? t('haccp.registers.every_days', { count: days }) : '—'),
    },
    {
      name: t('haccp.registers.columns.activity'),
      render: (row) => `${activity(row)}${row.last_activity_at ? ` · ${formatDateTime(row.last_activity_at, { dateStyle: 'short' })}` : ''}`,
    },
    {
      field: 'warnings',
      name: t('haccp.registers.columns.warnings'),
      render: (warnings) => (
        <Group gap={4} wrap="wrap">
          {warnings.map((code) => <StatusBadge key={code} tone="warning" data-test-subj={`haccp-register-warning-${code}`}>{t(`haccp.warnings.${code}`)}</StatusBadge>)}
        </Group>
      ),
    },
  ]
  const actions = [{
    name: t('haccp.registers.open'),
    render: (row) => (
      <Button size="xs" variant="subtle" leftSection={<IconFolderOpen size={14} />} onClick={() => setSelected(row.code)} data-test-subj={`haccp-register-open-${row.code}`}>
        {t('haccp.registers.open')}
      </Button>
    ),
  }]

  return (
    <Stack gap="md">
      <Stack gap={2}>
        <Text size="sm" c="dimmed">{t('haccp.registers.description')}</Text>
        <Text size="sm" c="dimmed" data-test-subj="haccp-unverified-notice">{t('haccp.page.unverified')}</Text>
      </Stack>
      <Box data-test-subj="haccp-registers-table">
        <DataTable items={registers} columns={columns} actions={actions} searchable={false} stickyHeader={false} caption={t('haccp.page.tab_registers')}
          rowProps={(row) => ({ 'data-test-subj': `haccp-register-row-${row.code}` })} />
      </Box>
      {register && (
        <Paper withBorder p="md" data-test-subj={`haccp-register-${register.code}`}>
          <Group justify="space-between" align="center" wrap="nowrap">
            <Title order={3} size="h4">{register.name}</Title>
            <Button size="sm" variant="subtle" leftSection={<IconX size={14} />} onClick={() => setSelected(null)} data-test-subj="haccp-register-close">
              {t('haccp.close')}
            </Button>
          </Group>
          <Text size="xs" c="dimmed" mt={4}>{t('haccp.registers.minimum_data', { text: register.minimum_data })}</Text>
          <Text size="xs" c="dimmed" mb="md">{t('haccp.registers.reference', { text: register.legal_reference })}</Text>
          {register.mode === 'entries' && <EntriesPanel key={register.code} user={user} register={register} onChanged={load} />}
          {register.mode === 'documents' && (
            <Notice tone="info" title={t('haccp.registers.kept_by_documents')} data-test-subj="haccp-register-documents-note">
              <Button size="xs" mt="xs" onClick={() => onOpenTab?.('documents')} data-test-subj="haccp-register-go-documents">{t('haccp.registers.go_documents')}</Button>
            </Notice>
          )}
          {register.mode === 'non_conformities' && (
            <Notice tone="info" title={t('haccp.registers.kept_by_ncs')} data-test-subj="haccp-register-ncs-note">
              <Button size="xs" mt="xs" onClick={() => onOpenTab?.('non_conformities')} data-test-subj="haccp-register-go-ncs">{t('haccp.registers.go_ncs')}</Button>
            </Notice>
          )}
        </Paper>
      )}
    </Stack>
  )
}
