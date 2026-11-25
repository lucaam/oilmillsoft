import { useTranslation } from 'react-i18next'
import { EuiEmptyPrompt } from '@elastic/eui'

// The "Acque di vegetazione" tab of the by-products page (docs/specs/parere-ondata-g.md §2.3,
// §2.4; on /byproducts?tab=vegetation_water): the vegetation water and the wet pomace, in m³.
// - the containers (VegetationWaterContainer: code, volume, municipality, the storage notice)
//   with their FIFO age (warning at av_storage_warning_days, AV_STORAGE_OVER_30_DAYS);
// - the movements: the estimate or the measure of each milling, the exits (to spreading, or as
//   `waste` with EER and FIR: `fir_required`), `stock_negative` on the physical stock.
// Owner: WG-S.
// Contract: { user }
//   mounted by ByProductsPage while its tab `byprod-tab-vegetation_water` is open, never waiting
//   for the pit's articles; its own data, loading, empty and error states through lib/api.js;
//   writes with can(user, 'byproducts.pomace'); onDataChanged(['pomace.', 'spreading.']).
// Today (G0): the placeholder `vegwater-placeholder`, no API call.
export default function VegetationWaterTab() {
  const { t } = useTranslation()
  return (
    <EuiEmptyPrompt
      iconType="layers"
      title={<h2>{t('byproducts.tabs.vegetation_water')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="vegwater-placeholder"
    />
  )
}
