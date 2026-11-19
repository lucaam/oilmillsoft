import PortalDetails from './PortalDetails'
import PortalPinForm from './PortalPinForm'
import usePortal from './usePortal'

// Slot of the customer portal (F5) under the public page of the QR (PublicWeighingPage): the
// receipt's PIN form, or the partita it opened. Contract: { token } of the QR's link. Owner: F5.
export default function CustomerPortal({ token }) {
  const portal = usePortal(token)
  if (!token) return null
  if (!portal.key) {
    return <PortalPinForm onUnlock={portal.unlock} unlocking={portal.unlocking} error={portal.error} notice={portal.notice} />
  }
  return (
    <PortalDetails
      data={portal.data}
      loading={portal.loading}
      error={portal.error}
      downloading={portal.downloading}
      onLogout={portal.logout}
      onReceipt={portal.downloadReceipt}
    />
  )
}
