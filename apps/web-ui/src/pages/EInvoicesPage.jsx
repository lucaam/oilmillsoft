import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Button, Tooltip } from '@mantine/core'
import { IconCash, IconFileImport, IconInfoCircle, IconPlus } from '@tabler/icons-react'
import { can } from '../capabilities'
import OnlineOnly from '../offline/OnlineOnly'
import { Page, StatusBadge } from '../ui'
import EInvoiceFlyout from '../features/einvoicing/EInvoiceFlyout'
import EInvoicesList from '../features/einvoicing/EInvoicesList'
import NewEInvoiceFlyout from '../features/einvoicing/NewEInvoiceFlyout'
import ReceiptsUploadModal from '../features/einvoicing/ReceiptsUploadModal'
import RtDocumentFlyout from '../features/einvoicing/RtDocumentFlyout'
import { TAB_IDS } from '../features/einvoicing/einvoicingApi'

// The e-invoices of the STAFF, one tab each (`?tab=`): drafts, issued and sent, outcomes and
// rejections, all. An e-invoice opens in its drawer (`?einvoice=<id>`: an id, never a name; the
// other screens link here with EInvoiceLink). With can(user, 'einvoice.issue'), online only: a new
// draft, the SdI receipts imported by hand, a commercial document of the cash register. The
// adapter is the manual one: the office downloads the XML and uploads it to the SdI itself.
export default function EInvoicesPage({ user }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(null) // the new draft's initial values ({} for none), or null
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
  const open = useCallback((id, answerWarnings) => {
    if (answerWarnings) setWarnings((previous) => ({ ...previous, [id]: answerWarnings }))
    update({ einvoice: id })
  }, [update])
  const close = () => update({ einvoice: null })

  const actions = canIssue ? (
    <>
      <OnlineOnly showReason={false}>
        <Button variant="default" leftSection={<IconCash size={16} />} onClick={() => setRt(true)} data-test-subj="einvoice-rt-open">{t('einvoicing.page.rt')}</Button>
      </OnlineOnly>
      <OnlineOnly showReason={false}>
        <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setReceipts(true)} data-test-subj="einvoice-receipts-open">
          {t('einvoicing.page.receipts')}
        </Button>
      </OnlineOnly>
      <OnlineOnly showReason={false}>
        <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating({})} data-test-subj="einvoice-new-open">{t('einvoicing.page.new')}</Button>
      </OnlineOnly>
    </>
  ) : null

  return (
    <Page
      title={t('nav.einvoices')}
      badge={(
        // the adapter is the manual one: nothing leaves the mill by itself
        <Tooltip label={t('einvoicing.page.manual_notice')}>
          <StatusBadge tone="info" variant="outline" leftSection={<IconInfoCircle size={12} />} tabIndex={0} data-test-subj="einvoice-manual-notice">
            {t('einvoicing.page.manual_badge')}
          </StatusBadge>
        </Tooltip>
      )}
      description={t('einvoicing.page.description')}
      help="einvoices"
      actions={actions}
      tabs={TAB_IDS.map((id) => ({ value: id, label: t(`einvoicing.page.tab_${id}`), 'data-test-subj': `einvoice-tab-${id}` }))}
      tab={tab}
      onTabChange={(next) => update({ tab: next })}
      data-test-subj="einvoice-page"
    >
      <EInvoicesList key={tab} user={user} tab={tab} onOpen={open} reloadKey={reloadKey} />
      {openId && (
        <EInvoiceFlyout
          key={openId}
          id={openId}
          user={user}
          initialWarnings={warnings[openId] ?? []}
          onClose={close}
          onOpen={open}
          onChanged={reload}
          onReplace={(discarded) => {
            update({ einvoice: null })
            setCreating({ source: discarded.source, customerId: discarded.customer_id, replacesId: discarded.id })
          }}
        />
      )}
      {creating && (
        <NewEInvoiceFlyout
          user={user}
          initial={creating}
          onClose={() => setCreating(null)}
          onOpen={(id) => {
            // the e-invoice that already bills a partita: in the tab "Tutte", whatever its state
            setCreating(null)
            update({ tab: 'all', einvoice: id })
          }}
          onCreated={(draft) => {
            setCreating(null)
            reload()
            if (tab !== 'drafts' && tab !== 'all') update({ tab: 'drafts', einvoice: draft.id })
            else update({ einvoice: draft.id })
            setWarnings((previous) => ({ ...previous, [draft.id]: draft.warnings ?? [] }))
          }}
        />
      )}
      {receipts && <ReceiptsUploadModal onClose={() => setReceipts(false)} onImported={reload} />}
      {rt && <RtDocumentFlyout user={user} onClose={() => setRt(false)} />}
    </Page>
  )
}
