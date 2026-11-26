import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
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
  EuiHorizontalRule,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { formatDateTime, formatEuro, formatNumber, formatPricePerKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import PriceEditor from './PriceEditor'
import { canEditPrice } from './weighingModel'
import { SyncBadge, StatusBadge } from './WeighingBadges'

const kg = (value) => (value === null || value === undefined || value === '' ? '—' : `${formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`)

// The whole weighing in one place (docs/specs/fase-2-ux-offline.md §2.3, §2.4): what the row
// cannot show on a tablet or a phone, the price editor (out of the table cell) and every action
// of the row as a labelled button. `actions` are the page's own: [{ id, label, icon, color,
// onClick, onlineOnly, isDisabled, isLoading, testSubj }], the same ones the row offers; the
// button's data-test-subj is `weighing-detail-<id>`, or `testSubj` for the Phase 2 slots
// (`receipt-open`, `prov-open`: the same subject as in the row). `children`: the slots of the
// packages under the details (WH-P WeighingAccountPanel: the account, own or third party).
export default function WeighingDetailFlyout({ weighing, perms, actions = [], onClose, onPriceSaved, children = null }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const big = touch || layout === 'phone'
  const touchCss = big ? TOUCH_TARGET : undefined
  const sourceLabel = weighing.source_key ? t(`public_weighing.source_${weighing.source_key}`) : '—'
  const partita = weighing.queue_ticket_id
    ? t('weighings_lifecycle.partita', { number: weighing.queue_ticket_number ?? weighing.queue_ticket_id, status: weighing.queue_ticket_status ? t(`offline.queue_status.${weighing.queue_ticket_status}`) : '—' })
    : t('weighings_lifecycle.no_partita')

  const details = [
    { title: t('weighings.customer'), description: weighing.customer_label || '—' },
    { title: t('weighings.occurred_at'), description: formatDateTime(weighing.occurred_at) },
    { title: t('weighings.gross'), description: kg(weighing.gross_kg) },
    { title: t('weighings.tare_kg'), description: kg(weighing.tare_kg) },
    { title: t('weighings.box_count'), description: weighing.box_count ?? '—' },
    { title: t('weighings.net_kg'), description: kg(weighing.net_kg) },
    { title: t('weighings.source'), description: sourceLabel },
    { title: t('weighings.movement_type'), description: t(weighing.movement_key === 'exit' ? 'weighings.type_exit' : 'weighings.type_entry') },
    { title: t('weighings_lifecycle.partita_title'), description: partita },
  ]
  if (weighing.is_validated && weighing.validated_by_username) {
    details.push({ title: t('weighings_lifecycle.validated_title'), description: `${formatDateTime(weighing.validated_at)} · ${weighing.validated_by_username}` })
  }
  if (weighing.receipt_number) details.push({ title: t('weighings_lifecycle.receipt_title'), description: weighing.receipt_number })

  const editablePrice = canEditPrice(perms, weighing)
  // the 412 of a price lives here: it stays while the reload brings the new version to the editor
  const [priceConflict, setPriceConflict] = useState(null)
  const [conflictOf, setConflictOf] = useState(weighing.id)
  if (conflictOf !== weighing.id) {
    // another weighing in the same flyout: the message was about the previous one
    setConflictOf(weighing.id)
    setPriceConflict(null)
  }
  return (
    <EuiFlyout
      onClose={onClose}
      size={big ? '100%' : 'm'}
      maxWidth={big ? false : undefined}
      ownFocus
      aria-labelledby="weighing-detail-title"
      data-test-subj="weighing-detail-flyout"
    >
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m">
          <h2 id="weighing-detail-title">
            {weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}
          </h2>
        </EuiTitle>
        <EuiSpacer size="s" />
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          <EuiFlexItem grow={false}><StatusBadge weighing={weighing} /></EuiFlexItem>
          {weighing.sync && <EuiFlexItem grow={false}><SyncBadge state={weighing.sync} /></EuiFlexItem>}
        </EuiFlexGroup>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiDescriptionList type={layout === 'phone' ? 'row' : 'column'} compressed listItems={details} data-test-subj="weighing-detail-list" />
        {children}
        {perms.price && !weighing.provisional && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('weighings.price_column')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {priceConflict && (
              <>
                <EuiCallOut
                  size="s"
                  color="warning"
                  iconType="warning"
                  title={priceConflict}
                  onDismiss={() => setPriceConflict(null)}
                  data-test-subj="weighing-price-conflict"
                >
                  <p>{t('weighings_lifecycle.price_conflict_hint')}</p>
                </EuiCallOut>
                <EuiSpacer size="s" />
              </>
            )}
            {editablePrice ? (
              // one editor per weighing: it follows the server's new versions itself, without
              // throwing away an edit in progress
              <PriceEditor key={weighing.id} weighing={weighing} onSaved={onPriceSaved} onConflict={setPriceConflict} />
            ) : (
              <EuiText size="s" data-test-subj="weighing-price-readonly">
                <p>
                  {formatPricePerKg(weighing.applied_price_per_kg)}
                  {weighing.amount ? ` · ${formatEuro(weighing.amount)}` : ''}
                </p>
                {weighing.is_validated && <p><EuiText size="xs" color="subdued" component="span">{t('weighings_lifecycle.price_validated_admins')}</EuiText></p>}
              </EuiText>
            )}
          </>
        )}
        {actions.length > 0 && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiFlexGroup gutterSize="s" wrap responsive={false} direction={layout === 'phone' ? 'column' : 'row'} data-test-subj="weighing-detail-actions">
              {actions.map((action) => {
                const button = (
                  <EuiButton
                    size={big ? 'm' : 's'}
                    iconType={action.icon}
                    color={action.color ?? 'primary'}
                    fill={action.primary}
                    fullWidth={layout === 'phone'}
                    isDisabled={action.isDisabled}
                    isLoading={action.isLoading}
                    onClick={action.onClick}
                    data-test-subj={action.testSubj || `weighing-detail-${action.id}`}
                    css={touchCss}
                  >
                    {action.label}
                  </EuiButton>
                )
                return (
                  <EuiFlexItem grow={false} key={action.id}>
                    {action.onlineOnly ? <OnlineOnly>{button}</OnlineOnly> : button}
                  </EuiFlexItem>
                )
              })}
            </EuiFlexGroup>
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiButtonEmpty size={big ? 'm' : 's'} onClick={onClose} data-test-subj="weighing-detail-close" css={touchCss}>{t('weighings_lifecycle.close')}</EuiButtonEmpty>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
