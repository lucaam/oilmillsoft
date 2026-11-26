import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the own account (docs/specs/parere-ondata-h.md §1, decisions at the top: a page of
// its own), route /purchases for the STAFF: WH-P builds it here, with its own tabs
// (`purchases-tab-<id>`, `?tab=`), for instance:
// - the contracts (PurchaseContract with its prices by date; contracts, prices and the approval
//   of a valuation with can(user, 'purchases.prices'), ADMINS);
// - the olive intakes (OliveIntake of a validated `own` weighing: supplier, contract, kg, the
//   valuation `open` -> `priced` -> `approved`) and the own partite (account `own`, no customer);
// - the bulk oil purchases (OilPurchase, C0/C1/C2) and sales (BulkOilSale, S1/S2/S3, S4, S5);
// - the supplier documents (PurchaseDocument) and the payments to the suppliers (SupplierPayment,
//   can(user, 'supplier_payments.write'); the void follows supplier_payment_void_roles:
//   can(user, 'supplier_payments.void')).
// Writes with can(user, 'purchases.write'); the own-account policy in "Regole amministrative"
// (features/purchases OwnAccountPolicyPanel, own_account.policy). Refusals and warnings by code
// (§1.4); the slots of the package are listed in features/purchases/index.js. Until then it calls
// no API.
export default function PurchasesPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="briefcase"
      title={<h2>{t('nav.purchases')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="purchases-placeholder"
    />
  )
}
