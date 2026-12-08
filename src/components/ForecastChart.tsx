import React, { useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import type { ForecastCurveSeries } from '../types';

interface ForecastChartProps {
  series: ForecastCurveSeries[];
  onSelectSeries?: (series: ForecastCurveSeries) => void;
}

export const ForecastChart: React.FC<ForecastChartProps> = ({ series, onSelectSeries }) => {
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const width = 560;
  const height = 250;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxY = useMemo(() => {
    const peak = Math.max(
      100,
      ...series.flatMap((s) => s.points.map((p) => p.quantity))
    );
    return Math.ceil(peak / 25) * 25;
  }, [series]);

  const xScale = (day: number) => padLeft + (day / 14) * plotW;
  const yScale = (qty: number) => padTop + plotH - (qty / maxY) * plotH;

  const criticalSeries = series[0];
  const criticalZeroDay = criticalSeries
    ? Math.min(14, Math.max(0.5, criticalSeries.daysUntilStockout))
    : null;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxY * t));
  const xTicks = [0, 3, 7, 10, 14];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">Predictive Stockout Forecast</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            14-day projected depletion across highest-priority facility stocks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          {series.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectSeries?.(s)}
              className="flex items-center gap-1.5 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span
                className="inline-block w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span className="truncate max-w-[140px]">{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="h-[250px] flex items-center justify-center text-sm text-slate-500">
          No active medicine batches available to forecast.
        </div>
      ) : (
        <div className="relative w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none"
            role="img"
            aria-label="14-day predictive stockout depletion chart"
          >
            {/* Horizontal grid lines */}
            {yTicks.map((tick) => {
              const y = yScale(tick);
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* X-axis day markers */}
            {xTicks.map((d) => {
              const x = xScale(d);
              return (
                <g key={d}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={height - padBottom}
                    stroke="#f1f5f9"
                    strokeWidth="1"
                  />
                  <text
                    x={x}
                    y={height - 10}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    {d === 0 ? 'Today' : `${d} Days`}
                  </text>
                </g>
              );
            })}

            {/* Depletion curves */}
            {series.map((s) => {
              const pathD = s.points
                .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xScale(pt.day).toFixed(1)} ${yScale(pt.quantity).toFixed(1)}`)
                .join(' ');
              return (
                <g key={s.id}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {s.points.map((pt) => (
                    <circle
                      key={pt.day}
                      cx={xScale(pt.day)}
                      cy={yScale(pt.quantity)}
                      r={hoveredDay === pt.day ? 4.5 : 3}
                      fill="#ffffff"
                      stroke={s.color}
                      strokeWidth="2"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredDay(pt.day)}
                      onMouseLeave={() => setHoveredDay(null)}
                    />
                  ))}
                </g>
              );
            })}

            {/* Stockout Risk Callout Pin */}
            {criticalSeries && criticalZeroDay !== null && criticalSeries.daysUntilStockout <= 7 && (
              <g>
                <circle
                  cx={xScale(criticalZeroDay)}
                  cy={yScale(0)}
                  r="5.5"
                  fill="#dc2626"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <g
                  transform={`translate(${Math.min(width - 165, Math.max(padLeft + 10, xScale(criticalZeroDay) - 60))}, ${
                    yScale(0) - 52
                  })`}
                >
                  <rect
                    width="148"
                    height="36"
                    rx="6"
                    fill="#991b1b"
                  />
                  <text
                    x="74"
                    y="15"
                    textAnchor="middle"
                    className="fill-white text-[10px] font-semibold"
                  >
                    Stockout Risk in {criticalSeries.daysUntilStockout}d
                  </text>
                  <text
                    x="74"
                    y="28"
                    textAnchor="middle"
                    className="fill-red-100 text-[9px] font-mono tabular-nums"
                  >
                    {criticalSeries.label.slice(0, 22)}
                  </text>
                </g>
              </g>
            )}

            {/* Hover vertical guide */}
            {hoveredDay !== null && (
              <line
                x1={xScale(hoveredDay)}
                y1={padTop}
                x2={xScale(hoveredDay)}
                y2={height - padBottom}
                stroke="#0f766e"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}
          </svg>

          {hoveredDay !== null && (
            <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="font-mono font-medium text-slate-900">
                {hoveredDay === 0 ? 'Today' : `Day +${hoveredDay}`}:
              </span>
              {series.map((s) => {
                const pt = s.points.find((p) => p.day === hoveredDay);
                return (
                  <span key={s.id} className="font-mono tabular-nums">
                    {s.label}: <strong className="text-slate-900">{pt?.quantity ?? 0}</strong> units
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
