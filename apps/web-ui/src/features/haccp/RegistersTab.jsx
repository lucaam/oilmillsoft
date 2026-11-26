import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import EntriesPanel from './EntriesPanel'
import { errorText, loadRegisters } from './haccpApi'

// The tab "Registri" of the HACCP page (parere-ondata-g.md §4.2): the ten registers of the opinion
// (`haccp-registers-table`, rows `haccp-register-row-<code>`) with obligation or good practice,
// "da verificare" (none was re-read on the regulation), active or not, the expected frequency,
// the last activity and the warnings (`register_stale`, `ko_without_nc`). "Apri"
// (`haccp-register-open-<code>`) shows the register below: its entries (EntriesPanel) or, for a
// register kept by documents or by the non-conformities, the way to their tab
// (`haccp-register-go-documents`, `haccp-register-go-ncs`).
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
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-registers-error">
        <EuiButton size="s" onClick={load} data-test-subj="haccp-registers-retry">{t('haccp.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!registers) return <EuiSkeletonText lines={6} data-test-subj="haccp-registers-loading" />

  const register = registers.find((row) => row.code === selected) ?? null
  const columns = [
    {
      field: 'name',
      name: t('haccp.registers.columns.name'),
      render: (name, row) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false} alignItems="center">
          <EuiFlexItem grow={false}><strong>{name}</strong></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiBadge color={row.obligation === 'obligation' ? 'primary' : 'hollow'} data-test-subj="haccp-register-obligation">
              {t(`haccp.registers.obligation_${row.obligation}`)}
            </EuiBadge>
          </EuiFlexItem>
          {!row.verified && (
            <EuiFlexItem grow={false}><EuiBadge color="warning">{t('haccp.registers.unverified')}</EuiBadge></EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'is_active',
      name: t('haccp.registers.columns.active'),
      render: (active) => (
        <EuiBadge color={active ? 'success' : 'default'} data-test-subj="haccp-register-active">
          {active ? t('haccp.registers.active') : t('haccp.registers.inactive')}
        </EuiBadge>
      ),
    },
    {
      field: 'expected_frequency_days',
      name: t('haccp.registers.columns.frequency'),
      render: (days) => (days ? t('haccp.registers.every_days', { count: days }) : '—'),
    },
    {
      name: t('haccp.registers.columns.activity'),
      render: (row) => (
        <EuiText size="xs">
          {row.mode === 'non_conformities'
            ? t('haccp.registers.open_ncs', { count: row.non_conformities_open })
            : row.mode === 'documents'
              ? t('haccp.registers.documents', { count: row.documents_count })
              : t('haccp.registers.entries', { count: row.entries_count })}
          {row.last_activity_at ? ` · ${formatDateTime(row.last_activity_at, { dateStyle: 'short' })}` : ''}
        </EuiText>
      ),
    },
    {
      field: 'warnings',
      name: t('haccp.registers.columns.warnings'),
      render: (warnings) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          {warnings.map((code) => (
            <EuiFlexItem grow={false} key={code}>
              <EuiBadge color="warning" data-test-subj={`haccp-register-warning-${code}`}>{t(`haccp.warnings.${code}`)}</EuiBadge>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
    {
      name: t('haccp.registers.columns.actions'),
      render: (row) => (
        <EuiButtonEmpty size="xs" iconType="folderOpen" onClick={() => setSelected(row.code)} data-test-subj={`haccp-register-open-${row.code}`}>
          {t('haccp.registers.open')}
        </EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('haccp.registers.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiBasicTable
        items={registers}
        columns={columns}
        rowProps={(row) => ({ 'data-test-subj': `haccp-register-row-${row.code}` })}
        data-test-subj="haccp-registers-table"
      />
      {register && (
        <>
          <EuiSpacer size="l" />
          <EuiPanel hasBorder paddingSize="m" data-test-subj={`haccp-register-${register.code}`}>
            <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false}>
              <EuiFlexItem><EuiTitle size="s"><h3>{register.name}</h3></EuiTitle></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" iconType="cross" onClick={() => setSelected(null)} data-test-subj="haccp-register-close">
                  {t('haccp.close')}
                </EuiButtonEmpty>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiText size="xs" color="subdued">
              <p>{t('haccp.registers.minimum_data', { text: register.minimum_data })}</p>
              <p>{t('haccp.registers.reference', { text: register.legal_reference })}</p>
            </EuiText>
            <EuiSpacer size="m" />
            {register.mode === 'entries' && <EntriesPanel key={register.code} user={user} register={register} onChanged={load} />}
            {register.mode === 'documents' && (
              <EuiCallOut size="s" iconType="documents" title={t('haccp.registers.kept_by_documents')} data-test-subj="haccp-register-documents-note">
                <EuiButton size="s" onClick={() => onOpenTab?.('documents')} data-test-subj="haccp-register-go-documents">
                  {t('haccp.registers.go_documents')}
                </EuiButton>
              </EuiCallOut>
            )}
            {register.mode === 'non_conformities' && (
              <EuiCallOut size="s" iconType="alert" title={t('haccp.registers.kept_by_ncs')} data-test-subj="haccp-register-ncs-note">
                <EuiButton size="s" onClick={() => onOpenTab?.('non_conformities')} data-test-subj="haccp-register-go-ncs">
                  {t('haccp.registers.go_ncs')}
                </EuiButton>
              </EuiCallOut>
            )}
          </EuiPanel>
        </>
      )}
    </>
  )
}
