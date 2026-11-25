import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the e-invoices (docs/specs/parere-ondata-g.md §3, decisions at the top: a page
// of its own), route /einvoices for the STAFF: WG-F builds it here, with its own tabs
// (`einvoice-tab-<id>`), for instance:
// - the documents by status (draft, generated, sent, delivered, issued_not_delivered, rejected)
//   with type (TD01, TD04, TD24, the self-invoice of the molenda in its own series), series,
//   number and date, and the warnings of §3.9 (invoice_late, deferred_late, courtesy_copy_required);
// - generating and sending with can(user, 'einvoice.issue'): the XML of the manual adapter
//   (manual_xml_v1, §3.7) downloaded by the STAFF with no-store, never under MEDIA;
// - importing the SdI receipts (RC, MC, NS, §3.4), with the errors of a rejection;
// - the void with can(user, 'einvoice.void'); a generated document is never edited (a TD04, or a
//   resend after an NS).
// The e-invoicing policy in "Regole amministrative" (EInvoicingPolicyPanel, einvoicing.policy).
// No personal data in the URL or in localStorage; `onDataChanged(['einvoice.'])`. Until then it
// calls no API.
export default function EInvoicesPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="document"
      title={<h2>{t('nav.einvoices')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="einvoice-placeholder"
    />
  )
}
