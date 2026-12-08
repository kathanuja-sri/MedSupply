import React from 'react';
import { BrainCircuit } from 'lucide-react';
import type { DashboardSnapshot, FacilityMedicineCell } from '../types';

export const PredictionsView: React.FC<{
  snapshot: DashboardSnapshot;
  onExplainCell: (cell: FacilityMedicineCell) => void;
}> = ({ snapshot, onExplainCell }) => {
  const rankedCells = [...snapshot.matrixCells].sort(
    (a, b) => a.daysUntilStockout - b.daysUntilStockout || b.expiringBeforeUseUnits - a.expiringBeforeUseUnits
  );

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-sky-50/70 to-white">
        <h2 className="text-base font-semibold text-slate-900">Stockout &amp; Expiry Predictions</h2>
        <p className="text-xs text-slate-600 mt-0.5">
          Shows how many days of medicine remain at each hospital based on daily usage, sorted from most urgent to safest.
        </p>
      </div>

      {/* Mobile Stacked Cards */}
      <div className="md:hidden divide-y divide-slate-200">
        {rankedCells.map((cell) => (
          <div key={`${cell.facilityId}-${cell.medicineId}`} className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{cell.medicineName}</p>
                <p className="text-xs text-slate-600">{cell.facilityName}</p>
              </div>
              <button
                type="button"
                onClick={() => onExplainCell(cell)}
                aria-label={`Explain prediction for ${cell.medicineName} at ${cell.facilityName}`}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 bg-slate-50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <BrainCircuit className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                Explain
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 rounded-lg p-2.5">
              <div>
                <span className="text-slate-500 block">In Stock</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">{cell.totalQuantity}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Runs Out</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    cell.daysUntilStockout <= 7
                      ? 'text-red-700'
                      : cell.daysUntilStockout <= 12
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {cell.daysUntilStockout}d
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Unused Risk</span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {cell.expiringBeforeUseUnits > 0 ? `${cell.expiringBeforeUseUnits} u` : '0'}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-3 px-4">Hospital / Clinic</th>
              <th className="py-3 px-4">Medicine</th>
              <th className="py-3 px-4 text-right">In Stock</th>
              <th className="py-3 px-4 text-right">Used / Day</th>
              <th className="py-3 px-4 text-right">Runs Out In</th>
              <th className="py-3 px-4 text-right">Earliest Expiry</th>
              <th className="py-3 px-4 text-right">May Expire Unused</th>
              <th className="py-3 px-4 text-right">AI Insight</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rankedCells.map((cell) => (
              <tr key={`${cell.facilityId}-${cell.medicineId}`} className="hover:bg-slate-50/80">
                <td className="py-3 px-4 font-medium text-slate-900">{cell.facilityName}</td>
                <td className="py-3 px-4 text-slate-700">{cell.medicineName}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{cell.totalQuantity}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">{cell.dailyBurnRate}</td>
                <td
                  className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                    cell.daysUntilStockout <= 7
                      ? 'text-red-700'
                      : cell.daysUntilStockout <= 12
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {cell.daysUntilStockout}d
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                  {cell.earliestExpiryDays}d
                </td>
                <td
                  className={`py-3 px-4 text-right font-mono tabular-nums ${
                    cell.expiringBeforeUseUnits >= 5 ? 'text-amber-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {cell.expiringBeforeUseUnits > 0 ? `${cell.expiringBeforeUseUnits} u` : '0'}
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => onExplainCell(cell)}
                    aria-label={`Explain prediction for ${cell.medicineName} at ${cell.facilityName}`}
                    className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <BrainCircuit className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    Explain
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
