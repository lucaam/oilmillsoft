// One file per namespace and language (<lang>/<namespace>.json, top-level strings in _root.json),
// merged into i18next's single `translation` namespace.
const modules = import.meta.glob('./*/*.json', { eager: true, import: 'default' })

export const resources = {}
for (const [path, data] of Object.entries(modules)) {
  const lang = path.split('/')[1]
  resources[lang] ??= { translation: {} }
  Object.assign(resources[lang].translation, data)
}

export const messages = (lang) => resources[lang].translation
