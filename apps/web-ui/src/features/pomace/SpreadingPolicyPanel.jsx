import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Paper, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock, IconPlus, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDate, formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, notify } from '../../ui'
import { SPREADING, errorText, m3Text, regionName } from './pomaceApi'
import RuleSetFlyout from './RuleSetFlyout'

// The `spreading` section of the administrative rules: the region whose rule set applies (none:
// the spreading is off), the warning days of the stored vegetation water and, read only, the
// versioned rule sets. Read by the STAFF, saved by the ADMINS (spreading.policy); onSaved() after a
// PATCH the server accepted.
export default function SpreadingPolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'spreading.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [ruleSets, setRuleSets] = useState([])
  const [region, setRegion] = useState('')
  const [days, setDays] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const [data, sets] = await Promise.all([apiFetch(SPREADING.policy), apiFetch(SPREADING.ruleSets)])
      if (!mounted.current) return
      setSaved(data)
      setRuleSets(sets)
      setRegion(data.spreading_region || '')
      setDays(String(data.av_storage_warning_days))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('pomace.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-spreading-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="policy-spreading-retry">
          {t('pomace.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!saved) return <Stack gap="xs" data-test-subj="policy-spreading-loading">{[0, 1, 2].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>

  const regions = [...new Set(ruleSets.map((row) => row.region))]
  const daysValue = /^\d{1,3}$/.test(days) && Number(days) >= 1 && Number(days) <= 365 ? Number(days) : null
  const dirty = region !== (saved.spreading_region || '') || String(daysValue) !== String(saved.av_storage_warning_days)
  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || daysValue === null || !canWrite || offline.disabled || saving) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const data = await apiFetch(SPREADING.policy, { method: 'PATCH', body: { spreading_region: region, av_storage_warning_days: daysValue } })
      setSaved(data)
      setRegion(data.spreading_region || '')
      setDays(String(data.av_storage_warning_days))
      notify.success(t('pomace.policy.saved'), null, { 'data-test-subj': 'policy-spreading-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('pomace.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const columns = [
    { field: 'name', name: t('pomace.spreading.rule_set') },
    { field: 'valid_from', name: t('pomace.policy.valid_from'), render: (day) => formatDate(day) },
    { name: t('pomace.spreading.limit_water'), render: (row) => [row.av_traditional_m3_ha, row.av_continuous_m3_ha, row.av_mixed_m3_ha].map(m3Text).join(' / ') },
    { name: t('pomace.spreading.limit_pomace'), render: (row) => [row.wet_pomace_traditional_m3_ha, row.wet_pomace_continuous_m3_ha].map(m3Text).join(' / ') },
    { field: 'notice_lead_days', name: t('pomace.spreading.lead'), align: 'right' },
    { name: t('pomace.spreading.year'), render: (row) => (row.year_mode === 'fixed' ? t('pomace.spreading.year_fixed', { day: row.year_start_day, month: row.year_start_month }) : t('pomace.spreading.year_rolling')) },
    { field: 'verified', name: t('pomace.policy.verified'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
    // the choices and the open questions of each set
    { field: 'notes', name: t('pomace.policy.rule_set_notes'), render: (value, row) => (
      <Text size="xs" c="dimmed" data-test-subj={`policy-spreading-rule-set-notes-${row.region}`}>{value || '—'}</Text>
    ) },
  ]

  return (
    <Paper withBorder p="md" data-test-subj="policy-spreading-panel">
      <Title order={2} size="h4">{t('pomace.policy.spreading_title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('pomace.policy.spreading_description')}</Text>
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-spreading-read-only">
              <IconLock size={14} aria-hidden />
              <Text size="sm">{t('pomace.policy.read_only')}</Text>
            </Group>
          )}
          <NativeSelect label={t('pomace.policy.region')} description={t('pomace.policy.region_help')} value={region} disabled={!canWrite}
            error={fieldErrors.spreading_region || undefined} onChange={(event) => setRegion(event.currentTarget.value)}
            data={[{ value: '', label: t('pomace.policy.region_off') }, ...regions.map((value) => ({ value, label: regionName(t, value) }))]}
            data-test-subj="policy-spreading-spreading_region" />
          <TextInput type="number" min={1} max={365} step={1} label={t('pomace.policy.warning_days')} description={t('pomace.policy.warning_days_help')}
            value={days} disabled={!canWrite} error={fieldErrors.av_storage_warning_days || daysValue === null || undefined}
            onChange={(event) => setDays(event.currentTarget.value)} data-test-subj="policy-spreading-av_storage_warning_days" />
          <ErrorAlert error={saveError || null} data-test-subj="policy-spreading-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username ? t('pomace.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('pomace.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty || daysValue === null} data-test-subj="policy-spreading-save">{t('pomace.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
      <Stack gap="xs" mt="lg">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={3} size="h5">{t('pomace.policy.rule_sets')}</Title>
          {canWrite && (
            <OnlineOnly>
              <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setAdding(true)} data-test-subj="policy-spreading-version-new">
                {t('pomace.policy.version.new')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
        <Text size="xs" c="dimmed">{t('pomace.policy.rule_sets_help')}</Text>
        <Box data-test-subj="policy-spreading-rule-sets">
          <DataTable items={ruleSets} columns={columns} searchable={false} stickyHeader={false} caption={t('pomace.policy.rule_sets')}
            rowProps={(row) => ({ 'data-test-subj': `policy-spreading-rule-set-${row.region}` })} />
        </Box>
      </Stack>
      {adding && (
        <RuleSetFlyout
          ruleSets={ruleSets}
          region={region || saved.spreading_region || ''}
          onClose={() => setAdding(false)}
          onSaved={async (ruleSet) => {
            setAdding(false)
            notify.success(t('pomace.policy.version.saved', { name: ruleSet.name, date: formatDate(ruleSet.valid_from) }))
            try {
              const sets = await apiFetch(SPREADING.ruleSets)
              if (mounted.current) setRuleSets(sets)
            } catch (err) {
              notify.error(errorText(err, 'pomace.policy.load_failed'))
            }
          }}
        />
      )}
    </Paper>
  )
}
