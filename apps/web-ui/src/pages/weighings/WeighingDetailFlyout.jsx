import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Divider, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import useLayoutMode from '../../hooks/useLayoutMode'
import { formatDateTime, formatEuro, formatPricePerKg, formatWeight } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { FormDrawer, Notice, iconNode } from '../../ui'
import PriceEditor from './PriceEditor'
import WeightsEditor from './WeightsEditor'
import { canEditPrice, canEditWeights, priceSourceOf } from './weighingModel'
import { SyncBadge, WeighingStatusBadge } from './WeighingBadges'

function DetailList({ items, cols = { base: 1, xs: 2 } }) {
  return (
    <SimpleGrid component="dl" cols={cols} spacing="sm" verticalSpacing="xs" m={0}>
      {items.map((item) => (
        <Box key={item.title} data-test-subj={item.testSubj}>
          <Text component="dt" size="xs" c="dimmed">{item.title}</Text>
          <Text component="dd" size="sm" m={0}>{item.description}</Text>
        </Box>
      ))}
    </SimpleGrid>
  )
}

const kg = (value) => (value === null || value === undefined || value === '' ? '—' : `${formatWeight(value)} kg`)

// The whole weighing in one place: what the row cannot show on a tablet or a phone, the price
// editor and every action of the row as a labelled button. `actions`: [{ id, label, icon, color,
// primary, onClick, onlineOnly, isDisabled, isLoading, testSubj }], the row's own; a button's
// subject is `weighing-detail-<id>`, or `testSubj` for the actions of the features (`receipt-open`,
// `prov-open`: the same subject as in the row). `children` go under the details.
export default function WeighingDetailFlyout({ weighing, perms, actions = [], onClose, onPriceSaved, onWeightsSaved, children = null }) {
  const { t } = useTranslation()
  const { layout } = useLayoutMode()
  const phone = layout === 'phone'
  const sourceLabel = weighing.source_key ? t(`public_weighing.source_${weighing.source_key}`) : '—'
  const partita = weighing.queue_ticket_id
    ? t('weighings_lifecycle.partita', { number: weighing.queue_ticket_number ?? weighing.queue_ticket_id, status: weighing.queue_ticket_status ? t(`offline.queue_status.${weighing.queue_ticket_status}`) : '—' })
    : t('weighings_lifecycle.no_partita')

  const weights = [
    { title: t('weighings.gross'), description: kg(weighing.gross_kg) },
    { title: t('weighings.tare_kg'), description: kg(weighing.tare_kg) },
    { title: t('weighings.box_count'), description: weighing.box_count ?? '—' },
    { title: t('weighings.net_kg'), description: kg(weighing.net_kg) },
  ]
  const unmatched = !weighing.customer ? weighing.raw?.unmatched_customer_code : null
  const details = [
    { title: t('weighings.customer'), description: weighing.customer_label || '—' },
    ...(unmatched ? [{ title: t('weighings_lifecycle.unmatched_code_title'), description: unmatched }] : []),
    { title: t('weighings.occurred_at'), description: formatDateTime(weighing.occurred_at) },
    { title: t('weighings.source'), description: sourceLabel },
    { title: t('weighings.movement_type'), description: t(weighing.movement_key === 'exit' ? 'weighings.type_exit' : 'weighings.type_entry') },
    { title: t('weighings_lifecycle.partita_title'), description: partita },
  ]
  if (weighing.is_validated && weighing.validated_by_username) {
    details.push({ title: t('weighings_lifecycle.validated_title'), description: `${formatDateTime(weighing.validated_at)} · ${weighing.validated_by_username}` })
  }
  if (weighing.receipt_number) details.push({ title: t('weighings_lifecycle.receipt_title'), description: weighing.receipt_number })
  // a customer's DDT that can no longer change has no action naming it: shown here, read-only
  const document = weighing.customer_document
  if (weighing.customer_document_editable === false && document?.number) {
    details.push({
      title: t('weighings_lifecycle.customer_document_title'),
      description: document.date ? t('weighings_lifecycle.customer_document', { number: document.number, date: formatDateTime(`${document.date}T12:00:00`, { dateStyle: 'short' }) }) : document.number,
      testSubj: 'weighing-detail-customer-document',
    })
  }

  const editablePrice = canEditPrice(perms, weighing)
  const priceSource = priceSourceOf(weighing)
  // the 412 of a price lives here: it stays while the reload brings the new version to the editor
  const [priceConflict, setPriceConflict] = useState(null)
  const [conflictOf, setConflictOf] = useState(weighing.id)
  if (conflictOf !== weighing.id) {
    // another weighing in the same drawer: the message was about the previous one
    setConflictOf(weighing.id)
    setPriceConflict(null)
  }

  const [editingWeights, setEditingWeights] = useState(false)
  const editableWeights = canEditWeights(perms, weighing)

  const footer = (
    <Group justify="flex-end">
      <Button variant="default" onClick={onClose} data-test-subj="weighing-detail-close">{t('weighings_lifecycle.close')}</Button>
    </Group>
  )

  return (
    <FormDrawer
      title={weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}
      onClose={onClose}
      footer={footer}
      data-test-subj="weighing-detail-flyout"
    >
      <Group gap="xs">
        <WeighingStatusBadge weighing={weighing} />
        {weighing.sync && <SyncBadge state={weighing.sync} />}
      </Group>
      <Stack gap="md" data-test-subj="weighing-detail-list">
        <DetailList items={details} />
        <Paper withBorder p="sm">
          <DetailList items={weights} cols={{ base: 2, xs: 4 }} />
        </Paper>
        {editableWeights && !editingWeights && (
          <Group>
            <OnlineOnly>
              <Button variant="subtle" size="xs" onClick={() => setEditingWeights(true)} data-test-subj="weighing-weights-edit">
                {t('weighings_lifecycle.weights_edit')}
              </Button>
            </OnlineOnly>
          </Group>
        )}
        {editableWeights && editingWeights && (
          <WeightsEditor
            key={weighing.id}
            weighing={weighing}
            onCancel={() => setEditingWeights(false)}
            onSaved={(result) => {
              if (!result?.conflict) setEditingWeights(false)
              onWeightsSaved?.(result)
            }}
          />
        )}
      </Stack>
      {children}
      {perms.price && !weighing.provisional && (
        <Stack gap="sm">
          <Divider />
          <Title order={4}>{t('weighings.price_column')}</Title>
          {priceConflict && (
            <Notice
              tone="warning"
              title={priceConflict}
              withCloseButton
              onClose={() => setPriceConflict(null)}
              data-test-subj="weighing-price-conflict"
            >
              {t('weighings_lifecycle.price_conflict_hint')}
            </Notice>
          )}
          {editablePrice ? (
            // one editor per weighing: it follows the server's new versions without throwing an
            // edit in progress away
            <PriceEditor key={weighing.id} weighing={weighing} onSaved={onPriceSaved} onConflict={setPriceConflict} />
          ) : (
            <Box data-test-subj="weighing-price-readonly">
              <Text size="sm">
                {weighing.applied_price_per_kg == null ? '—' : formatPricePerKg(weighing.applied_price_per_kg)}
                {weighing.amount ? ` · ${formatEuro(weighing.amount)}` : ''}
              </Text>
              {priceSource && <Text size="xs" c="dimmed" data-test-subj="weighing-price-source">{t(`weighings_lifecycle.price_source_${priceSource}`)}</Text>}
              {weighing.is_validated && <Text size="xs" c="dimmed">{t('weighings_lifecycle.price_validated_admins')}</Text>}
            </Box>
          )}
        </Stack>
      )}
      {actions.length > 0 && (
        <>
          <Divider />
          <Group gap="sm" wrap="wrap" grow={phone} data-test-subj="weighing-detail-actions">
            {actions.map((action) => {
              const button = (
                <Button
                  key={action.id}
                  variant={action.primary ? 'filled' : 'light'}
                  color={action.color}
                  leftSection={iconNode(action.icon, 16) ?? undefined}
                  fullWidth={phone}
                  disabled={action.isDisabled}
                  loading={action.isLoading}
                  onClick={action.onClick}
                  data-test-subj={action.testSubj || `weighing-detail-${action.id}`}
                >
                  {action.label}
                </Button>
              )
              return action.onlineOnly ? <OnlineOnly key={action.id}>{button}</OnlineOnly> : button
            })}
          </Group>
        </>
      )}
    </FormDrawer>
  )
}
