import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the finished product (docs/specs/parere-ondata-h.md §4, decisions at the top),
// route /products for the STAFF: WH-E builds it here, with its own tabs (`products-tab-<id>`,
// `?tab=`), for instance:
// - the articles (ProductArticle: code, name, category, format, and the label data of §4.2);
// - the label texts (CategoryLabelText, OriginLabelText: none seeded, `verified=False` until the
//   owner confirms them) and the templates (LabelTemplate, versioned);
// - the prints from a lot (LabelPrint, a frozen snapshot: a reprint is identical;
//   can(user, 'labels.print'));
// - the finished-goods stock by lot and format (FinishedGoodsMovement: production, exits,
//   returns in quarantine, emptying, breakage).
// Writes with can(user, 'labels.write'); the labels policy in "Regole amministrative"
// (features/labels LabelsPolicyPanel, labels.policy). The bottling page keeps the requests, the
// lots and the DDT. Until then it calls no API.
export default function ProductsPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="archive"
      title={<h2>{t('nav.products')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="products-placeholder"
    />
  )
}
