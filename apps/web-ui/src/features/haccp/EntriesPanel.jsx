import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import EntryFlyout from './EntryFlyout'
import NcFlyout from './NcFlyout'
import VoidModal from './VoidModal'
import { ENTRIES_PATH, OUTCOME_COLORS, downloadFile, entryPath, errorText, ncLabel, valueText } from './haccpApi'

const PAGE_SIZE = 50

// The entries of a register kept by entries (`haccp-entries-table`, rows `haccp-entry-row-<id>`,
// the latest 50): instant, area, the register's values, outcome, tank, operator, the
// non-conformity or the warning `ko_without_nc`, the attachment (`haccp-entry-download`) and the
// void with a reason (`haccp-entry-void`). "Nuova registrazione" (`haccp-entry-new`, haccp.write,
// an active register only) opens EntryFlyout; after a KO without a non-conformity the callout
// `haccp-entry-ko-warning` offers the pre-filled one (`haccp-entry-open-nc`, H-01).
// Props: { user, register, onChanged() }
export default function EntriesPanel({ user, register, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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
      addToast?.({ title: errorText(err, 'haccp.download_failed'), color: 'danger' })
    }
  }

  const columns = [
    { field: 'occurred_at', name: t('haccp.entries.columns.occurred_at'), render: (value) => formatDateTime(value) },
    { field: 'area', name: t(`haccp.area.${register.code}`, { defaultValue: t('haccp.area.default') }), render: (value) => value || '—' },
    {
      name: t('haccp.entries.columns.values'),
      render: (entry) => (
        <EuiText size="xs" data-test-subj="haccp-entry-values">
          {fields.filter((field) => entry.values?.[field.name] !== undefined).map((field) => (
            <div key={field.name}>{t(`haccp.fields.${field.name}`)}: {valueText(field, entry.values[field.name], t)}</div>
          ))}
          {entry.values?.recipients_count !== undefined && (
            <div>{t('haccp.entries.recipients', { count: entry.values.recipients_count })}</div>
          )}
          {entry.tank && <div>{t('haccp.entries.tank', { code: entry.tank.code })}</div>}
        </EuiText>
      ),
    },
    {
      field: 'outcome',
      name: t('haccp.entries.columns.outcome'),
      render: (outcome, entry) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            {outcome
              ? <EuiBadge color={OUTCOME_COLORS[outcome] ?? 'hollow'} data-test-subj="haccp-entry-outcome">{t(`haccp.outcomes.${outcome}`)}</EuiBadge>
              : <EuiText size="xs" color="subdued">—</EuiText>}
          </EuiFlexItem>
          {entry.voided_at && (
            <EuiFlexItem grow={false}><EuiBadge color="default" data-test-subj="haccp-entry-voided">{t('haccp.entries.voided')}</EuiBadge></EuiFlexItem>
          )}
          {entry.ko_without_nc && (
            <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="haccp-entry-ko-badge">{t('haccp.warnings.ko_without_nc')}</EuiBadge></EuiFlexItem>
          )}
          {entry.non_conformity && (
            <EuiFlexItem grow={false}>
              <EuiBadge color="hollow" data-test-subj="haccp-entry-nc">{t('haccp.entries.nc', { label: ncLabel(entry.non_conformity) })}</EuiBadge>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { name: t('haccp.entries.columns.operator'), render: (entry) => entry.operator_text || entry.operator_username || '—' },
    {
      name: t('haccp.entries.columns.actions'),
      render: (entry) => (
        <EuiFlexGroup gutterSize="xs" responsive={false}>
          {entry.attachment && (
            <EuiFlexItem grow={false}>
              <EuiButtonIcon iconType="download" aria-label={t('haccp.entries.download')} onClick={() => download(entry)} data-test-subj="haccp-entry-download" />
            </EuiFlexItem>
          )}
          {canWrite && !entry.voided_at && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" color="danger" onClick={() => setVoiding(entry)} data-test-subj="haccp-entry-void">
                  {t('haccp.entries.void')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
  ]

  const saved = (entry) => {
    setCreating(false)
    setRecorded(entry)
    load()
    onChanged?.()
  }

  return (
    <div data-test-subj="haccp-entries">
      {!register.is_active && (
        <>
          <EuiCallOut size="s" color="warning" iconType="lock" title={t('haccp.entries.inactive')} data-test-subj="haccp-register-inactive" />
          <EuiSpacer size="m" />
        </>
      )}
      {recorded && (recorded.warnings ?? []).length > 0 && (
        <>
          {recorded.warnings.includes('ko_without_nc') && recorded.nc_proposal && (
            <EuiCallOut color="warning" iconType="warning" title={t('haccp.warnings.ko_without_nc')} data-test-subj="haccp-entry-ko-warning">
              <p>{t('haccp.entries.ko_help')}</p>
              {canWrite && (
                <OnlineOnly>
                  <EuiButton size="s" onClick={() => setProposal(recorded.nc_proposal)} data-test-subj="haccp-entry-open-nc">
                    {t('haccp.entries.open_nc')}
                  </EuiButton>
                </OnlineOnly>
              )}
            </EuiCallOut>
          )}
          {recorded.warnings.includes('temperature_out_of_range') && (
            <EuiCallOut size="s" color="warning" iconType="temperature" title={t('haccp.warnings.temperature_out_of_range')}
              data-test-subj="haccp-entry-range-warning" />
          )}
          <EuiSpacer size="m" />
        </>
      )}
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('haccp.entries.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="haccp-entries-include-voided" />
        </EuiFlexItem>
        {canWrite && register.is_active && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton iconType="plusInCircle" onClick={() => setCreating(true)} data-test-subj="haccp-entry-new">{t('haccp.entries.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && !page && <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-entries-error" />}
      {!error && !page && <EuiSkeletonText lines={4} />}
      {page && (
        <>
          <EuiBasicTable
            items={page.results}
            columns={columns}
            noItemsMessage={t('haccp.entries.empty')}
            rowProps={(entry) => ({ 'data-test-subj': `haccp-entry-row-${entry.id}`, style: entry.voided_at ? { opacity: 0.6 } : undefined })}
            data-test-subj="haccp-entries-table"
          />
          {page.count > page.results.length && (
            <EuiText size="xs" color="subdued"><p>{t('haccp.entries.shown', { shown: page.results.length, count: page.count })}</p></EuiText>
          )}
        </>
      )}
      {creating && <EntryFlyout register={register} onClose={() => setCreating(false)} onSaved={saved} />}
      {voiding && (
        <VoidModal
          title={t('haccp.entries.void_title')}
          message={t('haccp.entries.void_message')}
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            await apiFetch(`${entryPath(voiding.id)}void/`, { method: 'POST', body: { reason } })
            setVoiding(null)
            addToast?.({ title: t('haccp.entries.voided_toast'), color: 'success' })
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
            addToast?.({ title: t('haccp.ncs.opened_toast', { label: ncLabel(nc) }), color: 'success' })
            load()
            onChanged?.()
          }}
        />
      )}
    </div>
  )
}
