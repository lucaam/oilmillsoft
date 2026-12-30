import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Center, ColorInput, FileInput, Group, Image, Loader, Paper, SimpleGrid, Stack, Text, TextInput, Title, isLightColor } from '@mantine/core'
import { IconTrash, IconUpload } from '@tabler/icons-react'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { BRANDING_REFRESH_EVENT } from '../../hooks/useBranding'
import { DEFAULT_BRAND_COLORS, ErrorAlert, brandColors, buildTheme, mix, notify, readableShade, scale, statusLookalikes } from '../../ui'

// The backend accepts these logo formats only (no SVG: it could carry script).
const LOGO_TYPES = 'image/png,image/jpeg,image/webp,image/gif'

// the five colours of the palette, in the order of the fields; `brand_color_<key>` in the API
const COLOR_KEYS = ['primary', 'secondary', 'background', 'highlight', 'text']
const colorField = (key) => `brand_color_${key}`

const formOf = (settings) => ({
  mill_name: settings?.mill_name || 'OilMill',
  mill_logo_url: settings?.mill_logo_url || '',
  mill_logo_file: null,
  clear_mill_logo: false,
  // '' keeps the default colour
  colors: Object.fromEntries(COLOR_KEYS.map((key) => [key, settings?.[colorField(key)] ?? ''])),
})

// The colours the theme makes of a draft: the primary of the buttons (darkened while it does not
// read 6.5:1 on white), the text, the tint of a selection.
function draftTheme(draft) {
  const theme = buildTheme({ colors: draft })
  const { action, text, selection } = theme.other
  return { action, text, selection, label: isLightColor(action, theme.luminanceThreshold) ? text : theme.white }
}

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
  // the form as last loaded or saved: the save is filled only while the form differs
  const [saved, setSaved] = useState(() => formOf(settings))
  const dirty = branding.mill_name !== saved.mill_name || Boolean(branding.mill_logo_file) || branding.clear_mill_logo
    || COLOR_KEYS.some((key) => branding.colors[key] !== saved.colors[key])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  // the colours come with the server's fields: an older backend has none, and no colour section
  const withColors = COLOR_KEYS.every((key) => Object.prototype.hasOwnProperty.call(settings, colorField(key)))
  const setColor = (key, value) => {
    setBranding((previous) => ({ ...previous, colors: { ...previous.colors, [key]: value } }))
    setFieldErrors((previous) => ({ ...previous, [colorField(key)]: undefined }))
  }

  const save = async (event) => {
    event.preventDefault()
    setError('')
    setFieldErrors({})
    setSaving(true)
    const fields = {
      mill_name: branding.mill_name || 'OilMill',
      ...(withColors ? Object.fromEntries(COLOR_KEYS.map((key) => [colorField(key), branding.colors[key].trim()])) : {}),
    }
    try {
      let body = fields
      if (branding.mill_logo_file || branding.clear_mill_logo) {
        body = new FormData()
        for (const [field, value] of Object.entries(fields)) body.append(field, value)
        if (branding.mill_logo_file) body.append('mill_logo', branding.mill_logo_file)
        if (branding.clear_mill_logo) body.append('clear_mill_logo', 'true')
      }
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body })
      setBranding(formOf(data))
      setSaved(formOf(data))
      window.dispatchEvent(new CustomEvent(BRANDING_REFRESH_EVENT))
      notify.success(t('admin.branding.saved'))
      onSaved?.(data)
    } catch (err) {
      // a refused colour goes under its field; anything else above the form
      const refused = err instanceof ApiError && err.data && typeof err.data === 'object'
        ? Object.fromEntries(COLOR_KEYS.map(colorField).filter((field) => err.data[field]).map((field) => [field, [].concat(err.data[field]).join(' ')]))
        : {}
      setFieldErrors(refused)
      if (Object.keys(refused).length === 0) setError(describeError(err, t('admin.branding.save_failed')))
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
        {withColors && <Colors colors={branding.colors} errors={fieldErrors} onChange={setColor} />}
        <Group justify="flex-end">
          <Button variant={dirty ? 'filled' : 'default'} type="submit" loading={saving} data-test-subj="admin-branding-save">{t('admin.branding.save')}</Button>
        </Group>
      </Stack>
    </form>
  )
}

// The five colours and their preview with the theme they make: neutral surfaces, the colours as
// accents. When the primary does not read on white the buttons use it darkened, and it says so.
function Colors({ colors, errors, onChange }) {
  const { t } = useTranslation()
  const shown = brandColors(colors)
  const { action, text, selection, label } = draftTheme(colors)
  // a primary that looks like a state's colour makes an action read as a warning or an error
  const lookalikes = statusLookalikes(action)
  const secondaryText = scale(shown.secondary)[readableShade(scale(shown.secondary), '#ffffff')]
  return (
    <Stack gap="sm">
      <div>
        <Title order={3} size="h5">{t('admin.branding.colors_title')}</Title>
        <Text size="sm" c="dimmed">{t('admin.branding.colors_help')}</Text>
      </div>
      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
        {COLOR_KEYS.map((key) => (
          <ColorInput
            key={key}
            label={t(`admin.branding.color.${key}`)}
            placeholder={DEFAULT_BRAND_COLORS[key]}
            format="hex"
            swatches={[DEFAULT_BRAND_COLORS[key]]}
            value={colors[key]}
            onChange={(value) => onChange(key, value)}
            error={errors[colorField(key)] || null}
            data-test-subj={`branding-color-${key}`}
          />
        ))}
      </SimpleGrid>
      {colors.primary && action !== shown.primary && (
        <Text size="sm" data-test-subj="branding-primary-adjusted">{t('admin.branding.primary_adjusted', { color: action })}</Text>
      )}
      {lookalikes.length > 0 && (
        <Text size="sm" data-test-subj="branding-primary-status">
          {t('admin.branding.primary_status', { states: lookalikes.map((name) => t(`admin.branding.status.${name}`)).join(', ') })}
        </Text>
      )}
      {/* the colours are values computed from the draft: inline styles, not the theme's */}
      <Paper withBorder p="md" data-test-subj="branding-preview" style={{ background: 'var(--app-page)', color: text }}>
        <Stack gap="xs">
          <Text size="xs" fw={600} tt="uppercase" style={{ color: text }}>{t('admin.branding.preview')}</Text>
          <Text size="sm" px="xs" py={4} bdrs="sm" style={{ color: text, background: selection }}>{t('admin.branding.preview_text')}</Text>
          <Group gap="sm">
            <Box px="md" py={6} style={{ background: action, color: label }} bdrs="md" data-test-subj="branding-preview-primary">
              <Text size="sm" fw={600} span>{t('admin.branding.preview_button')}</Text>
            </Box>
            <Box px="sm" py={2} style={{ background: mix(shown.secondary, '#ffffff', 0.86), color: secondaryText }} bdrs="sm">
              <Text size="xs" fw={600} span>{t('admin.branding.preview_badge')}</Text>
            </Box>
            <Box w={28} h={28} style={{ background: shown.background, border: '1px solid var(--mantine-color-default-border)' }} bdrs="sm" aria-hidden />
          </Group>
        </Stack>
      </Paper>
    </Stack>
  )
}
