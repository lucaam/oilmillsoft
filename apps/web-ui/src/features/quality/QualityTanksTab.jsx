import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, apiFetchBlob, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import { openPdf } from '../../lib/print'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import { PAGE_SIZE, categoryLabel, codeText, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'

const STAGE_COLORS = Object.freeze({ no_sample: 'danger', sampled: 'warning', sample_sent: 'primary', report_received: 'accent', classified: 'success' })
const DUE_COLORS = Object.freeze({ overdue: 'danger', soon: 'warning', ok: 'hollow' })

// The text of the "a freddo" of a tank's oil (the mentions its loads allow)
export function coldText(t, cold) {
  if (!cold) return t('quality.tanks.cold_empty')
  if (cold.first_cold_pressing) return t('quality.cold.first_cold_pressing')
  if (cold.cold_extraction) return t('quality.cold.cold_extraction')
  return t('quality.cold.none')
}

// The tab "Botti" of the quality (`quality-tab-tanks`; parere-ondata-g.md §1.2): for each tank
// (`quality-tank-row-<code>`) the oil of each owner with its category in the register, the oil
// still "in attesa" and its deadline (`quality-tank-due-<id>`: 10/1, 10/2 or D+6 by the oldest
// pending load still there), the stage of its classification (`quality-tank-stage-<id>`), the "a
// freddo" of the tank (`quality-tank-cold-<id>`), the sign (`quality-tank-sign-state-<id>`:
// outdated after a classification, a load that changes the qualification or a transfer). "Stampa
// cartello" (`quality-tank-sign-<id>`, can(user, 'quality.write')) records what the sign shows and
// opens its PDF (art. 5-bis DM 23/12/2013). Filters: one tank (`quality-tanks-tank`), deadlines due soon or overdue
// (`quality-tanks-due`), signs outdated only (`quality-tanks-outdated`). A failed read is an
// error, never "no tank". Reloaded on the quality, stock and SIAN events.
// Props: { user }
export default function QualityTanksTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const { tanks } = useStockTanks()
  const [tankId, setTankId] = useState('')
  const [due, setDue] = useState('')
  const [outdated, setOutdated] = useState(false)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [printing, setPrinting] = useState(null)
  const canWrite = can(user, 'quality.write')

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      const query = listQuery({ tank_id: tankId, due_state: due, outdated: outdated ? 'true' : '' }, { page, pageSize })
      setData(await apiFetch(`${paths.tanks}?${query}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.tanks.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [tankId, due, outdated, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['quality.', 'stock.', 'sian.'], () => load()), [load])

  const print = async (view) => {
    if (printing) return
    setPrinting(view.tank.id)
    try {
      const { blob } = await apiFetchBlob(paths.sign(view.tank.id), { method: 'POST' })
      openPdf(blob, { filename: `cartello-${view.tank.code}.pdf` })
      addToast({ title: t('quality.tanks.sign_printed', { code: view.tank.code }), color: 'success' })
      load()
    } catch (err) {
      addToast({ title: qualityErrorText(err, 'quality.tanks.sign_failed'), color: 'danger' })
    } finally {
      setPrinting(null)
    }
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    {
      field: 'tank', name: t('quality.tanks.tank'), width: '160px',
      render: (tank, view) => (
        <EuiText size="s" data-test-subj={`quality-tank-code-${tank.id}`}>
          <strong>{tank.code}</strong>{tank.sian_code ? ` · ${tank.sian_code}` : ''}
          <div><small>{formatKg(view.kg)}</small></div>
        </EuiText>
      ),
    },
    {
      field: 'owners', name: t('quality.tanks.owners'),
      render: (owners, view) => (owners.length === 0 ? <EuiText size="s" color="subdued">{t('quality.tanks.empty_tank')}</EuiText> : (
        <EuiFlexGroup direction="column" gutterSize="xs" data-test-subj={`quality-tank-owners-${view.tank.id}`}>
          {owners.map((owner, index) => (
            <EuiFlexItem key={owner.customer?.id ?? 'mill'} data-test-subj={`quality-tank-owner-${view.tank.id}-${index}`}>
              <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap>
                <EuiFlexItem grow={false}><EuiText size="s">{ownerLabel(owner.customer, owner.is_mill, t)} · {formatKg(owner.kg)}</EuiText></EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiBadge color={owner.category === 'pending' ? 'warning' : 'hollow'} data-test-subj={`quality-tank-category-${view.tank.id}-${index}`}>
                    {categoryLabel(owner.category, t)}
                  </EuiBadge>
                </EuiFlexItem>
                {owner.classification_state && (
                  <EuiFlexItem grow={false}>
                    <EuiBadge color={STAGE_COLORS[owner.classification_state] ?? 'hollow'} data-test-subj={`quality-tank-stage-${view.tank.id}-${index}`}>
                      {t(`quality.stages.${owner.classification_state}`)}
                    </EuiBadge>
                  </EuiFlexItem>
                )}
                {owner.due_on && (
                  <EuiFlexItem grow={false}>
                    <EuiToolTip content={t('quality.tanks.due_help', { day: owner.oldest_pending_on, kg: formatKg(owner.pending_kg) })}>
                      <EuiBadge color={DUE_COLORS[owner.due_state] ?? 'hollow'} data-test-subj={`quality-tank-due-${view.tank.id}-${index}`}>
                        {t(`quality.tanks.due_${owner.due_state}`, { day: owner.due_on })}
                      </EuiBadge>
                    </EuiToolTip>
                  </EuiFlexItem>
                )}
                {owner.warnings.filter((warning) => warning.code === 'classified_tank_mixed').map((warning) => (
                  <EuiFlexItem grow={false} key={warning.code}>
                    <EuiBadge color="warning" data-test-subj={`quality-tank-warning-${view.tank.id}-${warning.code}`}>{codeText(warning.code)}</EuiBadge>
                  </EuiFlexItem>
                ))}
              </EuiFlexGroup>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      )),
    },
    {
      field: 'cold', name: t('quality.tanks.cold'), width: '170px',
      render: (cold, view) => <span data-test-subj={`quality-tank-cold-${view.tank.id}`}>{coldText(t, cold)}</span>,
    },
    {
      field: 'sign', name: t('quality.tanks.sign'), width: '190px',
      render: (sign, view) => (
        <EuiFlexGroup direction="column" gutterSize="xs" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiBadge color={sign.outdated ? 'danger' : 'success'} data-test-subj={`quality-tank-sign-state-${view.tank.id}`}>
              {sign.outdated ? t('quality.tanks.sign_outdated') : t('quality.tanks.sign_current')}
            </EuiBadge>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {sign.printed_at ? t('quality.tanks.sign_printed_at', { date: formatDateTime(sign.printed_at) }) : t('quality.tanks.sign_never')}
            </EuiText>
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
    {
      name: t('quality.actions'), width: '170px',
      render: (view) => (canWrite ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="document" isLoading={printing === view.tank.id} onClick={() => print(view)} css={target}
            data-test-subj={`quality-tank-sign-${view.tank.id}`}>
            {t('quality.tanks.print_sign')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    },
  ]

  return (
    <div data-test-subj="quality-tanks">
      <EuiText size="s" color="subdued"><p>{t('quality.tanks.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false} style={{ minWidth: 200 }}>
          <EuiFormRow label={t('quality.tanks.tank')}>
            <EuiSelect value={tankId} onChange={(event) => { setTankId(event.target.value); setPage(0) }} css={target}
              options={[{ value: '', text: t('quality.tanks.due_any') }, ...tanks.map((tank) => ({ value: String(tank.id), text: tank.code }))]}
              data-test-subj="quality-tanks-tank" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false} style={{ minWidth: 220 }}>
          <EuiFormRow label={t('quality.tanks.due_filter')}>
            <EuiSelect value={due} onChange={(event) => { setDue(event.target.value); setPage(0) }} css={target}
              options={[{ value: '', text: t('quality.tanks.due_any') }, { value: 'soon', text: t('quality.tanks.due_filter_soon') },
                { value: 'overdue', text: t('quality.tanks.due_filter_overdue') }]}
              data-test-subj="quality-tanks-due" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow hasEmptyLabelSpace>
            <EuiSwitch label={t('quality.tanks.outdated_only')} checked={outdated} onChange={(event) => { setOutdated(event.target.checked); setPage(0) }}
              data-test-subj="quality-tanks-outdated" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButton size="s" iconType="refresh" onClick={() => load()} isLoading={loading} css={target} data-test-subj="quality-tanks-reload">
            {t('quality.reload')}
          </EuiButton>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-tanks-error">
            <EuiButton size="s" color="danger" onClick={() => load()} css={target} data-test-subj="quality-tanks-retry">{t('quality.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {!error && data && items.length === 0 ? (
        <EuiEmptyPrompt iconType="database" title={<h3>{t('quality.tanks.empty')}</h3>} data-test-subj="quality-tanks-empty" />
      ) : (
        <EuiBasicTable
          tableCaption={t('quality.tanks.caption')}
          items={items}
          columns={columns}
          loading={loading}
          rowProps={(view) => ({ 'data-test-subj': `quality-tank-row-${view.tank.code}` })}
          pagination={{ pageIndex: page, pageSize, totalItemCount: data?.count ?? 0, pageSizeOptions: [25, 50, 100] }}
          onChange={({ page: next }) => {
            if (next) {
              setPage(next.index)
              setPageSize(next.size)
            }
          }}
          data-test-subj="quality-tanks-table"
        />
      )}
    </div>
  )
}
