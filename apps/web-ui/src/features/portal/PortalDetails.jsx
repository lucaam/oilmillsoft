import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiStepsHorizontal,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { formatDateTime, formatEuro, formatKg, formatLiters, formatNumber, formatPercent } from '../../lib/format'

// The steps of a partita as the customer sees them: delivered, in the queue, milling, ready,
// collected (QueueTicket statuses; registered and accepted count as "in the queue").
export const PORTAL_STEPS = ['weighed', 'queued', 'milling', 'completed', 'collected']
const STEP_OF_STATUS = { registered: 1, accepted: 1, queued: 1, milling: 2, completed: 3, collected: 4 }
const noop = () => {}

// 'complete' | 'current' | 'incomplete' for each step: the delivery is always done; the step of
// the status is the current one, except "collected", which ends the partita.
export function stepStatuses(status) {
  const reached = STEP_OF_STATUS[status] ?? 0
  return PORTAL_STEPS.map((_, index) => {
    if (index < reached || (index === reached && (index === 0 || status === 'collected'))) return 'complete'
    return index === reached ? 'current' : 'incomplete'
  })
}

const dateOnly = (value) => formatDateTime(value, { dateStyle: 'short' })

function Section({ title, children, testSubj }) {
  return (
    <>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{title}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <div data-test-subj={testSubj}>{children}</div>
    </>
  )
}

function Provenance({ weighing }) {
  const { t } = useTranslation()
  const parts = []
  if (weighing.cultivar) parts.push(<EuiBadge key="cultivar" color="hollow">{weighing.cultivar}</EuiBadge>)
  if (weighing.is_organic) parts.push(<EuiBadge key="organic" color="success">{t('portal.organic')}</EuiBadge>)
  if (weighing.certification) {
    const name = weighing.certification_name ? ` ${weighing.certification_name}` : ''
    parts.push(<EuiBadge key="certification" color="accent">{`${weighing.certification.toUpperCase()}${name}`}</EuiBadge>)
  }
  if (weighing.harvest_date) {
    parts.push(<EuiText key="harvest" size="xs" color="subdued">{t('portal.harvested', { date: dateOnly(weighing.harvest_date) })}</EuiText>)
  }
  return parts.length ? <span>{parts}</span> : '—'
}

function Weighings({ weighings }) {
  const { t } = useTranslation()
  const columns = [
    { field: 'occurred_at', name: t('portal.col.date'), render: (value) => formatDateTime(value) },
    { field: 'gross_kg', name: t('portal.col.gross'), align: 'right', render: (value) => (value == null ? '—' : formatKg(value, 3)) },
    { field: 'box_count', name: t('portal.col.boxes'), align: 'right', render: (value) => (value ?? '—') },
    { field: 'tare_kg', name: t('portal.col.tare'), align: 'right', render: (value) => formatKg(value, 3) },
    { field: 'net_kg', name: t('portal.col.net'), align: 'right', render: (value) => <strong>{formatKg(value, 3)}</strong> },
    { field: 'cultivar', name: t('portal.col.provenance'), render: (_, weighing) => <Provenance weighing={weighing} /> },
    {
      field: 'is_validated',
      name: t('portal.col.status'),
      render: (value) => <EuiBadge color={value ? 'success' : 'warning'}>{value ? t('portal.validated') : t('portal.to_validate')}</EuiBadge>,
    },
  ]
  return (
    <EuiBasicTable
      items={weighings}
      columns={columns}
      tableCaption={t('portal.weighings_title')}
      rowProps={() => ({ 'data-test-subj': 'portal-weighing-row' })}
      data-test-subj="portal-weighings"
    />
  )
}

function Charges({ charges }) {
  const { t } = useTranslation()
  const columns = [
    {
      field: 'description',
      name: t('portal.charges_col.description'),
      render: (value, line) => (
        <span>
          {value}
          {line.settled_in_oil && <> <EuiBadge color="primary">{t('portal.paid_in_oil')}</EuiBadge></>}
        </span>
      ),
    },
    {
      field: 'quantity',
      name: t('portal.charges_col.quantity'),
      align: 'right',
      render: (value, line) => `${formatNumber(value, { maximumFractionDigits: 3 })} ${t(`portal.units.${line.unit}`, { defaultValue: line.unit })}`,
    },
    {
      field: 'unit_price',
      // review C2/D2: the unit prices read as the price list says (with or without VAT)
      name: charges.prices_include_vat === false ? t('portal.charges_col.unit_price_net') : t('portal.charges_col.unit_price'),
      align: 'right',
      render: (value) => formatEuro(value, { maximumFractionDigits: 4 }),
    },
    {
      field: 'amount_gross',
      name: t('portal.charges_col.amount_gross'),
      align: 'right',
      render: (value, line) => formatEuro(value ?? line.amount),
    },
  ]
  return (
    <>
      <EuiBasicTable items={charges.lines} columns={columns} tableCaption={t('portal.charges_title')} data-test-subj="portal-charges-table" />
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="flexEnd" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiBadge color={charges.closed ? 'success' : 'warning'} data-test-subj="portal-charges-state">
            {charges.closed ? t('portal.charges_closed') : t('portal.charges_open')}
          </EuiBadge>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiText size="s"><strong data-test-subj="portal-charges-total">{t('portal.charges_total_gross', { amount: formatEuro(charges.total) })}</strong></EuiText>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiText size="xs" color="subdued" textAlign="right" data-test-subj="portal-vat-note">
        <p>
          {charges.vat_amount != null ? `${t('portal.vat_amount', { amount: formatEuro(charges.vat_amount) })} · ` : ''}
          {charges.prices_include_vat === false ? t('portal.prices_exclude_vat') : t('portal.prices_include_vat')}
        </p>
      </EuiText>
    </>
  )
}

function Delivery({ delivery }) {
  const { t } = useTranslation()
  const deposit = delivery.destination === 'deposit'
  const items = [
    { title: t('portal.delivered_at'), description: formatDateTime(delivery.delivered_at) },
    { title: t('portal.molenda_kg'), description: formatKg(delivery.molenda_kg) },
    { title: t('portal.oil_returned_kg'), description: delivery.oil_returned_kg == null ? '—' : formatKg(delivery.oil_returned_kg) },
    { title: t('portal.amount_due_cash_gross'), description: delivery.amount_due_cash == null ? '—' : formatEuro(delivery.amount_due_cash) },
  ]
  return (
    <EuiPanel hasBorder paddingSize="m">
      <EuiBadge color={deposit ? 'accent' : 'success'} data-test-subj="portal-destination" data-destination={delivery.destination}>
        {t(`portal.destination.${deposit ? 'deposit' : 'immediate'}`)}
      </EuiBadge>
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="l" wrap>
        <EuiFlexItem>
          <EuiDescriptionList type="responsiveColumn" compressed listItems={items} data-test-subj="portal-delivery-details" />
        </EuiFlexItem>
        {deposit && (
          <EuiFlexItem grow={false}>
            <EuiStat
              title={formatKg(delivery.oil_kept_in_stock_kg)}
              description={t('portal.kept_kg')}
              titleColor="accent"
              titleSize="m"
              data-test-subj="portal-kept-kg"
            />
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    </EuiPanel>
  )
}

function Oil({ oil }) {
  const { t } = useTranslation()
  if (!oil) return <EuiText size="s" color="subdued" data-test-subj="portal-no-oil"><p>{t('portal.no_oil')}</p></EuiText>
  return (
    <>
      <EuiFlexGroup gutterSize="m" wrap responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiStat title={oil.oil_kg == null ? '—' : formatKg(oil.oil_kg)} description={t('portal.oil_kg')} titleSize="m" data-test-subj="portal-oil-kg" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiStat title={formatLiters(oil.oil_liters)} description={t('portal.oil_liters')} titleSize="m" data-test-subj="portal-oil-liters" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiStat
            title={oil.yield_percent == null ? '—' : formatPercent(oil.yield_percent, 2)}
            description={t('portal.yield')}
            titleSize="m"
            data-test-subj="portal-oil-yield"
          />
        </EuiFlexItem>
      </EuiFlexGroup>
      {oil.completed_at && <EuiText size="xs" color="subdued"><p>{t('portal.completed_at', { date: formatDateTime(oil.completed_at) })}</p></EuiText>}
    </>
  )
}

// The portal of the partita once the PIN is accepted: state, oil, weighings, charges, delivery,
// the receipt and "Exit". Only what the backend's allow-list sends (public_payloads.portal_*):
// masked name, no personal data, no credit or tank data.
export default function PortalDetails({ data, loading = false, error = null, downloading = false, onLogout, onReceipt }) {
  const { t } = useTranslation()
  const partita = data?.partita ?? null
  const statuses = stepStatuses(partita?.status)
  const steps = PORTAL_STEPS.map((step, index) => ({
    title: t(`portal.steps.${step}`),
    status: statuses[index],
    onClick: noop,
    'data-test-subj': `portal-step-${step}`,
  }))
  const eta = partita?.eta
  const etaItems = [
    ...(eta?.estimated_start_at ? [{ title: t('portal.eta_start'), description: formatDateTime(eta.estimated_start_at) }] : []),
    ...(eta?.estimated_end_at ? [{ title: t('portal.eta_end'), description: formatDateTime(eta.estimated_end_at) }] : []),
  ]

  return (
    <EuiPanel hasBorder paddingSize="m" data-test-subj="portal-view">
      <EuiFlexGroup gutterSize="m" alignItems="center" justifyContent="spaceBetween" wrap responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiTitle size="s">
            <h2 data-test-subj="portal-title">
              {partita ? t('portal.partita_title', { number: partita.queue_number, campaign: partita.campaign }) : t('portal.title')}
            </h2>
          </EuiTitle>
          {data?.customer && (
            <EuiText size="s" color="subdued" data-test-subj="portal-customer">
              {`${data.customer.customer_number} – ${data.customer.masked}`}
            </EuiText>
          )}
          {data?.receipt && (
            <EuiText size="xs" color="subdued">{t('portal.receipt_label', { number: data.receipt.number, campaign: data.receipt.campaign })}</EuiText>
          )}
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFlexGroup gutterSize="s" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              <EuiButton iconType="download" size="s" onClick={onReceipt} isLoading={downloading} isDisabled={!data} data-test-subj="portal-receipt">
                {t('portal.receipt')}
              </EuiButton>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty iconType="exit" size="s" onClick={onLogout} data-test-subj="portal-logout">{t('portal.logout')}</EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiFlexItem>
      </EuiFlexGroup>

      {error && (
        <>
          <EuiSpacer size="m" />
          <EuiCallOut color="danger" iconType="error" size="s" title={error.message} data-test-subj="portal-error" data-code={error.code || undefined} />
        </>
      )}

      <EuiSkeletonText lines={6} isLoading={loading && !data}>
        {data && (
          <>
            <EuiSpacer size="m" />
            <EuiStepsHorizontal steps={steps} size="s" data-test-subj="portal-steps" data-status={partita?.status ?? 'weighed'} />
            {!partita && <EuiText size="s" color="subdued"><p>{t('portal.no_partita')}</p></EuiText>}
            {etaItems.length > 0 && (
              <>
                <EuiSpacer size="s" />
                <EuiDescriptionList type="responsiveColumn" compressed listItems={etaItems} data-test-subj="portal-eta" />
              </>
            )}

            {partita && (
              <Section title={t('portal.oil_title')} testSubj="portal-oil">
                <Oil oil={data.oil} />
              </Section>
            )}

            <Section title={t('portal.weighings_title')} testSubj="portal-weighings-section">
              <Weighings weighings={data.weighings || []} />
            </Section>

            {data.charges && (
              <Section title={t('portal.charges_title')} testSubj="portal-charges">
                <Charges charges={data.charges} />
              </Section>
            )}

            {data.delivery && (
              <Section title={t('portal.delivery_title')} testSubj="portal-delivery">
                <Delivery delivery={data.delivery} />
              </Section>
            )}
          </>
        )}
      </EuiSkeletonText>
    </EuiPanel>
  )
}
