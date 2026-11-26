import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiButton, EuiCallOut, EuiPageTemplate, EuiSpacer } from '@elastic/eui'
import { can } from '../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import OnlineOnly from '../offline/OnlineOnly'
import EInvoiceFlyout from '../features/einvoicing/EInvoiceFlyout'
import EInvoicesList from '../features/einvoicing/EInvoicesList'
import NewEInvoiceFlyout from '../features/einvoicing/NewEInvoiceFlyout'
import ReceiptsUploadModal from '../features/einvoicing/ReceiptsUploadModal'
import RtDocumentFlyout from '../features/einvoicing/RtDocumentFlyout'
import { TAB_IDS } from '../features/einvoicing/einvoicingApi'

// The e-invoices (docs/specs/parere-ondata-g.md §3), route /einvoices for the STAFF
// (`einvoice-page`), one tab each (`einvoice-tab-<id>`, `?tab=`): "Bozze" (drafts), "Emesse e
// inviate" (generated, sent, delivered, issued without delivery), "Esiti e scarti" (rejected by the
// SdI, discarded), "Tutte". An e-invoice opens in its flyout (`?einvoice=<id>`: an id, never a
// name). With can(user, 'einvoice.issue'), online only: a new draft (`einvoice-new-open`), the SdI
// receipts imported by hand (`einvoice-receipts-open`), a commercial document of the cash register
// (`einvoice-rt-open`). The other screens open an e-invoice with /einvoices?tab=all&einvoice=<id>
// (EInvoiceLink). The adapter is the manual one (`einvoice-manual-notice`): the office
// downloads the XML and uploads it to the SdI itself; nothing is ever sent to a provider from
// here. The e-invoicing policy is in "Regole amministrative" (EInvoicingPolicyPanel); the mill's
// FatturaPA data in the settings (MillEInvoiceDataPanel); the customer's in its flyout
// (CustomerEInvoicePanel). The lists reload on the `einvoice.` events.
export default function EInvoicesPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  const [receipts, setReceipts] = useState(false)
  const [rt, setRt] = useState(false)
  const [warnings, setWarnings] = useState({}) // { [id]: warnings of the answer that opened it }
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey((value) => value + 1), [])
  const canIssue = can(user, 'einvoice.issue')
  const tab = TAB_IDS.includes(params.get('tab')) ? params.get('tab') : TAB_IDS[0]
  const openId = /^\d+$/.test(params.get('einvoice') || '') ? Number(params.get('einvoice')) : null

  const update = useCallback((change) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    for (const [key, value] of Object.entries(change)) {
      if (value === null || value === undefined) next.delete(key)
      else next.set(key, String(value))
    }
    return next
  }, { replace: true }), [setParams])
  const selectTab = (next) => update({ tab: next })
  const open = useCallback((id, answerWarnings) => {
    if (answerWarnings) setWarnings((previous) => ({ ...previous, [id]: answerWarnings }))
    update({ einvoice: id })
  }, [update])
  const close = () => update({ einvoice: null })

  return (
    <div data-test-subj="einvoice-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.einvoices')}
        description={t('einvoicing.page.description')}
        rightSideItems={canIssue ? [
          <OnlineOnly key="new" showReason={false}>
            <EuiButton fill iconType="plusInCircle" onClick={() => setCreating(true)} css={target} data-test-subj="einvoice-new-open">{t('einvoicing.page.new')}</EuiButton>
          </OnlineOnly>,
          <OnlineOnly key="receipts" showReason={false}>
            <EuiButton iconType="importAction" onClick={() => setReceipts(true)} css={target} data-test-subj="einvoice-receipts-open">{t('einvoicing.page.receipts')}</EuiButton>
          </OnlineOnly>,
          <OnlineOnly key="rt" showReason={false}>
            <EuiButton iconType="tableDensityNormal" onClick={() => setRt(true)} css={target} data-test-subj="einvoice-rt-open">{t('einvoicing.page.rt')}</EuiButton>
          </OnlineOnly>,
        ] : undefined}
        tabs={TAB_IDS.map((id) => ({
          label: t(`einvoicing.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `einvoice-tab-${id}`,
          css: target,
        }))}
      />
      <EuiPageTemplate.Section>
        <EuiCallOut size="s" iconType="iInCircle" title={t('einvoicing.page.manual_notice')} data-test-subj="einvoice-manual-notice" />
        <EuiSpacer size="m" />
        <EInvoicesList user={user} tab={tab} onOpen={open} reloadKey={reloadKey} />
      </EuiPageTemplate.Section>
      {openId && (
        <EInvoiceFlyout
          key={openId}
          id={openId}
          user={user}
          initialWarnings={warnings[openId] ?? []}
          onClose={close}
          onOpen={open}
          onChanged={reload}
        />
      )}
      {creating && (
        <NewEInvoiceFlyout
          user={user}
          onClose={() => setCreating(false)}
          onOpen={(id) => {
            // the e-invoice that already bills a partita: in the tab "Tutte", whatever its state
            setCreating(false)
            update({ tab: 'all', einvoice: id })
          }}
          onCreated={(draft) => {
            setCreating(false)
            reload()
            if (tab !== 'drafts' && tab !== 'all') update({ tab: 'drafts', einvoice: draft.id })
            else update({ einvoice: draft.id })
            setWarnings((previous) => ({ ...previous, [draft.id]: draft.warnings ?? [] }))
          }}
        />
      )}
      {receipts && <ReceiptsUploadModal onClose={() => setReceipts(false)} onImported={reload} />}
      {rt && <RtDocumentFlyout user={user} onClose={() => setRt(false)} />}
    </div>
  )
}
