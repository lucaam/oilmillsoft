import PortalDetails from './PortalDetails'
import PortalPinForm from './PortalPinForm'
import usePortal from './usePortal'

// The customer portal under the public page of the QR: the receipt's PIN form, or the partita
// it opened. `token` is the QR link's; another token gets a fresh portal.
export default function CustomerPortal({ token }) {
  if (!token) return null
  return <Portal key={token} token={token} />
}

function Portal({ token }) {
  const portal = usePortal(token)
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
