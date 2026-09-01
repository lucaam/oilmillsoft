import React, { useEffect, useState } from 'react'
import { getApiConfig } from '../config'
import { useTranslation } from 'react-i18next'
import {
  EuiPanel,
  EuiStat,
  EuiFlexGroup,
  EuiFlexItem,
  EuiButtonGroup,
  EuiTitle,
  EuiText,
  EuiSpacer,
  EuiBasicTable,
  useEuiTheme,
} from '@elastic/eui'
import PageSectionHeader from '../components/PageSectionHeader'

const PERIODS = [
  { key: 'day',   labelKey: 'dashboard.period_day' },
  { key: 'week',  labelKey: 'dashboard.period_week' },
  { key: 'month', labelKey: 'dashboard.period_month' },
]

function MetricCard({ title, value, color, subtitle }) {
  return (
    <EuiPanel paddingSize="m" hasBorder>
      <EuiStat title={value} description={title} titleColor={color} />
      {subtitle ? (
        <EuiText size="s" color="subdued">
          <p>{subtitle}</p>
        </EuiText>
      ) : null}
    </EuiPanel>
  )
}

function BarsChart({ items, euiTheme }) {
  const maxValue = Math.max(...items.map((item) => item.kg), 1)

  return (
    <EuiFlexGroup gutterSize="m" alignItems="flexEnd" css={{ minHeight: 220 }}>
      {items.map((item) => (
        <EuiFlexItem key={item.date}>
          <EuiText size="xs" color="subdued" textAlign="center">{item.kg.toFixed(0)} kg</EuiText>
          <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', minHeight: '160px' }}>
            <div
              style={{
                width: '100%',
                height: `${Math.max((item.kg / maxValue) * 160, 8)}px`,
                borderRadius: '14px 14px 6px 6px',
                background: `linear-gradient(180deg, ${euiTheme.colors.primary} 0%, ${euiTheme.colors.textHeading} 100%)`,
              }}
            />
          </div>
          <EuiText size="xs" color="subdued" textAlign="center">{item.label}</EuiText>
        </EuiFlexItem>
      ))}
    </EuiFlexGroup>
  )
}

function HorizontalBars({ items, euiTheme }) {
  const maxValue = Math.max(...items.map((item) => item.count), 1)

  return (
    <EuiFlexGroup direction="column" gutterSize="m">
      {items.map((item) => (
        <EuiFlexItem key={item.status}>
          <EuiFlexGroup justifyContent="spaceBetween" gutterSize="s">
            <EuiFlexItem grow={false}>{item.label}</EuiFlexItem>
            <EuiFlexItem grow={false}><strong>{item.count}</strong></EuiFlexItem>
          </EuiFlexGroup>
          <div style={{ height: '12px', backgroundColor: euiTheme.colors.lightShade, borderRadius: '999px', overflow: 'hidden' }}>
            <div style={{ width: `${(item.count / maxValue) * 100}%`, height: '100%', background: euiTheme.colors.primary }} />
          </div>
        </EuiFlexItem>
      ))}
    </EuiFlexGroup>
  )
}

function TankChart({ items, euiTheme }) {
  return (
    <EuiFlexGroup direction="column" gutterSize="m">
      {items.map((item) => (
        <EuiFlexItem key={item.code}>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr 72px', gap: '1rem', alignItems: 'center' }}>
            <div>
              <div style={{ fontWeight: 600 }}>{item.code}</div>
              <EuiText size="xs" color="subdued">{item.tank}</EuiText>
            </div>
            <div style={{ height: '18px', backgroundColor: euiTheme.colors.lightShade, borderRadius: '999px', overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(item.fill_percentage, 100)}%`, height: '100%', background: `linear-gradient(90deg, ${euiTheme.colors.accent} 0%, ${euiTheme.colors.primary} 100%)` }} />
            </div>
            <EuiText size="xs" textAlign="right">{item.liters.toFixed(0)} L</EuiText>
          </div>
        </EuiFlexItem>
      ))}
    </EuiFlexGroup>
  )
}

export default function Dashboard({ user }) {
  const [stats, setStats]   = useState(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState('week')
  const { t, i18n } = useTranslation()
  const { euiTheme } = useEuiTheme()

  useEffect(() => {
    const fetchStats = async () => {
      setLoading(true)
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/dashboard/summary/?period=${period}`, { credentials: 'include' })
        const data = response.ok ? await response.json() : null
        setStats(data)
      } catch (err) {
        console.error('Failed to load stats:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchStats()
  }, [period])

  const predictionColumns = [
    { field: 'queue_number', name: t('dashboard.table.queue'), render: (value) => `#${value}` },
    { field: 'customer_name', name: t('dashboard.table.customer') },
    { field: 'estimated_wait_minutes', name: t('dashboard.table.estimated_wait'), render: (value) => `${value.toFixed(1)} min` },
    { field: 'estimated_start_at', name: t('dashboard.table.estimated_start'), render: (value) => new Date(value).toLocaleString(i18n.language === 'it' ? 'it-IT' : 'en-US') },
    { field: 'estimated_end_at', name: t('dashboard.table.estimated_end'), render: (value) => new Date(value).toLocaleString(i18n.language === 'it' ? 'it-IT' : 'en-US') },
  ]

  return (
    <div>
      <PageSectionHeader
        title={t('dashboard.title')}
        subtitle={t('dashboard.welcome', { name: user?.first_name || user?.username })}
        actions={(
          <EuiButtonGroup
            legend={t('dashboard.title')}
            options={PERIODS.map((p) => ({ id: p.key, label: t(p.labelKey) }))}
            idSelected={period}
            onChange={(id) => setPeriod(id)}
          />
        )}
      />

      <EuiSpacer size="l" />

      {loading ? (
        <EuiText textAlign="center"><p>{t('loading')}</p></EuiText>
      ) : (
        <EuiFlexGroup direction="column" gutterSize="l">
          <EuiFlexItem>
            <EuiFlexGroup wrap gutterSize="m">
              <EuiFlexItem css={{ minWidth: 180 }}><MetricCard title={t('dashboard.metrics.customers')} value={stats?.totals?.customers || 0} color="primary" /></EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 180 }}><MetricCard title={t('dashboard.metrics.weighings')} value={stats?.totals?.weighings || 0} color="accent" /></EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 180 }}><MetricCard title={t('dashboard.metrics.queued')} value={stats?.totals?.queued_tickets || 0} color="default" /></EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 180 }}><MetricCard title={t('dashboard.metrics.olive_today')} value={`${(stats?.totals?.olive_kg_today || 0).toFixed(0)} kg`} color="primary" /></EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 180 }}><MetricCard title={t('dashboard.metrics.oil_produced')} value={`${(stats?.totals?.oil_liters_total || 0).toFixed(1)} L`} color="accent" /></EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 180 }}>
                <MetricCard
                  title={t('dashboard.metrics.oil_in_tanks')}
                  value={`${(stats?.totals?.oil_in_tanks_total || 0).toFixed(1)} L`}
                  color="default"
                  subtitle={t('dashboard.metrics.active_tanks', { count: stats?.totals?.active_tanks || 0 })}
                />
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlexItem>

          <EuiFlexItem>
            <EuiFlexGroup gutterSize="m">
              <EuiFlexItem grow={2}>
                <EuiPanel paddingSize="m" hasBorder>
                  <EuiTitle size="s">
                    <h2>{period === 'day' ? t('dashboard.weights_heading_day') : period === 'month' ? t('dashboard.weights_heading_month') : t('dashboard.weights_heading_week')}</h2>
                  </EuiTitle>
                  {stats?.period_stats && (
                    <>
                      <EuiSpacer size="s" />
                      <EuiFlexGroup gutterSize="l" wrap>
                        <EuiFlexItem grow={false}><EuiText size="s" color="subdued">{t('dashboard.stats_total')}: <strong>{stats.period_stats.total_kg.toFixed(0)} kg</strong></EuiText></EuiFlexItem>
                        <EuiFlexItem grow={false}><EuiText size="s" color="subdued">{t('dashboard.stats_max')}: <strong>{stats.period_stats.max_kg.toFixed(0)} kg</strong></EuiText></EuiFlexItem>
                        <EuiFlexItem grow={false}><EuiText size="s" color="subdued">{t('dashboard.stats_min')}: <strong>{stats.period_stats.min_kg.toFixed(0)} kg</strong></EuiText></EuiFlexItem>
                        <EuiFlexItem grow={false}><EuiText size="s" color="subdued">{t('dashboard.stats_count')}: <strong>{stats.period_stats.count}</strong></EuiText></EuiFlexItem>
                      </EuiFlexGroup>
                    </>
                  )}
                  <EuiSpacer size="m" />
                  <BarsChart items={stats?.charts?.period_weights || []} euiTheme={euiTheme} />
                </EuiPanel>
              </EuiFlexItem>

              <EuiFlexItem grow={1}>
                <EuiPanel paddingSize="m" hasBorder>
                  <EuiTitle size="s"><h2>{t('dashboard.queue_by_status')}</h2></EuiTitle>
                  <EuiSpacer size="m" />
                  <HorizontalBars items={stats?.charts?.queue_by_status || []} euiTheme={euiTheme} />
                </EuiPanel>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlexItem>

          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiTitle size="s"><h2>{t('dashboard.prediction_title')}</h2></EuiTitle>
              <EuiText size="s" color="subdued"><p>{t('dashboard.prediction_desc')}</p></EuiText>

              <EuiSpacer size="m" />

              <EuiFlexGroup wrap gutterSize="s">
                <EuiFlexItem css={{ minWidth: 190 }}><MetricCard title={t('dashboard.prediction_metrics.weighing_to_queue')} value={`${(stats?.operations?.kpis?.avg_weighing_to_queue_minutes || 0).toFixed(1)} min`} color="primary" /></EuiFlexItem>
                <EuiFlexItem css={{ minWidth: 190 }}><MetricCard title={t('dashboard.prediction_metrics.queue_to_milling')} value={`${(stats?.operations?.kpis?.avg_queue_to_milling_minutes || 0).toFixed(1)} min`} color="default" /></EuiFlexItem>
                <EuiFlexItem css={{ minWidth: 190 }}><MetricCard title={t('dashboard.prediction_metrics.milling_duration')} value={`${(stats?.operations?.kpis?.avg_milling_minutes || 0).toFixed(1)} min`} color="accent" /></EuiFlexItem>
                <EuiFlexItem css={{ minWidth: 190 }}><MetricCard title={t('dashboard.prediction_metrics.total_cycle')} value={`${(stats?.operations?.kpis?.avg_total_cycle_minutes || 0).toFixed(1)} min`} color="primary" /></EuiFlexItem>
                <EuiFlexItem css={{ minWidth: 190 }}><MetricCard title={t('dashboard.prediction_metrics.avg_throughput')} value={`${(stats?.operations?.kpis?.throughput_liters_per_hour || 0).toFixed(2)} L/h`} color="default" /></EuiFlexItem>
              </EuiFlexGroup>

              <EuiSpacer size="m" />

              <EuiText>
                <p>{t('dashboard.next_start', { minutes: (stats?.operations?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}</p>
              </EuiText>

              <EuiSpacer size="s" />

              <EuiBasicTable
                items={(stats?.operations?.predictions || []).slice(0, 8)}
                columns={predictionColumns}
                itemId="ticket_id"
              />
            </EuiPanel>
          </EuiFlexItem>

          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
                <EuiFlexItem>
                  <EuiTitle size="xs"><h2>{t('dashboard.tanks_fill')}</h2></EuiTitle>
                  <EuiText size="s" color="subdued"><p>{t('dashboard.tanks_desc')}</p></EuiText>
                </EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiText size="s"><strong>{t('dashboard.storage_tanks', { count: stats?.totals?.storage_tanks || 0 })}</strong></EuiText>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="m" />
              <div style={{ maxHeight: `${Math.min(420, Math.max(150, (stats?.charts?.oil_by_tank || []).length * 58))}px`, overflowY: 'auto', paddingRight: '0.2rem' }}>
                <TankChart items={stats?.charts?.oil_by_tank || []} euiTheme={euiTheme} />
              </div>
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGroup>
      )}
    </div>
  )
}
