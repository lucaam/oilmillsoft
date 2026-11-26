import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import NcFlyout from './NcFlyout'
import { NCS_PATH, NC_STATUSES, errorText, ncLabel } from './haccpApi'

// The tab "Non conformità" (parere-ondata-g.md §4.2): the non-conformities numbered per year
// (`haccp-nc-table`, rows `haccp-nc-row-<id>`), filtered open, closed or all
// (`haccp-nc-filter`), each with what it involves; "Apri" (`haccp-nc-open`) and "Nuova non
// conformità" (`haccp-nc-new`, haccp.write) open NcFlyout.
// Props: { user }
export default function NonConformitiesTab({ user }) {
  const { t } = useTranslation()
  const canWrite = can(user, 'haccp.write')
  const [state, setState] = useState('open')
  const [page, setPage] = useState(null)
  const [error, setError] = useState('')
  const [flyout, setFlyout] = useState(null) // { id|null }
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await apiFetch(`${NCS_PATH}?status=${state}&page_size=100`)
      if (!mounted.current) return
      setPage(data)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.ncs.load_failed'))
    }
  }, [state])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  const columns = [
    { name: t('haccp.ncs.columns.number'), render: (nc) => <strong data-test-subj="haccp-nc-label">{ncLabel(nc)}</strong> },
    { field: 'opened_at', name: t('haccp.ncs.columns.opened_at'), render: (value) => formatDateTime(value) },
    { field: 'description', name: t('haccp.ncs.columns.description'), truncateText: true },
    {
      name: t('haccp.ncs.columns.involves'),
      render: (nc) => (
        <EuiText size="xs">
          {[...nc.tanks.map((tank) => tank.code), ...nc.lots.map((lot) => lot.lot_code),
            ...nc.tickets.map((ticket) => t('haccp.ncs.ticket', { number: ticket.queue_number, campaign: ticket.campaign }))].join(', ') || '—'}
        </EuiText>
      ),
    },
    {
      field: 'status',
      name: t('haccp.ncs.columns.status'),
      render: (status, nc) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiBadge color={status === 'open' ? 'warning' : 'success'} data-test-subj="haccp-nc-row-status">{t(`haccp.ncs.status_${status}`)}</EuiBadge>
          </EuiFlexItem>
          {nc.verified_at && <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('haccp.ncs.verified')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      name: t('haccp.ncs.columns.actions'),
      render: (nc) => (
        <EuiButtonEmpty size="xs" iconType="folderOpen" onClick={() => setFlyout({ id: nc.id })} data-test-subj="haccp-nc-open">
          {t('haccp.registers.open')}
        </EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiButtonGroup
            legend={t('haccp.ncs.filter')}
            options={NC_STATUSES.map((id) => ({ id, label: t(`haccp.ncs.filter_${id}`), 'data-test-subj': `haccp-nc-filter-${id}` }))}
            idSelected={state}
            onChange={(id) => setState(id)}
            data-test-subj="haccp-nc-filter"
          />
        </EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton iconType="plusInCircle" onClick={() => setFlyout({ id: null })} data-test-subj="haccp-nc-new">{t('haccp.ncs.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && !page && (
        <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-ncs-error">
          <EuiButton size="s" onClick={load} data-test-subj="haccp-ncs-retry">{t('haccp.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!error && !page && <EuiSkeletonText lines={4} />}
      {page && (
        <EuiBasicTable
          items={page.results}
          columns={columns}
          noItemsMessage={t('haccp.ncs.empty')}
          rowProps={(nc) => ({ 'data-test-subj': `haccp-nc-row-${nc.id}` })}
          data-test-subj="haccp-nc-table"
        />
      )}
      {flyout && (
        <NcFlyout
          key={flyout.id ?? 'new'}
          user={user}
          ncId={flyout.id}
          onClose={() => setFlyout(null)}
          onSaved={(nc) => {
            if (!flyout.id) setFlyout({ id: nc.id })
            load()
          }}
        />
      )}
    </>
  )
}
