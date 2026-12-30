import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Stack, Text } from '@mantine/core'
import { IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, StatusBadge } from '../../ui'
import ProductFlyout from './ProductFlyout'

// The articles with their kind, bag weight, classification and stock; the ADMINS
// (byproducts.classify) create them and edit them with their classification.
const CLASSIFICATION_TONES = { unverified: 'warning', by_product: 'success', waste: 'danger' }

export default function ProductsTab({ user, products, onChanged }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(null) // { product|null }
  const canEdit = can(user, 'byproducts.classify')

  const columns = [
    { field: 'code', name: t('byproducts.columns.code') },
    { field: 'name', name: t('byproducts.columns.name') },
    { field: 'kind', name: t('byproducts.columns.kind'), render: (kind) => t(`byproducts.kinds.${kind}`) },
    { field: 'unit_weight_kg', name: t('byproducts.columns.unit_weight'), align: 'right', render: (value) => formatKg(value, 3) },
    {
      field: 'classification',
      name: t('byproducts.columns.classification'),
      render: (value) => (
        <StatusBadge tone={CLASSIFICATION_TONES[value] ?? 'neutral'} data-test-subj="byprod-product-classification">{t(`byproducts.classifications.${value}`)}</StatusBadge>
      ),
    },
    { name: t('byproducts.columns.stock'), align: 'right', render: (product) => `${t('byproducts.stock.units', { count: product.stock_units })} · ${formatKg(product.stock_kg)}` },
    {
      field: 'is_active',
      name: t('byproducts.columns.active'),
      render: (value) => (value ? t('byproducts.product.active_yes') : t('byproducts.product.active_no')),
    },
  ]
  const actions = canEdit ? [{
    name: t('byproducts.product.edit'),
    render: (product) => (
      <OnlineOnly showReason={false}>
        <Button size="xs" variant="subtle" leftSection={<IconPencil size={14} />} onClick={() => setEditing({ product })} data-test-subj="byprod-product-edit">
          {t('byproducts.product.edit')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" wrap="nowrap">
        <Text size="sm" c="dimmed">{t('byproducts.product.scope_note')}</Text>
        {canEdit && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setEditing({ product: null })} data-test-subj="byprod-product-new">
              {t('byproducts.product.new')}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj="byprod-products-table">
        <DataTable
          items={products}
          columns={columns}
          actions={actions}
          searchable={false}
          stickyHeader={false}
          caption={t('byproducts.tabs.products')}
          noItemsMessage={t('byproducts.stock.no_products')}
          rowProps={(product) => ({ 'data-test-subj': `byprod-product-row-${product.code}` })}
        />
      </Box>
      {editing && (
        <ProductFlyout
          product={editing.product}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged?.() }}
        />
      )}
    </Stack>
  )
}
