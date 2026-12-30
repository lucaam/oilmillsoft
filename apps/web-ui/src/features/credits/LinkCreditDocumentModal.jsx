import { useEffect, useState } from 'react'
import { Button, Group, Loader, Modal, NativeSelect, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert } from '../../ui'
import { compareAmounts, creditLinkable, documentLabel, errorText, isPositive, loadUsableDocuments, parseAmount, sumAmounts } from './creditsApi'

// what of a document is not linked to any partita yet
const remainingOf = (document) => sumAmounts([document.amount, `-${document.linked_amount ?? '0'}`])
const smaller = (a, b) => (compareAmounts(a, b) <= 0 ? a : b)

// A document already recorded linked to one partita from its credit, as the reconciliation does:
// POST /fiscal-documents/{id}/credits/ { credit_id, amount }. Offered: the customer's documents
// (and those of nobody) that certify, are not an e-invoice of the SdI, are not linked to this
// partita yet and still have an amount to link.
// Props: { credit, customerId, submissions, onClose, onLinked }
export default function LinkCreditDocumentModal({ credit, customerId, submissions, onClose, onLinked }) {
  const { t } = useTranslation()
  const [documents, setDocuments] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [documentId, setDocumentId] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const target = isPositive(credit.certification?.missing) ? credit.certification.missing : credit.amount_due
  const proposed = (document) => (document ? smaller(remainingOf(document), target) : '')

  useEffect(() => {
    let cancelled = false
    const linked = new Set((credit.documents || []).map((document) => document.id))
    loadUsableDocuments(customerId)
      .then((list) => {
        if (cancelled) return
        const usable = list.filter((document) => creditLinkable(document) && !linked.has(document.id) && isPositive(remainingOf(document)))
        setDocuments(usable)
        setDocumentId(usable[0] ? String(usable[0].id) : '')
        setAmount(proposed(usable[0]))
      })
      .catch((err) => !cancelled && setLoadError(errorText(err, 'credits.link_existing.load_failed')))
    return () => { cancelled = true }
    // the documents are read once, when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [credit.id, customerId])

  const document = documents?.find((item) => String(item.id) === documentId)
  const choose = (id) => {
    setDocumentId(id)
    setAmount(proposed(documents.find((item) => String(item.id) === id)))
    setError('')
  }

  const save = async () => {
    if (busy) return
    const value = parseAmount(amount)
    if (!document || !value) {
      setError(t('credits.link_existing.invalid'))
      return
    }
    if (compareAmounts(value, remainingOf(document)) > 0) {
      setError(t('credits.link_existing.too_much', { available: formatEuro(remainingOf(document)) }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await submissions.send(`link:${document.id}:${credit.id}:${value}`, (idempotencyKey) => apiFetch(`/fiscal-documents/${document.id}/credits/`, {
        method: 'POST', body: { credit_id: credit.id, amount: value }, idempotencyKey,
      }))
      onLinked()
    } catch (err) {
      setError(errorText(err, 'credits.link_existing.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('credits.link_existing.title', { number: credit.queue_number })}
      attributes={{ content: { 'data-test-subj': 'credits-link-existing-modal' } }}>
      <Stack gap="md">
        <ErrorAlert error={loadError} data-test-subj="credits-link-existing-load-error" />
        {!loadError && documents === null && <Loader size="md" />}
        {documents?.length === 0 && (
          <Text size="sm" data-test-subj="credits-link-existing-empty">{t('credits.link_existing.empty')}</Text>
        )}
        {documents?.length > 0 && (
          <>
            <NativeSelect
              label={t('credits.link_existing.document')}
              data={documents.map((item) => ({
                value: String(item.id),
                label: t('credits.link_existing.document_option', { document: documentLabel(t, item), remaining: formatEuro(remainingOf(item)) }),
              }))}
              value={documentId}
              onChange={(event) => choose(event.currentTarget.value)}
              data-test-subj="credits-link-existing-document"
            />
            <DecimalInput label={t('credits.link_existing.amount')} description={t('credits.vat_included_hint')} value={amount} unit="€"
              onChange={(value) => { setAmount(value); setError('') }} data-test-subj="credits-link-existing-amount" />
          </>
        )}
        <ErrorAlert error={error} data-test-subj="credits-link-existing-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="credits-link-existing-cancel">{t('credits.cancel')}</Button>
          {documents?.length > 0 && (
            <OnlineOnly>
              <Button variant="filled" loading={busy} onClick={save} data-test-subj="credits-link-existing-confirm">{t('credits.link_existing.save')}</Button>
            </OnlineOnly>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}
