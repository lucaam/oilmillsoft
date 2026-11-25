import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiButton, EuiCallOut, EuiPageTemplate, EuiSkeletonText, EuiSpacer } from '@elastic/eui'
import { loadProducts, errorText } from '../features/byproducts/byproductsApi'
import ProductsTab from '../features/byproducts/ProductsTab'
import ReportTab from '../features/byproducts/ReportTab'
import SalesTab from '../features/byproducts/SalesTab'
import StockTab from '../features/byproducts/StockTab'
import PomaceTab from '../features/pomace/PomaceTab'
import SpreadingTab from '../features/pomace/SpreadingTab'
import VegetationWaterTab from '../features/pomace/VegetationWaterTab'
import { onDataChanged } from '../lib/api'

// The by-products (ADM-6, docs/specs/amministrazione-sian-pacchetti.md §10.3, §10.5, with the
// domain opinion of wave F §3), route /byproducts for the STAFF (can(user, 'byproducts.read')):
// the pit in bags, its stock and its sales with the fiscal document. Tabs (`?tab=`):
// - "Giacenza" (`byprod-tab-stock`): the stock per article and its movements; the production
//   with byproducts.write, adjustments and reversals with can(user, 'stock.adjust');
// - "Vendite" (`byprod-tab-sales`): the sales with their document; a new sale with
//   byproducts.write, the void with byproducts.void;
// - "Articoli" (`byprod-tab-products`): the articles and their classification (byproducts.classify);
// - "Riepilogo" (`byprod-tab-report`): the kg of pit sold per period.
// While an active article is not verified as a by-product (art. 184-bis, Allegato X) the pit's
// tabs show `byprod-unverified-callout`. The pit never enters the SIAN register. Online only for
// the writes; `onDataChanged(['byproducts.'])` reloads.
// Next to the pit, the tabs of WG-S (docs/specs/parere-ondata-g.md §2, decisions at the top),
// each a slot of features/pomace with the contract { user } that loads its own data: "Sansa"
// (`byprod-tab-pomace`), "Acque di vegetazione" (`byprod-tab-vegetation_water`) and
// "Spandimento" (`byprod-tab-spreading`). They never wait for the pit's articles: their
// loading, their error and the unverified callout are the pit's tabs' only.
const PIT_TABS = Object.freeze(['stock', 'sales', 'products', 'report'])
const SLOT_TABS = Object.freeze({ pomace: PomaceTab, vegetation_water: VegetationWaterTab, spreading: SpreadingTab })
const TABS = Object.freeze([...PIT_TABS, ...Object.keys(SLOT_TABS)])

export default function ByProductsPage({ user }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'stock'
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
  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    return updated
  }, { replace: true })

  const Slot = SLOT_TABS[tab]
  let content
  if (Slot) {
    content = <Slot user={user} />
  } else if (error && !products) {
    content = (
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="byprod-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="byprod-retry">{t('byproducts.retry')}</EuiButton>
      </EuiCallOut>
    )
  } else if (!products) {
    content = <EuiSkeletonText lines={6} data-test-subj="byprod-loading" />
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
    <div data-test-subj="byprod-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.byproducts')}
        description={t('byproducts.description')}
        tabs={TABS.map((id) => ({
          label: t(`byproducts.tabs.${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `byprod-tab-${id}`,
        }))}
      />
      <EuiPageTemplate.Section>
        {!Slot && unverified.length > 0 && (
          <>
            <EuiCallOut color="warning" iconType="warning" title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout">
              <p>{t('byproducts.unverified_list', { codes: unverified.map((product) => product.code).join(', ') })}</p>
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}
        {content}
      </EuiPageTemplate.Section>
    </div>
  )
}
