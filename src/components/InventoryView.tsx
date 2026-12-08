import React, { useMemo, useState } from 'react';
import { Search, Plus, Activity, ChevronDown, ChevronRight } from 'lucide-react';
import type { DashboardSnapshot, Facility, FacilityMedicineCell, InventoryBatch } from '../types';

interface InventoryViewProps {
  snapshot: DashboardSnapshot;
  canEdit: boolean;
  selectedFacilityId: string | null;
  onSelectFacility: (id: string | null) => void;
  onOpenLogBatch: (facilityId?: string, medicineId?: string) => void;
  onOpenRecordUsage: (facilityId: string, medicineId: string) => void;
}

type FilterMode = 'all' | 'critical' | 'expiring' | 'surplus';

export const InventoryView: React.FC<InventoryViewProps> = ({
  snapshot,
  canEdit,
  selectedFacilityId,
  onSelectFacility,
  onOpenLogBatch,
  onOpenRecordUsage,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [expandedMedId, setExpandedMedId] = useState<string | null>(snapshot.medicines[0]?.id ?? null);

  const { facilityMap, cellMap, cellsByMedicine, batchesByMedicine } = useMemo(() => {
    const fMap = new Map<string, Facility>();
    for (const fac of snapshot.facilities) {
      fMap.set(fac.id, fac);
    }

    const cMap = new Map<string, FacilityMedicineCell>();
    const cByMed = new Map<string, FacilityMedicineCell[]>();
    for (const cell of snapshot.matrixCells) {
      cMap.set(`${cell.facilityId}::${cell.medicineId}`, cell);
      if (!selectedFacilityId || cell.facilityId === selectedFacilityId) {
        const list = cByMed.get(cell.medicineId) ?? [];
        list.push(cell);
        cByMed.set(cell.medicineId, list);
      }
    }

    const bByMed = new Map<string, InventoryBatch[]>();
    for (const batch of snapshot.batches) {
      if (!selectedFacilityId || batch.facilityId === selectedFacilityId) {
        const list = bByMed.get(batch.medicineId) ?? [];
        list.push(batch);
        bByMed.set(batch.medicineId, list);
      }
    }

    return {
      facilityMap: fMap,
      cellMap: cMap,
      cellsByMedicine: cByMed,
      batchesByMedicine: bByMed,
    };
  }, [snapshot.facilities, snapshot.matrixCells, snapshot.batches, selectedFacilityId]);

  const filteredMedicines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.medicines.filter((med) => {
      const matchesSearch =
        !q ||
        med.name.toLowerCase().includes(q) ||
        med.genericName.toLowerCase().includes(q) ||
        med.category.toLowerCase().includes(q);

      if (!matchesSearch) return false;
      if (filterMode === 'all') return true;

      const medCells = cellsByMedicine.get(med.id) ?? [];
      if (filterMode === 'critical') return medCells.some((c) => c.daysUntilStockout <= 7);
      if (filterMode === 'expiring') return medCells.some((c) => c.expiringBeforeUseUnits >= 5 || c.earliestExpiryDays <= 30);
      if (filterMode === 'surplus') return medCells.some((c) => c.riskLevel === 'surplus');
      return true;
    });
  }, [snapshot.medicines, search, filterMode, cellsByMedicine]);

  const renderCellStatus = (cell: FacilityMedicineCell) => {
    if (cell.daysUntilStockout <= 7) {
      return (
        <span className="text-red-700 font-medium text-xs">
          Critical · {cell.daysUntilStockout}d left
        </span>
      );
    }
    if (cell.expiringBeforeUseUnits >= 5) {
      return (
        <span className="text-amber-700 font-medium text-xs">
          Expiry Risk · {cell.expiringBeforeUseUnits}u unused
        </span>
      );
    }
    if (cell.riskLevel === 'surplus') {
      return (
        <span className="text-emerald-700 font-medium text-xs">
          Surplus · {cell.daysUntilStockout}d cover
        </span>
      );
    }
    return (
      <span className="text-slate-600 text-xs">
        Healthy · {cell.daysUntilStockout}d left
      </span>
    );
  };

  const visibleFacilities = selectedFacilityId
    ? snapshot.facilities.filter((f) => f.id === selectedFacilityId)
    : snapshot.facilities;

  return (
    <div className="space-y-5">
      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search medicines or categories"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search medicines or categories..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <select
            value={selectedFacilityId ?? ''}
            onChange={(e) => onSelectFacility(e.target.value || null)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-teal-700"
            aria-label="Filter by healthcare facility"
          >
            <option value="">All Facilities ({snapshot.facilities.length})</option>
            {snapshot.facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: 'All Items' },
              { id: 'critical', label: 'Stockout Risk' },
              { id: 'expiring', label: 'Expiring Soon' },
              { id: 'surplus', label: 'Surplus' },
            ] as Array<{ id: FilterMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cross-Facility Inventory Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Cross-Facility Medicine Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare stock quantities, burn rates, and lot expirations across all facilities. Click any row to expand lot details.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => onOpenLogBatch()}
              className="px-3.5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Batch
            </button>
          )}
        </div>

        {filteredMedicines.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">No medicines match your current search or filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilterMode('all');
                onSelectFacility(null);
              }}
              className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredMedicines.map((med) => (
                <div key={med.id} className="p-4 space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{med.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {med.category} · {med.storageTemp === 'cold_chain' ? 'Needs Fridge (2–8°C)' : 'Room Temperature'} · Lead {med.supplierLeadDays}d
                    </p>
                  </div>

                  <div className="space-y-2">
                    {visibleFacilities.map((fac) => {
                      const cell = cellMap.get(`${fac.id}::${med.id}`);
                      if (!cell) return null;
                      return (
                        <div
                          key={fac.id}
                          className="bg-slate-50 border border-slate-200/80 rounded-lg p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">{fac.name}</p>
                            <div className="mt-0.5">{renderCellStatus(cell)}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                              {cell.totalQuantity} {med.unit}
                            </div>
                            {canEdit && (
                              <div className="flex items-center justify-end gap-2 mt-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenRecordUsage(fac.id, med.id)}
                                  className="text-[11px] font-medium text-teal-700 cursor-pointer"
                                >
                                  Log Usage
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => onOpenLogBatch(fac.id, med.id)}
                                  className="text-[11px] font-medium text-slate-700 cursor-pointer"
                                >
                                  + Batch
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Medicine & Storage</th>
                    {visibleFacilities.map((f) => (
                      <th key={f.id} className="py-3 px-4">
                        {f.code} · {f.region}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right">Lead Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredMedicines.map((med) => {
                    const isExpanded = expandedMedId === med.id;
                    const medBatches = batchesByMedicine.get(med.id) ?? [];

                    return (
                      <React.Fragment key={med.id}>
                        <tr className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-4 align-top">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-controls={`lots-${med.id}`}
                              onClick={() => setExpandedMedId(isExpanded ? null : med.id)}
                              className="flex items-start gap-2 text-left w-full cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded-md"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                              )}
                              <div>
                                <p className="font-semibold text-slate-900 group-hover:text-teal-800">{med.name}</p>
                                <p className="text-xs text-slate-500 mt-0.5">
                                  {med.category} · {med.storageTemp === 'cold_chain' ? 'Needs Fridge (2–8°C)' : 'Room Temperature'}
                                </p>
                              </div>
                            </button>
                          </td>

                          {visibleFacilities.map((fac) => {
                            const cell = cellMap.get(`${fac.id}::${med.id}`);
                            if (!cell) return <td key={fac.id} className="py-3.5 px-4 text-slate-400">—</td>;

                            return (
                              <td key={fac.id} className="py-3.5 px-4 align-top">
                                <div className="font-mono tabular-nums font-semibold text-slate-900">
                                  {cell.totalQuantity} {med.unit}
                                </div>
                                <div className="mt-0.5">{renderCellStatus(cell)}</div>
                                {canEdit && (
                                  <div className="mt-1.5 flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenRecordUsage(fac.id, med.id);
                                      }}
                                      className="text-[11px] font-medium text-teal-700 hover:underline flex items-center gap-1 cursor-pointer"
                                    >
                                      <Activity className="w-3 h-3" />
                                      Log Usage
                                    </button>
                                    <span className="text-slate-300">·</span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenLogBatch(fac.id, med.id);
                                      }}
                                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                                    >
                                      + Batch
                                    </button>
                                  </div>
                                )}
                              </td>
                            );
                          })}

                          <td className="py-3.5 px-4 text-right align-top font-mono tabular-nums text-xs text-slate-600">
                            {med.supplierLeadDays} days
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr id={`lots-${med.id}`} className="bg-slate-50/70">
                            <td colSpan={visibleFacilities.length + 2} className="px-6 py-3.5">
                              <div className="text-xs font-semibold text-slate-700 mb-2">
                                Active Lot Batches ({medBatches.length})
                              </div>
                              {medBatches.length === 0 ? (
                                <p className="text-xs text-slate-500">No active batches on record for this medicine.</p>
                              ) : (
                                <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
                                  <table className="w-full text-left text-xs">
                                    <thead>
                                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                        <th className="py-2 px-3">Batch / Lot</th>
                                        <th className="py-2 px-3">Hospital</th>
                                        <th className="py-2 px-3 text-right">Stock Left</th>
                                        <th className="py-2 px-3 text-right">Used Per Day</th>
                                        <th className="py-2 px-3 text-right">Expires In</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {medBatches.map((batch) => {
                                        const fac = facilityMap.get(batch.facilityId);
                                        return (
                                          <tr key={batch.id}>
                                            <td className="py-2 px-3 font-mono font-medium text-slate-900">{batch.lotCode}</td>
                                            <td className="py-2 px-3 text-slate-700">{fac?.name ?? batch.facilityId}</td>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                                              {batch.quantity} {med.unit}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                              {batch.dailyConsumptionRate}/day
                                            </td>
                                            <td
                                              className={`py-2 px-3 text-right font-mono tabular-nums font-medium ${
                                                batch.expiresInDays <= 20
                                                  ? 'text-red-700'
                                                  : batch.expiresInDays <= 30
                                                    ? 'text-amber-700'
                                                    : 'text-slate-700'
                                              }`}
                                            >
                                              {batch.expiresInDays} days
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
