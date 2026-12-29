// The finished product and its labels: the tabs of ProductsPage, the `labels` section of the
// administrative rules, the composed label. The counter reuses labelsApi (articles, stock, movements).
export { default as LabelsPolicyPanel } from './LabelsPolicyPanel'
export { default as ArticlesTab } from './ArticlesTab'
export { default as TextsTab } from './TextsTab'
export { default as StockTab } from './StockTab'
export { default as PrintsTab, LabelPreview } from './PrintsTab'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './labelsApi'
