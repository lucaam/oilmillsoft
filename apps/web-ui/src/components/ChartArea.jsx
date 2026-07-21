import React from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'

import { useTranslation } from 'react-i18next';


export default function ChartArea({ data = [], dataKey = 'kg', labelKey = 'label' }) {
  if (!data || data.length === 0) return <div>{t('common.no_data')}</div>
  return (
    <div style={{ width: '100%', height: 240 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey={labelKey} />
          <YAxis />
          <Tooltip />
          <Line type="monotone" dataKey={dataKey} stroke="#c05621" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
❌ ERRORE in ../apps/web-ui/src/components/ChartArea.jsx: impossibile inserire il hook automaticamente. Aggiungilo a mano.
