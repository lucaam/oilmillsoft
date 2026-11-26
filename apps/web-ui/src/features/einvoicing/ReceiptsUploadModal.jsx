import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFilePicker,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { MAX_RECEIPTS, RECEIPTS_PATH, RECEIPT_COLORS, codeText, einvoiceLabel, errorText, itemText, statusText } from './einvoicingApi'

// The SdI receipts imported by hand (docs/specs/parere-ondata-g.md §3.4, the manual adapter): one
// or more files (at most 50, `einvoice-receipts-file`), XML or signed (.p7m, wave G: read from
// their content), sent as multipart `file`, with `einvoice_id` when opened from an e-invoice (a
// receipt of another one is refused). Each file has its own outcome
// (`einvoice-receipt-result-<index>`): the kind (RC delivered, MC issued but not delivered, NS
// rejected with its errors), the e-invoice and its new state, the warnings (a receipt of a file
// signed before sending: receipt_hash_signed_file); or the refusal (not an SdI receipt, with its
// reason: a DOCTYPE, not UTF-8, not XML; a kind of the public administration, a duplicate, the
// file's fingerprint missing or not the one sent, a file type the archive refuses). The answer is
// 201 when one at least was imported, 400 with the same list when none: both are shown. Nothing
// is sent to a provider.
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
    <EuiModal onClose={onClose} style={{ maxWidth: 720 }} data-test-subj="einvoice-receipts-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle>
          {einvoice ? t('einvoicing.receipts_upload.title_for', { number: einvoiceLabel(einvoice) }) : t('einvoicing.receipts_upload.title')}
        </EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('einvoicing.receipts_upload.help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow fullWidth label={t('einvoicing.receipts_upload.files')} isInvalid={tooMany}
          error={tooMany ? t('einvoicing.codes.too_many_files') : undefined}>
          <EuiFilePicker
            fullWidth
            multiple
            accept=".xml,.p7m,application/xml,text/xml,application/pkcs7-mime"
            initialPromptText={t('einvoicing.receipts_upload.prompt')}
            onChange={(list) => {
              setFiles(list ? Array.from(list) : [])
              setOutcome(null)
              setError('')
            }}
            display="large"
            data-test-subj="einvoice-receipts-file"
          />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="einvoice-receipts-error" />}
        {imported !== null && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut color="success" iconType="check" size="s" title={t('einvoicing.receipts_upload.imported', { count: imported })} data-test-subj="einvoice-receipts-imported" />
          </>
        )}
        {outcome && (
          <>
            <EuiSpacer size="s" />
            <ul data-test-subj="einvoice-receipts-results">
              {outcome.map((result, index) => (
                <li key={`${result.name}-${index}`} data-test-subj={`einvoice-receipt-result-${index}`} data-ok={String(Boolean(result.ok))}>
                  <EuiText size="s">
                    <strong>{result.name}</strong>{' '}
                    {result.ok
                      ? <EuiBadge color={RECEIPT_COLORS[result.receipt?.kind] ?? 'success'}>{result.receipt?.kind}</EuiBadge>
                      : <EuiBadge color="danger">{t('einvoicing.receipts_upload.refused')}</EuiBadge>}{' '}
                    {resultText(result)}
                    {result.ok && result.warnings?.length > 0 && (
                      <ul>{result.warnings.map((warning, position) => <li key={`${warning.code}-${position}`}>{itemText(warning)}</li>)}</ul>
                    )}
                  </EuiText>
                </li>
              ))}
            </ul>
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="einvoice-receipts-close">{outcome ? t('einvoicing.close') : t('einvoicing.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill iconType="importAction" isLoading={busy} isDisabled={!files.length || tooMany} onClick={send} data-test-subj="einvoice-receipts-send">
            {t('einvoicing.receipts_upload.send', { count: files.length })}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
