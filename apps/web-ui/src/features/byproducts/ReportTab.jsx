import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Stack, Text } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatEuro, formatKg } from '../../lib/format'
import { DataTable, DateField, ErrorAlert } from '../../ui'
import { REPORT_PATH, errorText } from './byproductsApi'

// a month of the report (YYYY-MM) by its name, a day as a date
const periodText = (period) => (/^\d{4}-\d{2}$/.test(period ?? '') ? formatDate(`${period}-01`, { month: 'short', year: 'numeric' }) : formatDate(period))

// The bags and kg of pit sold per month or day in a period (sales not voided, by their date):
// the pit does not enter the SIAN register. Default: the current campaign up to today.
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
    { field: 'period', name: t('byproducts.report.period'), render: (period) => periodText(period) },
    { field: 'code', name: t('byproducts.columns.code') },
    { field: 'sales_count', name: t('byproducts.report.sales'), align: 'right' },
    { field: 'units', name: t('byproducts.columns.units'), align: 'right' },
    { field: 'kg', name: t('byproducts.columns.kg'), align: 'right', render: (value) => formatKg(value) },
    { field: 'amount_gross', name: t('byproducts.columns.amount'), align: 'right', render: (value) => formatEuro(value) },
  ]

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">{t('byproducts.report.description')}</Text>
      <Group gap="sm" align="flex-end" wrap="wrap">
        <DateField label={t('byproducts.report.date_from')} value={dateFrom} onChange={setDateFrom} data-test-subj="byprod-report-from" />
        <DateField label={t('byproducts.report.date_to')} value={dateTo} onChange={setDateTo} data-test-subj="byprod-report-to" />
        <NativeSelect label={t('byproducts.report.group')} value={group} onChange={(event) => setGroup(event.currentTarget.value)}
          data={GROUPS.map((value) => ({ value, label: t(`byproducts.report.groups.${value}`) }))} data-test-subj="byprod-report-group" />
        <NativeSelect label={t('byproducts.columns.kind')} value={kind} onChange={(event) => setKind(event.currentTarget.value)}
          data={KINDS.map((value) => ({ value, label: value === 'all' ? t('byproducts.report.all_kinds') : t(`byproducts.kinds.${value}`) }))}
          data-test-subj="byprod-report-kind" />
      </Group>
      {error ? (
        <ErrorAlert error={error} data-test-subj="byprod-report-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="byprod-report-retry">
            {t('byproducts.retry')}
          </Button>
        </ErrorAlert>
      ) : (
        <>
          <Box data-test-subj="byprod-report-table">
            <DataTable
              items={report?.rows ?? []}
              columns={columns}
              itemId={(row) => `${row.period}-${row.code}`}
              loading={report === null}
              searchable={false}
              stickyHeader={false}
              caption={t('byproducts.tabs.report')}
              noItemsMessage={t('byproducts.report.empty')}
              rowProps={(row) => ({ 'data-test-subj': `byprod-report-row-${row.period}-${row.code}` })}
            />
          </Box>
          {report && (
            <Text size="sm" fw={700} data-test-subj="byprod-report-total">
              {t('byproducts.report.total', {
                from: formatDate(report.date_from), to: formatDate(report.date_to), count: report.totals.units, kg: formatKg(report.totals.kg),
                amount: formatEuro(report.totals.amount_gross),
              })}
            </Text>
          )}
        </>
      )}
    </Stack>
  )
}
