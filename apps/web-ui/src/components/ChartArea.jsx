import React from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { EuiPanel, EuiText, useEuiTheme } from '@elastic/eui'
import { useTranslation } from 'react-i18next'

export default function ChartArea({ data = [], dataKey = 'kg', labelKey = 'label' }) {
  const { t } = useTranslation()
  const { euiTheme } = useEuiTheme()

  if (!data || data.length === 0) {
    return (
      <EuiText size="s" color="subdued">
        <p>{t('common.no_data')}</p>
      </EuiText>
    )
  }

  return (
    <EuiPanel paddingSize="s" hasShadow={false} hasBorder>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={euiTheme.colors.lightShade} />
            <XAxis dataKey={labelKey} stroke={euiTheme.colors.subduedText} />
            <YAxis stroke={euiTheme.colors.subduedText} />
            <Tooltip />
            <Line type="monotone" dataKey={dataKey} stroke={euiTheme.colors.primary} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </EuiPanel>
  )
}
