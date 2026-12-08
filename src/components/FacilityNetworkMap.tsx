import React from 'react';
import { MapPin, ArrowRight } from 'lucide-react';
import type { FacilityOverviewStatus, TransferProposal } from '../types';

interface FacilityNetworkMapProps {
  facilityStatuses: FacilityOverviewStatus[];
  transfers: TransferProposal[];
  selectedFacilityId: string | null;
  onSelectFacility: (facilityId: string) => void;
}

export const FacilityNetworkMap: React.FC<FacilityNetworkMapProps> = ({
  facilityStatuses,
  transfers,
  selectedFacilityId,
  onSelectFacility,
}) => {
  const activeTransfers = transfers.filter(
    (t) => t.status === 'proposed' || t.status === 'approved' || t.status === 'in_transit'
  );

  const statusTone = (status: FacilityOverviewStatus['overallStatus']) => {
    switch (status) {
      case 'critical':
        return {
          stroke: '#dc2626',
          fill: '#fef2f2',
          text: '#b91c1c',
          label: 'At Risk',
        };
      case 'warning':
        return {
          stroke: '#d97706',
          fill: '#fffbeb',
          text: '#b45309',
          label: 'Near Expiry',
        };
      case 'surplus':
        return {
          stroke: '#16a34a',
          fill: '#f0fdf4',
          text: '#15803d',
          label: 'Surplus',
        };
      default:
        return {
          stroke: '#0f766e',
          fill: '#f0fdfa',
          text: '#0f766e',
          label: 'Healthy',
        };
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">Facility Inventory Overview</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Regional network stock balance and suggested redistribution corridors
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
            Surplus
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            Expiry Watch
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
            At Risk
          </span>
        </div>
      </div>

      <div className="relative rounded-lg border border-blue-200 bg-gradient-to-br from-blue-100/80 via-sky-50 to-blue-50 overflow-hidden">
        <svg viewBox="0 0 400 220" className="w-full h-[215px]" role="img" aria-label="Healthcare facility supply map">
          <defs>
            <marker
              id="transfer-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0f766e" />
            </marker>
          </defs>

          {/* Subtle regional map grid lines */}
          {[44, 88, 132, 176].map((y) => (
            <line key={`hy-${y}`} x1="0" y1={y} x2="400" y2={y} stroke="#e2e8f0" strokeWidth="0.7" />
          ))}
          {[80, 160, 240, 320].map((x) => (
            <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2="220" stroke="#e2e8f0" strokeWidth="0.7" />
          ))}

          {/* Regional contour accents */}
          <path
            d="M 35 165 Q 110 110 190 120 T 355 80"
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1.2"
            strokeDasharray="2 4"
          />

          {/* Transfer arcs */}
          {activeTransfers.map((trf, index) => {
            const src = facilityStatuses.find((f) => f.facility.id === trf.sourceFacilityId)?.facility;
            const dst = facilityStatuses.find((f) => f.facility.id === trf.targetFacilityId)?.facility;
            if (!src || !dst) return null;

            const x1 = (src.mapX / 100) * 400;
            const y1 = (src.mapY / 100) * 220;
            const x2 = (dst.mapX / 100) * 400;
            const y2 = (dst.mapY / 100) * 220;
            const cx = (x1 + x2) / 2;
            const cy = (y1 + y2) / 2 - (index % 2 === 0 ? 28 : -24);

            return (
              <g key={trf.id}>
                <path
                  d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                  fill="none"
                  stroke={trf.status === 'in_transit' ? '#16a34a' : '#0f766e'}
                  strokeWidth="2"
                  strokeDasharray={trf.status === 'proposed' ? '5 4' : undefined}
                  markerEnd="url(#transfer-arrow)"
                />
              </g>
            );
          })}

          {/* Facility Nodes */}
          {facilityStatuses.map((fs) => {
            const cx = (fs.facility.mapX / 100) * 400;
            const cy = (fs.facility.mapY / 100) * 220;
            const tone = statusTone(fs.overallStatus);
            const isSelected = selectedFacilityId === fs.facility.id;

            return (
              <g
                key={fs.facility.id}
                className="cursor-pointer"
                onClick={() => onSelectFacility(fs.facility.id)}
              >
                {isSelected && (
                  <circle cx={cx} cy={cy} r="20" fill="none" stroke="#0f766e" strokeWidth="1.5" strokeDasharray="3 2" />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r="13"
                  fill={tone.fill}
                  stroke={tone.stroke}
                  strokeWidth="2.5"
                />
                <text
                  x={cx}
                  y={cy + 3.5}
                  textAnchor="middle"
                  className="text-[9px] font-bold font-mono"
                  fill={tone.text}
                >
                  {fs.facility.code.replace('FAC-', '')}
                </text>

                {/* Label Callout Box */}
                <g transform={`translate(${Math.min(282, Math.max(8, cx - 54))}, ${cy > 140 ? cy - 52 : cy + 18})`}>
                  <rect
                    width="112"
                    height="32"
                    rx="5"
                    fill="#ffffff"
                    stroke={isSelected ? '#0f766e' : '#cbd5e1'}
                    strokeWidth="1"
                  />
                  <text x="8" y="13" className="fill-slate-900 text-[9px] font-semibold">
                    {fs.facility.code} · {tone.label}
                  </text>
                  <text x="8" y="25" className="fill-slate-500 text-[9px] font-mono tabular-nums">
                    {fs.totalUnits} units total
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Facility / Active Route Footer Summary */}
      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        {activeTransfers.length > 0 ? (
          <div className="flex items-center gap-1.5 truncate">
            <ArrowRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span className="truncate">
              Active Route: <strong className="text-slate-900">{activeTransfers[0].sourceFacilityName.split('·')[0].trim()}</strong>
              {' -> '}
              <strong className="text-slate-900">{activeTransfers[0].targetFacilityName.split('·')[0].trim()}</strong>
              {' · '}
              <span className="font-mono tabular-nums">{activeTransfers[0].quantity} units</span>
            </span>
          </div>
        ) : (
          <span>Click any facility node to inspect its inventory batches.</span>
        )}
        <span className="font-mono text-slate-500 tabular-nums shrink-0">
          {facilityStatuses.length} facilities connected
        </span>
      </div>
    </div>
  );
};
