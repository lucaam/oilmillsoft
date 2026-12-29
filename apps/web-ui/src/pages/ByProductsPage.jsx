import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Skeleton, Stack } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { errorText, loadProducts } from '../features/byproducts/byproductsApi'
import ProductsTab from '../features/byproducts/ProductsTab'
import ReportTab from '../features/byproducts/ReportTab'
import SalesTab from '../features/byproducts/SalesTab'
import StockTab from '../features/byproducts/StockTab'
import PomaceTab from '../features/pomace/PomaceTab'
import SpreadingTab from '../features/pomace/SpreadingTab'
import VegetationWaterTab from '../features/pomace/VegetationWaterTab'
import { onDataChanged } from '../lib/api'
import { ErrorAlert, Notice, Page, useTabParam } from '../ui'

// The by-products for the STAFF (can(user, 'byproducts.read')): the pit in bags (stock, sales with
// their fiscal document, articles, summary), then the pomace, the vegetation water and the
// spreading, which load their own data and never wait for the pit's articles. The pit never
// enters the SIAN register. Writes are online only; the `byproducts.` events reload.
const PIT_TABS = Object.freeze(['stock', 'sales', 'products', 'report'])
const OWN_DATA_TABS = Object.freeze({ pomace: PomaceTab, vegetation_water: VegetationWaterTab, spreading: SpreadingTab })
const TABS = Object.freeze([...PIT_TABS, ...Object.keys(OWN_DATA_TABS)])

export default function ByProductsPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  const [products, setProducts] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      setProducts(await loadProducts())
    } catch (err) {
      setError(errorText(err, 'byproducts.load_failed'))
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['byproducts.'], load), [load])

  const unverified = (products ?? []).filter((product) => product.is_active && product.classification === 'unverified')
  const OwnDataTab = OWN_DATA_TABS[tab]
  let content
  if (OwnDataTab) {
    content = <OwnDataTab user={user} />
  } else if (error && !products) {
    content = (
      <ErrorAlert error={error} data-test-subj="byprod-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="byprod-retry">
          {t('byproducts.retry')}
        </Button>
      </ErrorAlert>
    )
  } else if (!products) {
    content = <Stack gap="xs" data-test-subj="byprod-loading">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>
  } else if (tab === 'sales') {
    content = <SalesTab user={user} products={products} onChanged={load} />
  } else if (tab === 'products') {
    content = <ProductsTab user={user} products={products} onChanged={load} />
  } else if (tab === 'report') {
    content = <ReportTab />
  } else {
    content = <StockTab user={user} products={products} onChanged={load} />
  }

  return (
    <Page
      title={t('nav.byproducts')}
      description={t('byproducts.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`byproducts.tabs.${id}`), 'data-test-subj': `byprod-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="byproducts"
      data-test-subj="byprod-page"
    >
      {!OwnDataTab && unverified.length > 0 && (
        <Notice title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout">
          {t('byproducts.unverified_list', { codes: unverified.map((product) => product.code).join(', ') })}
        </Notice>
      )}
      {content}
    </Page>
  )
}
