import React from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// 시계열 한 줄짜리 차트 (dataviz 규칙 : 축 하나, 얇은 선, 흐린 격자, 마우스를 올리면 툴팁)
function Tip({ active, payload, label, unit }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip">
      <div className="muted">{label}</div>
      <div className="chart-tip-value">{payload[0].value}{unit}</div>
    </div>
  );
}

export default function TrendChart({ data, dataKey, unit = '', domain, ticks, step, reference, height = 140, ariaLabel }) {
  return (
    <div className="chart" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#e7ebef" />
          <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#66727f' }} tickLine={false} axisLine={{ stroke: '#d6dce2' }} interval="preserveStartEnd" minTickGap={40} />
          <YAxis domain={domain} ticks={ticks} allowDecimals={false} tick={{ fontSize: 11, fill: '#66727f' }} tickLine={false} axisLine={false} width={48} unit={unit} />
          <Tooltip content={<Tip unit={unit} />} cursor={{ stroke: '#8a95a1', strokeWidth: 1 }} isAnimationActive={false} />
          {reference && (
            <ReferenceLine
              y={reference.value}
              stroke="#4a5664"
              strokeDasharray="4 4"
              label={{ value: reference.label, position: 'insideTopRight', fontSize: 11, fill: '#4a5664' }}
            />
          )}
          <Line
            type={step ? 'stepAfter' : 'linear'}
            dataKey={dataKey}
            stroke="#2a78d6"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, stroke: '#ffffff', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
