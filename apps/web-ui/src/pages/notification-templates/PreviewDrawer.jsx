import { useEffect, useState } from 'react'
import { Button, Group } from '@mantine/core'
import { IconPencil } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { FormDrawer, Notice } from '../../ui'
import { SMS_WARNING_LENGTH } from '../../features/notifications/noticeText'
import TemplatePreview, { PreviewNotices } from './TemplatePreview'

// The saved template on the sample values (a POST without a body); a retry asks again. The
// answer of an earlier template or attempt is never shown for this one.
function useSamplePreview(id) {
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState(null)
  const key = `${id}:${attempt}`
  useEffect(() => {
    const controller = new AbortController()
    apiFetch(`/notification-templates/${id}/preview/`, { method: 'POST', signal: controller.signal })
      .then((data) => setAnswer({ key, state: { status: 'ok', data } }))
      .catch((error) => {
        if (!controller.signal.aborted) setAnswer({ key, state: { status: 'error', error } })
      })
    return () => controller.abort()
  }, [id, key])
  const state = answer?.key === key ? answer.state : { status: 'loading' }
  return [state, () => setAttempt((count) => count + 1)]
}

// A template's preview from the list, without opening the editor; "Edit" opens it.
export default function PreviewDrawer({ template, title, onClose, onEdit }) {
  const { t } = useTranslation()
  const [state, retry] = useSamplePreview(template.id)
  const data = state.status === 'ok' ? state.data : null
  const warnings = data?.warnings ?? template.warnings ?? []
  const isEmail = template.channel === 'email'
  return (
    <FormDrawer
      title={title}
      size={isEmail ? 'lg' : 'md'}
      onClose={onClose}
      data-test-subj="notice-template-preview-flyout"
      footer={(
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj="notice-template-preview-close">{t('ui.close')}</Button>
          <Button variant="filled" leftSection={<IconPencil size={16} />} onClick={() => onEdit(template)} data-test-subj="notice-template-preview-edit">
            {t('notices.edit')}
          </Button>
        </Group>
      )}
    >
      {warnings.some((item) => item.code === 'channel_disabled') && (
        <Notice tone="warning" title={t('notices.channel_not_configured')} data-test-subj="notice-channel-disabled" />
      )}
      <TemplatePreview state={state} channel={template.channel} sample onRetry={retry} />
      {data && <PreviewNotices warnings={warnings} smsLong={!isEmail && data.body.length > SMS_WARNING_LENGTH} />}
    </FormDrawer>
  )
}
