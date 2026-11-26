// The slots of the finished-product package (WH-E, docs/specs/parere-ondata-h.md §4), with their
// mount points. Owner: WH-E; the page is pages/ProductsPage.jsx (route /products, STAFF), the
// translations the `labels` block (_owner WH-E). WH-R reuses its articles, lots and stock at the
// counter (labelsApi: loadArticles, loadStock, recordMovement).
// - LabelsPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-labels` of
//   AdminPoliciesPage (the `labels` section, H0-7).
// - ArticlesTab, TextsTab, StockTab, PrintsTab  { user }: the tabs of ProductsPage.
// - LabelPreview  { content }: a composed label (the `content` of a preview or of a print).
// Capabilities (src/capabilities.js, H0-8): labels.write and labels.print (STAFF), labels.policy
// (ADMINS: also the confirmation of a text, `verified`); the reversal of a movement stock.adjust.
export { default as LabelsPolicyPanel } from './LabelsPolicyPanel'
export { default as ArticlesTab } from './ArticlesTab'
export { default as TextsTab } from './TextsTab'
export { default as StockTab } from './StockTab'
export { default as PrintsTab, LabelPreview } from './PrintsTab'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './labelsApi'
