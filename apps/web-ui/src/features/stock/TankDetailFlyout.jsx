import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiProgress,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError, nextPagePath } from '../../lib/api'
import { formatDateTime, formatPercent, toNumber } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import SianTankClassificationsLink from '../sian/SianTankClassificationsLink'
import TankQualificationBadge, { originLabel } from './TankQualificationBadge'
import ReverseMovementModal from './ReverseMovementModal'
import { kgText, litersText, ownerKey, ownerLabel, signedText, stockErrorText, tankLabel, warningText } from './stockFormat'

const PAGE_SIZE = 50

// The fill of a tank in percent, 0 to 100, from `fill_percent` (or the older
// `fill_percentage`), strings or numbers.
export const fillOf = (tank) => Math.max(0, Math.min(100, toNumber(tank?.fill_percent ?? tank?.fill_percentage) ?? 0))
export const fillColor = (fill) => (fill >= 95 ? 'danger' : fill >= 75 ? 'warning' : 'success')

// One tank (docs/specs/amministrazione-sian-pacchetti.md §4.5): its level, the stock of each
// owner (`tanks-owner-row-<customerNumber|mill>`), its movements newest first (`tanks-movements`,
// rows `tanks-movement-row-<id>`, `tanks-movement-reversed`), the reversal of a reversible
// movement (`tanks-reverse-movement`, can(user, 'stock.adjust')); a movement made by another
// action says which one to use instead. Retiring the tank (`tanks-retire`, `tanks-unretire`)
// for can(user, 'stock.admin'). Movements are never edited nor deleted (405 movement_immutable).
// Props: { tank, user, refreshKey (a change elsewhere: reload the movements), onClose,
// onChanged() (a reversal or a retirement: the page reloads) }.
export default function TankDetailFlyout({ tank, user, refreshKey = 0, onClose, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [movements, setMovements] = useState([])
  const [next, setNext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reversing, setReversing] = useState(null)
  const [retiring, setRetiring] = useState(false)
  const retiringRef = useRef(false)
  const controller = useRef(null)
  const target = touch ? TOUCH_TARGET : undefined
  const label = tankLabel(tank)
  const canReverse = can(user, 'stock.adjust')

  const load = useCallback(async (more = null) => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const data = await apiFetch(more ?? `/tank-movements/?tank=${tank.id}&page_size=${PAGE_SIZE}`, { signal: request.signal })
      const rows = Array.isArray(data) ? data : data?.results || []
      setMovements((previous) => (more ? [...previous, ...rows] : rows))
      setNext(Array.isArray(data) ? null : nextPagePath(data?.next))
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(describeError(failure, t('tanks.movements_load_failed')))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [tank.id, t])

  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load, refreshKey])

  const retire = async (retired) => {
    if (retiringRef.current) return
    const ok = await confirm(t(retired ? 'tanks.retire_confirm' : 'tanks.unretire_confirm', { tank: label }), {
      title: t(retired ? 'tanks.retire_title' : 'tanks.unretire_title', { tank: label }),
      confirmText: t(retired ? 'tanks.retire' : 'tanks.unretire'),
      cancelText: t('stock.cancel'),
      danger: retired,
    })
    if (!ok) return
    retiringRef.current = true
    setRetiring(true)
    try {
      await apiFetch(`/storage-tanks/${tank.id}/`, { method: 'PATCH', body: { retired_at: retired ? new Date().toISOString() : null } })
      addToast({ title: t(retired ? 'tanks.retired_done' : 'tanks.unretired_done', { tank: label }), color: 'success' })
      onChanged?.()
    } catch (failure) {
      addToast({ title: stockErrorText(t, failure, 'tanks.retire_failed'), color: 'danger' })
    } finally {
      retiringRef.current = false
      setRetiring(false)
    }
  }

  const owners = useMemo(() => (tank.owners || []).map((owner) => ({ ...owner, key: ownerKey(owner) })), [tank.owners])
  const ownerColumns = [
    { field: 'key', name: t('tanks.owner'), render: (_key, owner) => ownerLabel(owner, t) },
    { field: 'kg', name: t('tanks.kg'), align: 'right', render: (value) => kgText(value) },
    { field: 'liters', name: t('tanks.liters'), align: 'right', render: (value) => litersText(value) },
  ]

  const movementColumns = [
    { field: 'moved_at', name: t('tanks.date'), render: (value) => formatDateTime(value) },
    {
      field: 'kind',
      name: t('tanks.type'),
      render: (kind, movement) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>{t(`stock.kinds.${kind}`, { defaultValue: kind })}</EuiFlexItem>
          {movement.reversed_by_id && (
            <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="tanks-movement-reversed">{t('stock.reversed')}</EuiBadge></EuiFlexItem>
          )}
          {Array.isArray(movement.qualification_after) && movement.qualification_after.length > 0 && (
            <EuiFlexItem grow={false}>
              <EuiBadge color="hollow" iconType="merge" data-test-subj="tanks-movement-mixed">
                {t('stock.qualification.mixed_into', { origin: originLabel(t, movement.qualification_after[0]) })}
              </EuiBadge>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { field: 'owner', name: t('tanks.owner'), render: (owner) => ownerLabel(owner, t) },
    { field: 'signed_kg', name: t('tanks.kg'), align: 'right', render: (value) => signedText(value) },
    { field: 'signed_liters', name: t('tanks.liters'), align: 'right', render: (value) => signedText(value, 'L') },
    { field: 'reason', name: t('tanks.reason'), render: (value, movement) => [movement.document_ref, value || movement.notes].filter(Boolean).join(' · ') || '—' },
    {
      name: t('tanks.actions'),
      render: (movement) => {
        if (movement.reversible && !movement.reversed_by_id && canReverse) {
          return (
            <EuiButtonEmpty
              size="xs"
              color="danger"
              iconType="editorUndo"
              onClick={() => setReversing(movement)}
              isDisabled={offline.disabled}
              css={target}
              data-test-subj="tanks-reverse-movement"
            >
              {t('tanks.reverse')}
            </EuiButtonEmpty>
          )
        }
        if (movement.source_action && !movement.reversed_by_id) {
          return (
            <EuiText size="xs" color="subdued" data-test-subj="tanks-movement-source-action">
              <p>{t(`stock.source_action.${movement.source_action}`, { defaultValue: movement.source_action })}</p>
            </EuiText>
          )
        }
        return null
      },
    },
  ]

  const fill = fillOf(tank)
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="tank-detail-title" data-test-subj={`tanks-detail-${tank.code}`}>
      {dialog}
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="tank-detail-title">{label}{tank.name ? ` · ${tank.name}` : ''}</h2></EuiTitle>
        {tank.retired_at && (
          <>
            <EuiSpacer size="xs" />
            <EuiBadge color="default" data-test-subj="tanks-detail-retired">{t('tanks.retired_since', { date: formatDateTime(tank.retired_at, { dateStyle: 'short' }) })}</EuiBadge>
          </>
        )}
        <EuiSpacer size="xs" />
        <TankQualificationBadge tank={tank} />
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiProgress value={fill} max={100} size="m" color={fillColor(fill)} label={t('tanks.fill')} valueText={formatPercent(fill)} />
        <EuiSpacer size="m" />
        <EuiDescriptionList
          type="column"
          compressed
          listItems={[
            { title: t('tanks.level'), description: `${litersText(tank.current_liters)} · ${kgText(tank.current_kg)}` },
            { title: t('tanks.capacity'), description: litersText(tank.capacity_liters) },
            { title: t('tanks.free'), description: litersText(tank.free_liters) },
            { title: t('tanks.sian_code'), description: tank.sian_code || '—' },
            { title: t('tanks.material'), description: tank.material || '—' },
            { title: t('tanks.location'), description: tank.location || '—' },
            { title: t('tanks.notes'), description: tank.notes || '—' },
          ]}
        />
        {(tank.warnings || []).length > 0 && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="warning" iconType="warning" title={t('tanks.warnings')} data-test-subj="tanks-detail-warnings">
              <ul>
                {tank.warnings.map((warning, index) => <li key={`${warning.code}-${index}`}>{warningText(t, warning)}</li>)}
              </ul>
            </EuiCallOut>
          </>
        )}
        <EuiSpacer size="l" />
        <EuiTitle size="xs"><h3>{t('tanks.owners')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        <EuiBasicTable
          tableCaption={t('tanks.owners')}
          items={owners}
          itemId="key"
          columns={ownerColumns}
          rowProps={(owner) => ({ 'data-test-subj': `tanks-owner-row-${owner.key}` })}
          noItemsMessage={t('tanks.no_owners')}
          data-test-subj="tanks-owners"
        />
        <EuiSpacer size="l" />
        <EuiTitle size="xs"><h3>{t('tanks.movements')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        {error && (
          <>
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="tanks-movements-error">
              <EuiButton size="s" color="danger" iconType="refresh" onClick={() => load()} css={target} data-test-subj="tanks-movements-retry">{t('tanks.retry')}</EuiButton>
            </EuiCallOut>
            <EuiSpacer size="s" />
          </>
        )}
        <EuiBasicTable
          tableCaption={t('tanks.movements')}
          items={movements}
          itemId="id"
          columns={movementColumns}
          loading={loading}
          rowProps={(movement) => ({ 'data-test-subj': `tanks-movement-row-${movement.id}` })}
          noItemsMessage={loading ? t('tanks.loading') : error ? t('tanks.movements_load_failed') : t('tanks.no_movements')}
          data-test-subj="tanks-movements"
        />
        {next && (
          <>
            <EuiSpacer size="s" />
            <EuiButtonEmpty size="s" onClick={() => load(next)} isLoading={loading} css={target} data-test-subj="tanks-movements-more">{t('tanks.more_movements')}</EuiButtonEmpty>
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj="tanks-detail-close">{t('tanks.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          {/* ADM-4 (fix round A1): the classifications of the tank's oil in the SIAN registry */}
          <EuiFlexItem grow={false}><SianTankClassificationsLink tank={tank} user={user} /></EuiFlexItem>
          {can(user, 'stock.admin') && (
            <EuiFlexItem grow={false}>
              {tank.retired_at ? (
                <EuiButton onClick={() => retire(false)} isLoading={retiring} isDisabled={offline.disabled} css={target} data-test-subj="tanks-unretire">{t('tanks.unretire')}</EuiButton>
              ) : (
                <EuiButton color="danger" onClick={() => retire(true)} isLoading={retiring} isDisabled={offline.disabled} css={target} data-test-subj="tanks-retire">{t('tanks.retire')}</EuiButton>
              )}
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
      {reversing && (
        <ReverseMovementModal
          movement={{ ...reversing, storage_tank: reversing.storage_tank ?? tank }}
          onCancel={() => setReversing(null)}
          onDone={(_answer, info) => {
            setReversing(null)
            addToast({ title: t('tanks.reversed_done'), text: info || undefined, color: 'success' })
            load()
            onChanged?.()
          }}
        />
      )}
    </EuiFlyout>
  )
}
