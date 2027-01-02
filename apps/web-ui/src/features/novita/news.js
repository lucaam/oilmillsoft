import { ApiError, apiFetch } from '../../lib/api'

// The dialog lists at most this many releases, the newest.
export const NEWS_MAX_VERSIONS = 5

const NONE = Object.freeze([])
const RELEASE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

// [major, minor, patch] of a release "X.Y.Z" without leading zeros, as the server accepts it; null
// for anything else: a development or dry-run build ("sviluppo", "0.0.1-dryrun") has no news.
export function releaseVersion(text) {
  const match = typeof text === 'string' ? RELEASE.exec(text) : null
  return match ? match.slice(1).map(Number) : null
}

function compareReleases(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

const isLine = (item) => typeof item === 'string' && item.trim() !== ''

// The releases of /novita.json with something to say, newest first: { version, date, items, release }.
// A version given twice is the first one; a date that is not YYYY-MM-DD is none.
export function parseNews(data) {
  const entries = Array.isArray(data?.versions) ? data.versions : []
  const seen = new Set()
  return entries
    .map((entry) => ({ entry, release: releaseVersion(entry?.version) }))
    .filter(({ entry, release }) => release && Array.isArray(entry.items) && entry.items.some(isLine))
    .filter(({ entry }) => {
      if (seen.has(entry.version)) return false
      seen.add(entry.version)
      return true
    })
    .map(({ entry, release }) => ({
      version: entry.version,
      date: typeof entry.date === 'string' && DAY.test(entry.date) ? entry.date : '',
      items: entry.items.filter(isLine),
      release,
    }))
    .sort((a, b) => compareReleases(b.release, a.release))
}

// The releases the user has not seen: newer than `seen_version`, up to the app's own. Without a
// seen version (a new user, everyone at the first rollout) the latest ones up to the app's own,
// even when the app's own release has no news: a person meets the recent news once, never the
// whole history (the dialog's cap).
export function unseenNews(news, app) {
  const current = releaseVersion(app?.version)
  if (!current) return NONE
  const seen = releaseVersion(app?.seen_version)
  const unseen = news.filter(({ release }) => compareReleases(release, current) <= 0
    && (!seen || compareReleases(release, seen) > 0))
  return unseen.slice(0, NEWS_MAX_VERSIONS)
}

// The latest releases up to the app's own, seen or not.
export function latestNews(news, app) {
  const current = releaseVersion(app?.version)
  if (!current) return NONE
  return news.filter(({ release }) => compareReleases(release, current) <= 0).slice(0, NEWS_MAX_VERSIONS)
}

// /novita.json, read once per page load. Only the release image has it: elsewhere it is a 404
// (or the dev server's index.html), which means no news and nothing to tell the user.
let news = NONE
let reading = null
const listeners = new Set()

export function readNews() {
  if (reading) return reading
  const read = apiFetch(`${window.location.origin}/novita.json`, { report: false })
    .then(parseNews, (error) => {
      if (!(error instanceof ApiError && error.status === 404)) console.warn('[novita] cannot read the news', error)
      return NONE
    })
    .then((result) => {
      if (reading !== read) return // reset meanwhile
      news = result
      listeners.forEach((listener) => listener())
    })
  reading = read
  return read
}

export function subscribeNews(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getNews = () => news

export function resetNewsForTests() {
  news = NONE
  reading = null
}
