import React, { useState } from 'react';
import { ShoppingCart, PackageCheck, Plus } from 'lucide-react';
import type { DashboardSnapshot } from '../types';

interface ProcurementViewProps {
  snapshot: DashboardSnapshot;
  canEdit: boolean;
  busyId: string | null;
  onOrderAction: (orderId: string, action: 'order' | 'receive') => void;
  onCreateManualOrder: (data: { facilityId: string; medicineId: string; quantity: number }) => Promise<void>;
}

export const ProcurementView: React.FC<ProcurementViewProps> = ({
  snapshot,
  canEdit,
  busyId,
  onOrderAction,
  onCreateManualOrder,
}) => {
  const [facilityId, setFacilityId] = useState(snapshot.facilities[0]?.id ?? '');
  const [medicineId, setMedicineId] = useState(snapshot.medicines[0]?.id ?? '');
  const [quantity, setQuantity] = useState(50);
  const [submitting, setSubmitting] = useState(false);

  React.useEffect(() => {
    if (!facilityId && snapshot.facilities[0]?.id) setFacilityId(snapshot.facilities[0].id);
    if (!medicineId && snapshot.medicines[0]?.id) setMedicineId(snapshot.medicines[0].id);
  }, [facilityId, medicineId, snapshot.facilities, snapshot.medicines]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedFacility = facilityId || snapshot.facilities[0]?.id || '';
    const resolvedMedicine = medicineId || snapshot.medicines[0]?.id || '';
    if (!resolvedFacility || !resolvedMedicine || quantity <= 0 || submitting) return;
    setSubmitting(true);
    try {
      await onCreateManualOrder({ facilityId: resolvedFacility, medicineId: resolvedMedicine, quantity });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Manual Replenishment Order Form */}
      {canEdit && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-end gap-4"
        >
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="po-facility" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Destination Facility
            </label>
            <select
              id="po-facility"
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {snapshot.facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[200px]">
            <label htmlFor="po-medicine" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Essential Medicine
            </label>
            <select
              id="po-medicine"
              value={medicineId}
              onChange={(e) => setMedicineId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {snapshot.medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (Lead: {m.supplierLeadDays}d)
                </option>
              ))}
            </select>
          </div>

          <div className="w-32">
            <label htmlFor="po-quantity" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Order Qty
            </label>
            <input
              id="po-quantity"
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {submitting ? 'Placing...' : 'Place Purchase Order'}
          </button>
        </form>
      )}

      {/* Recommended & Active Purchase Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Intelligent Procurement Queue</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Purchase recommendations generated when local stockout risk cannot be covered by peer facility surplus.
          </p>
        </div>

        {snapshot.purchaseOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No supplier orders needed right now. All predicted shortages can be mitigated through redistribution.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Medicine & Rationale</th>
                  <th className="py-3 px-4">Facility</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">ETA</th>
                  <th className="py-3 px-4 text-right">Est. Cost</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {snapshot.purchaseOrders.map((po) => {
                  const isBusy = busyId === po.id;
                  return (
                    <tr key={po.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 align-top max-w-sm">
                        <p className="font-semibold text-slate-900">{po.medicineName}</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{po.reason}</p>
                      </td>
                      <td className="py-3.5 px-4 align-top text-slate-700">{po.facilityName}</td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums font-medium text-slate-900">
                        {po.quantity}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-slate-600">
                        {po.estimatedArrivalDays}d
                      </td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-slate-900">
                        ${po.totalCost.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs font-medium">
                        {po.status === 'recommended' && <span className="text-amber-700">Suggested</span>}
                        {po.status === 'ordered' && <span className="text-blue-700">Ordered · In Lead Time</span>}
                        {po.status === 'received' && <span className="text-emerald-700">Received</span>}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        {canEdit && po.status === 'recommended' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onOrderAction(po.id, 'order')}
                            className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            Approve PO
                          </button>
                        )}
                        {canEdit && po.status === 'ordered' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onOrderAction(po.id, 'receive')}
                            className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            Receive Stock
                          </button>
                        )}
                        {(!canEdit || po.status === 'received') && (
                          <span className="text-xs text-slate-400">
                            {po.status === 'received' ? 'Closed' : 'View only'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
