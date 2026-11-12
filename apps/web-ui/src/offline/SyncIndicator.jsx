// Connection state in the header (docs/specs/fase-2-ux-offline.md §3.7), mounted by AppShell
// and FullscreenLayout inside their right EuiHeaderSection.
// WP0 stub: renders nothing. WP3 renders its own EuiHeaderSectionItem with an
// EuiHeaderSectionItemButton (`sync-indicator`) and an EuiHealth, from useConnectivity().
export default function SyncIndicator() {
  return null
}
