import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatEuro, formatKg } from '../../lib/format'
import { REPORT_PATH, errorText } from './byproductsApi'

// The tab "Riepilogo" of the by-products (domain opinion of wave F §3, decision 6): the bags and
// kg of pit sold per month or day in a period (sales not voided, by their date), for a manual G*
// registration should the ICQRF ask for one: the pit does not enter the SIAN register
// (`byprod-report-table`, `byprod-report-total`). Default: the current campaign up to today.
const GROUPS = ['month', 'day']
const KINDS = ['nocciolino', 'other', 'all']

export default function ReportTab() {
  const { t } = useTranslation()
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [group, setGroup] = useState('month')
  const [kind, setKind] = useState('nocciolino')
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    const query = new URLSearchParams({ group, kind })
    if (dateFrom) query.set('date_from', dateFrom)
    if (dateTo) query.set('date_to', dateTo)
    try {
      setReport(await apiFetch(`${REPORT_PATH}?${query}`))
    } catch (err) {
      setReport(null)
      setError(errorText(err, 'byproducts.report.load_failed'))
    }
  }, [dateFrom, dateTo, group, kind])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['byproducts.'], load), [load])

  const columns = [
    { field: 'period', name: t('byproducts.report.period') },
    { field: 'code', name: t('byproducts.columns.code') },
    { field: 'sales_count', name: t('byproducts.report.sales') },
    { field: 'units', name: t('byproducts.columns.units') },
    { field: 'kg', name: t('byproducts.columns.kg'), render: (value) => formatKg(value) },
    { field: 'amount_gross', name: t('byproducts.columns.amount'), render: (value) => formatEuro(value) },
  ]

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('byproducts.report.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="m" wrap>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('byproducts.report.date_from')}>
            <EuiFieldText type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} data-test-subj="byprod-report-from" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('byproducts.report.date_to')}>
            <EuiFieldText type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} data-test-subj="byprod-report-to" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('byproducts.report.group')}>
            <EuiSelect options={GROUPS.map((value) => ({ value, text: t(`byproducts.report.groups.${value}`) }))} value={group}
              onChange={(event) => setGroup(event.target.value)} data-test-subj="byprod-report-group" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('byproducts.columns.kind')}>
            <EuiSelect options={KINDS.map((value) => ({ value, text: value === 'all' ? t('byproducts.report.all_kinds') : t(`byproducts.kinds.${value}`) }))}
              value={kind} onChange={(event) => setKind(event.target.value)} data-test-subj="byprod-report-kind" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error ? (
        <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="byprod-report-error">
          <EuiButton size="s" onClick={load} data-test-subj="byprod-report-retry">{t('byproducts.retry')}</EuiButton>
        </EuiCallOut>
      ) : (
        <>
          <EuiBasicTable
            items={report?.rows ?? []}
            columns={columns}
            loading={report === null}
            noItemsMessage={t('byproducts.report.empty')}
            rowProps={(row) => ({ 'data-test-subj': `byprod-report-row-${row.period}-${row.code}` })}
            data-test-subj="byprod-report-table"
          />
          {report && (
            <EuiText size="s" data-test-subj="byprod-report-total">
              <p>
                <strong>
                  {t('byproducts.report.total', {
                    from: report.date_from, to: report.date_to, units: report.totals.units, kg: formatKg(report.totals.kg),
                    amount: formatEuro(report.totals.amount_gross),
                  })}
                </strong>
              </p>
            </EuiText>
          )}
        </>
      )}
    </>
  )
}
