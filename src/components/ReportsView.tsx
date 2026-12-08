import React, { useMemo } from 'react';
import { Download, Shield } from 'lucide-react';
import type { DashboardSnapshot } from '../types';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  // Neutralize spreadsheet formula prefixes to prevent CSV injection
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const ReportsView: React.FC<{ snapshot: DashboardSnapshot }> = ({ snapshot }) => {
  const handleDownloadCsv = () => {
    const headers = [
      'Hospital',
      'Medicine',
      'TotalQuantity',
      'DailyUsageRate',
      'DaysUntilStockout',
      'EarliestExpiryDays',
      'ExpiringBeforeUseUnits',
      'RiskLevel',
    ];
    const rows = snapshot.matrixCells.map((c) => [
      escapeCsvCell(c.facilityName),
      escapeCsvCell(c.medicineName),
      c.totalQuantity,
      c.dailyBurnRate,
      c.daysUntilStockout,
      c.earliestExpiryDays,
      c.expiringBeforeUseUnits,
      escapeCsvCell(c.riskLevel),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `medsupply-day-${snapshot.currentSimDay}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const { rescuedValueEstimate, completedTransfersCount } = useMemo(() => {
    const costByMedicine = new Map<string, number>();
    for (const med of snapshot.medicines) {
      costByMedicine.set(med.id, med.unitCost);
    }
    let valueSum = 0;
    let completedCount = 0;
    for (const trf of snapshot.transfers) {
      if (trf.status === 'completed') {
        completedCount += 1;
        valueSum += trf.quantity * (costByMedicine.get(trf.medicineId) ?? 0);
      }
    }
    return { rescuedValueEstimate: valueSum, completedTransfersCount: completedCount };
  }, [snapshot.medicines, snapshot.transfers]);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Activity &amp; Savings Report</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track units saved by transfers, waste prevented, recent daily usage, and staff audit events.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Download CSV Report
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-emerald-50 to-white border border-emerald-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Medicines Saved by Transfers</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {snapshot.kpis.unitsRescuedByTransfers}
          </p>
        </div>
        <div className="bg-gradient-to-br from-teal-50 to-white border border-teal-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Estimated Value Saved</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-teal-800 mt-1">
            ${rescuedValueEstimate.toFixed(0)}
          </p>
        </div>
        <div className="bg-gradient-to-br from-sky-50 to-white border border-sky-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Completed Transfers</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {completedTransfersCount}
          </p>
        </div>
        <div className="bg-gradient-to-br from-rose-50 to-white border border-rose-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Expired &amp; Wasted Units</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
            {snapshot.kpis.expiredWasteUnits}
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Recent Daily Usage &amp; Expiry Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Day</th>
                <th className="py-2.5 px-4">Hospital</th>
                <th className="py-2.5 px-4">Medicine</th>
                <th className="py-2.5 px-4 text-right">Used</th>
                <th className="py-2.5 px-4 text-right">Expired</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.recentLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">Day {log.simDay}</td>
                  <td className="py-2.5 px-4 text-slate-900 font-medium">{log.facilityName}</td>
                  <td className="py-2.5 px-4 text-slate-700">{log.medicineName}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {log.unitsConsumed}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                      log.unitsExpired > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {log.unitsExpired}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Staff Activity & Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Staff Activity &amp; Audit Trail</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Records who signed in, changed stock, approved transfers, or updated hospital permissions.
            </p>
          </div>
          <Shield className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Staff Member</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 px-4 text-center text-slate-500">
                    No activity events recorded yet.
                  </td>
                </tr>
              ) : (
                snapshot.auditLogs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 whitespace-nowrap">
                      <span className="font-medium">{entry.userName}</span>{' '}
                      <span className="text-slate-500">· {entry.userRole}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-teal-800 whitespace-nowrap">{entry.action}</td>
                    <td className="py-2.5 px-4 text-slate-700">{entry.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
