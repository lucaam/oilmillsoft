import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, FileInput, Group, List, Modal, Stack, Text } from '@mantine/core'
import { IconCircleCheck, IconFileImport, IconUpload } from '@tabler/icons-react'
import { ApiError, apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, StatusBadge } from '../../ui'
import { MAX_RECEIPTS, RECEIPTS_PATH, RECEIPT_TONES, codeText, einvoiceLabel, errorText, itemText, statusText } from './einvoicingApi'

// The SdI receipts imported by hand: up to 50 files, XML or signed (.p7m), with `einvoice_id` when
// opened from an e-invoice (a receipt of another one is refused). Each file has its own outcome:
// the kind and the e-invoice's new state, or the refusal. The answer is 201 when one at least was
// imported, 400 with the same list when none: both are shown. Nothing is sent to a provider.
// Props: { einvoice? ({id, number_text, ...}), onClose, onImported(results) }
export default function ReceiptsUploadModal({ einvoice, onClose, onImported }) {
  const { t } = useTranslation()
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState(null) // [{ name, ok, receipt, einvoice, warnings, error }]
  const [imported, setImported] = useState(null)
  const busyRef = useRef(false)
  const tooMany = files.length > MAX_RECEIPTS

  const send = async () => {
    if (busyRef.current || !files.length || tooMany) return
    busyRef.current = true
    setBusy(true)
    setError('')
    setOutcome(null)
    setImported(null)
    const form = new FormData()
    for (const file of files) form.append('file', file)
    if (einvoice?.id) form.append('einvoice_id', String(einvoice.id))
    const names = files.map((file) => file.name)
    try {
      const answer = await apiFetch(RECEIPTS_PATH, { method: 'POST', body: form })
      const results = (answer?.results ?? []).map((result, index) => ({ ...result, name: names[index] }))
      setOutcome(results)
      setImported(answer?.imported ?? results.filter((result) => result.ok).length)
      onImported?.(results)
    } catch (err) {
      // none imported: the list of the refusals, one per file
      if (err instanceof ApiError && Array.isArray(err.data?.results)) {
        setOutcome(err.data.results.map((result, index) => ({ ...result, name: names[index] })))
      } else {
        setError(errorText(err, 'einvoicing.receipts_upload.failed'))
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const resultText = (result) => {
    if (!result.ok) return codeText(result.error?.code, result.error ?? {}) ?? result.error?.detail ?? t('einvoicing.receipts_upload.refused')
    return t('einvoicing.receipts_upload.result_ok', {
      kind: t(`einvoicing.receipt_kinds.${result.receipt?.kind}`, { defaultValue: result.receipt?.kind ?? '' }),
      einvoice: result.einvoice ? `${result.einvoice.document_type} ${einvoiceLabel(result.einvoice)}` : '',
      status: statusText(result.einvoice?.status),
    })
  }

  return (
    <Modal
      opened
      onClose={busy ? () => {} : onClose}
      size="lg"
      title={einvoice ? t('einvoicing.receipts_upload.title_for', { number: einvoiceLabel(einvoice) }) : t('einvoicing.receipts_upload.title')}
      attributes={{ content: { 'data-test-subj': 'einvoice-receipts-modal' } }}
    >
      <Stack gap="md">
        <Text size="sm">{t('einvoicing.receipts_upload.help')}</Text>
        <FileInput
          multiple
          clearable
          label={t('einvoicing.receipts_upload.files')}
          placeholder={t('einvoicing.receipts_upload.prompt')}
          leftSection={<IconUpload size={16} />}
          accept=".xml,.p7m,application/xml,text/xml,application/pkcs7-mime"
          value={files}
          onChange={(list) => {
            setFiles(list ?? [])
            setOutcome(null)
            setError('')
          }}
          error={tooMany ? t('einvoicing.codes.too_many_files') : null}
          fileInputProps={{ 'data-test-subj': 'einvoice-receipts-file' }}
        />
        <ErrorAlert error={error} data-test-subj="einvoice-receipts-error" />
        {imported !== null && (
          <Group gap={6} c="var(--app-text-success)" data-test-subj="einvoice-receipts-imported">
            <IconCircleCheck size={18} aria-hidden />
            <Text size="sm">{t('einvoicing.receipts_upload.imported', { count: imported })}</Text>
          </Group>
        )}
        {outcome && (
          <List spacing="xs" size="sm" listStyleType="none" data-test-subj="einvoice-receipts-results">
            {outcome.map((result, index) => (
              <List.Item key={`${result.name}-${index}`} data-test-subj={`einvoice-receipt-result-${index}`} data-ok={String(Boolean(result.ok))}>
                <Group gap={6} wrap="wrap">
                  <strong>{result.name}</strong>
                  {result.ok
                    ? <StatusBadge tone={RECEIPT_TONES[result.receipt?.kind] ?? 'success'}>{result.receipt?.kind}</StatusBadge>
                    : <StatusBadge tone="danger">{t('einvoicing.receipts_upload.refused')}</StatusBadge>}
                  <span>{resultText(result)}</span>
                </Group>
                {result.ok && result.warnings?.length > 0 && (
                  <List size="sm" withPadding>{result.warnings.map((warning, position) => <List.Item key={`${warning.code}-${position}`}>{itemText(warning)}</List.Item>)}</List>
                )}
              </List.Item>
            ))}
          </List>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="einvoice-receipts-close">
            {outcome ? t('einvoicing.close') : t('einvoicing.cancel')}
          </Button>
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconFileImport size={16} />} loading={busy} disabled={!files.length || tooMany} onClick={send} data-test-subj="einvoice-receipts-send">
              {t('einvoicing.receipts_upload.send', { count: files.length })}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
