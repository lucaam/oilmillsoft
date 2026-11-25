import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiBasicTable, EuiButton, EuiButtonEmpty, EuiFlexGroup, EuiFlexItem, EuiSpacer, EuiText } from '@elastic/eui'
import { can } from '../../capabilities'
import { formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import ProductFlyout from './ProductFlyout'

// The tab "Articoli" of the by-products (docs/specs/amministrazione-sian-pacchetti.md §10.5): the
// articles with their kind, bag weight, classification and stock (`byprod-products-table`, rows
// `byprod-product-row-<code>`); the ADMINS (byproducts.classify) create them (`byprod-product-new`)
// and edit them with their classification (`byprod-product-edit`, ProductFlyout).
// Props: { user, products, onChanged() }
const CLASSIFICATION_COLORS = { unverified: 'warning', by_product: 'success', waste: 'danger' }

export default function ProductsTab({ user, products, onChanged }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(null) // { product|null }
  const canEdit = can(user, 'byproducts.classify')

  const columns = [
    { field: 'code', name: t('byproducts.columns.code') },
    { field: 'name', name: t('byproducts.columns.name') },
    { field: 'kind', name: t('byproducts.columns.kind'), render: (kind) => t(`byproducts.kinds.${kind}`) },
    { field: 'unit_weight_kg', name: t('byproducts.columns.unit_weight'), render: (value) => formatKg(value, 3) },
    {
      field: 'classification',
      name: t('byproducts.columns.classification'),
      render: (value) => <EuiBadge color={CLASSIFICATION_COLORS[value] ?? 'hollow'} data-test-subj="byprod-product-classification">{t(`byproducts.classifications.${value}`)}</EuiBadge>,
    },
    { name: t('byproducts.columns.stock'), render: (product) => `${t('byproducts.stock.units', { count: product.stock_units })} · ${formatKg(product.stock_kg)}` },
    {
      field: 'is_active',
      name: t('byproducts.columns.active'),
      render: (value) => (value ? t('byproducts.product.active_yes') : t('byproducts.product.active_no')),
    },
    ...(canEdit ? [{
      name: t('byproducts.columns.actions'),
      render: (product) => (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" iconType="pencil" onClick={() => setEditing({ product })} data-test-subj="byprod-product-edit">
            {t('byproducts.product.edit')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ),
    }] : []),
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('byproducts.product.scope_note')}</p></EuiText></EuiFlexItem>
        {canEdit && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton iconType="plusInCircle" onClick={() => setEditing({ product: null })} data-test-subj="byprod-product-new">
                {t('byproducts.product.new')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <EuiBasicTable
        items={products}
        columns={columns}
        noItemsMessage={t('byproducts.stock.no_products')}
        rowProps={(product) => ({ 'data-test-subj': `byprod-product-row-${product.code}` })}
        data-test-subj="byprod-products-table"
      />
      {editing && (
        <ProductFlyout
          product={editing.product}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged?.() }}
        />
      )}
    </>
  )
}
