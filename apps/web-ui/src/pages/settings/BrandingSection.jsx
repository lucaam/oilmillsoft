import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Center, FileInput, Group, Image, Loader, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconTrash, IconUpload } from '@tabler/icons-react'
import { apiFetch, describeError } from '../../lib/api'
import { BRANDING_REFRESH_EVENT } from '../../hooks/useBranding'
import { ErrorAlert, notify } from '../../ui'

// The backend accepts these logo formats only (no SVG: it could carry script).
const LOGO_TYPES = 'image/png,image/jpeg,image/webp,image/gif'

const formOf = (settings) => ({
  mill_name: settings?.mill_name || 'OilMill',
  mill_logo_url: settings?.mill_logo_url || '',
  mill_logo_file: null,
  clear_mill_logo: false,
})

// The mill's name and logo (PATCH /app-settings/, ADMINS), in the settings and in the superuser's
// configuration. `settings` is the page's GET /app-settings/ (null while it loads); after a save
// the shell reloads the branding and `onSaved(data)` gets the answer.
export default function BrandingSection({ settings, onSaved }) {
  if (!settings) return <Center py="md"><Loader size="sm" data-test-subj="branding-loading" /></Center>
  return <BrandingForm settings={settings} onSaved={onSaved} />
}

function BrandingForm({ settings, onSaved }) {
  const { t } = useTranslation()
  const [branding, setBranding] = useState(() => formOf(settings))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (event) => {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      let body = { mill_name: branding.mill_name || 'OilMill' }
      if (branding.mill_logo_file || branding.clear_mill_logo) {
        body = new FormData()
        body.append('mill_name', branding.mill_name || 'OilMill')
        if (branding.mill_logo_file) body.append('mill_logo', branding.mill_logo_file)
        if (branding.clear_mill_logo) body.append('clear_mill_logo', 'true')
      }
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body })
      setBranding(formOf(data))
      window.dispatchEvent(new CustomEvent(BRANDING_REFRESH_EVENT))
      notify.success(t('admin.branding.saved'))
      onSaved?.(data)
    } catch (err) {
      setError(describeError(err, t('admin.branding.save_failed')))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} noValidate data-test-subj="branding-section">
      <Stack gap="md">
        <div>
          <Title order={2} size="h4">{t('admin.branding.title')}</Title>
          <Text size="sm" c="dimmed">{t('admin.branding.description')}</Text>
        </div>
        <ErrorAlert error={error} data-test-subj="admin-branding-error" />
        <TextInput label={t('admin.branding.name')} value={branding.mill_name} onChange={(event) => setBranding({ ...branding, mill_name: event.currentTarget.value })} placeholder="OilMill" data-test-subj="admin-mill-name" />
        <FileInput
          label={t('admin.branding.logo')}
          description={t('admin.branding.logo_help')}
          placeholder={t('admin.branding.logo_prompt')}
          accept={LOGO_TYPES}
          leftSection={<IconUpload size={16} />}
          clearable
          value={branding.mill_logo_file}
          onChange={(file) => setBranding({ ...branding, mill_logo_file: file || null, clear_mill_logo: false })}
          fileInputProps={{ 'data-test-subj': 'admin-mill-logo' }}
        />
        {branding.mill_logo_url && !branding.clear_mill_logo && (
          <Stack gap={4}>
            <Text size="sm" fw={500}>{t('admin.branding.current_logo')}</Text>
            <Group gap="md">
              <Image src={branding.mill_logo_url} alt={t('admin.branding.logo')} h={64} w="auto" fit="contain" radius="sm" />
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setBranding({ ...branding, clear_mill_logo: true, mill_logo_file: null })} data-test-subj="admin-remove-logo">
                {t('admin.branding.remove_logo')}
              </Button>
            </Group>
          </Stack>
        )}
        <Group justify="flex-end">
          <Button type="submit" loading={saving} data-test-subj="admin-branding-save">{t('admin.branding.save')}</Button>
        </Group>
      </Stack>
    </form>
  )
}
