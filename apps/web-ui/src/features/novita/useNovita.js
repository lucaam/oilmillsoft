import { useEffect, useState, useSyncExternalStore } from 'react'
import { apiFetch } from '../../lib/api'
import { markVersionSeen } from '../../hooks/useCurrentUser'
import { getNews, latestNews, readNews, releaseVersion, subscribeNews, unseenNews } from './news'

// The news of the releases for the shell, from `app` of /auth/state/: the unseen ones for the
// banner, the latest ones for the user menu, and the dialog that lists either.
export default function useNovita(app) {
  const news = useSyncExternalStore(subscribeNews, getNews)
  const release = Boolean(releaseVersion(app?.version))
  // the list stays while the dialog closes: its exit transition still draws it
  const [dialog, setDialog] = useState({ opened: false, versions: [] })

  useEffect(() => {
    if (release) readNews()
  }, [release])

  const unseen = unseenNews(news, app)
  const latest = latestNews(news, app)

  // The banner goes at once; a refused or lost POST leaves the server's version, so the banner
  // comes back at the next session.
  const dismiss = () => {
    if (unseen.length === 0) return
    const { version } = app
    markVersionSeen(version)
    apiFetch('/auth/seen-version/', { method: 'POST', body: { version } })
      .catch((error) => console.warn('[novita] the seen version was not recorded', error))
  }

  const open = (versions) => setDialog({ opened: true, versions })
  const close = () => {
    setDialog((current) => ({ ...current, opened: false }))
    dismiss()
  }

  return { unseen, latest, dialog, openUnseen: () => open(unseen), openLatest: () => open(latest), close, dismiss }
}
