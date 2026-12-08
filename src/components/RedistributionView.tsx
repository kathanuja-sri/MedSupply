import React from 'react';
import { ArrowRight, Check, Truck, PackageCheck, X, BrainCircuit } from 'lucide-react';
import type { DashboardSnapshot, TransferProposal } from '../types';

interface RedistributionViewProps {
  snapshot: DashboardSnapshot;
  canEdit: boolean;
  busyId: string | null;
  onTransferAction: (transferId: string, action: 'approve' | 'dispatch' | 'complete' | 'reject') => void;
  onExplainTransfer: (trf: TransferProposal) => void;
}

export const RedistributionView: React.FC<RedistributionViewProps> = ({
  snapshot,
  canEdit,
  busyId,
  onTransferAction,
  onExplainTransfer,
}) => {
  const statusLabel = (trf: TransferProposal) => {
    switch (trf.status) {
      case 'proposed':
        return <span className="text-amber-700 font-medium">Proposed · Pending Authorization</span>;
      case 'approved':
        return <span className="text-teal-700 font-medium">Approved · Ready to Dispatch</span>;
      case 'in_transit':
        return (
          <span className="text-blue-700 font-medium font-mono tabular-nums">
            In Transit · {trf.remainingTransitDays}d remaining
          </span>
        );
      case 'completed':
        return <span className="text-emerald-700 font-medium">Completed · Stock Delivered</span>;
      case 'rejected':
        return <span className="text-slate-500">Dismissed</span>;
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Smart Resource Redistribution Queue</h2>
          <p className="text-xs text-slate-500 mt-1">
            Matches surplus and near-expiry lots against predicted facility stockouts while verifying cold-chain and transit constraints.
          </p>
        </div>
        <div className="text-xs text-slate-600 font-mono tabular-nums">
          Units Rescued to Date: <strong className="text-emerald-700">{snapshot.kpis.unitsRescuedByTransfers}</strong>
        </div>
      </div>

      {snapshot.transfers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          No inter-facility transfers are currently proposed. Advance simulation days or log consumption to detect new imbalances.
        </div>
      ) : (
        <div className="space-y-3">
          {snapshot.transfers.map((trf) => {
            const isBusy = busyId === trf.id;
            return (
              <div
                key={trf.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {statusLabel(trf)}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">Lot {trf.lotCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Transit: {trf.transitDays}d</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{trf.medicineName}</h3>
                    <span className="text-xs font-mono tabular-nums font-semibold text-teal-800">
                      {trf.quantity} units
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                    <span className="font-medium">{trf.sourceFacilityName}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span className="font-medium">{trf.targetFacilityName}</span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {trf.reason} {trf.impactSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onExplainTransfer(trf)}
                    className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <BrainCircuit className="w-3.5 h-3.5 text-teal-700" />
                    AI Rationale
                  </button>

                  {canEdit && trf.status === 'proposed' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onTransferAction(trf.id, 'approve')}
                        className="px-3.5 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onTransferAction(trf.id, 'dispatch')}
                        className="px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Dispatch Now
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onTransferAction(trf.id, 'reject')}
                        className="px-3 py-2 text-xs font-medium border border-slate-200 text-slate-600 hover:text-red-700 hover:border-red-200 rounded-lg flex items-center gap-1 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Dismiss
                      </button>
                    </>
                  )}

                  {canEdit && trf.status === 'approved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onTransferAction(trf.id, 'dispatch')}
                      className="px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Mark Dispatched
                    </button>
                  )}

                  {canEdit && trf.status === 'in_transit' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onTransferAction(trf.id, 'complete')}
                      className="px-3.5 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <PackageCheck className="w-3.5 h-3.5" />
                      Confirm Receipt
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
