import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Facility, Medicine } from '../types';

interface BatchModalProps {
  mode: 'batch' | 'usage' | null;
  facilities: Facility[];
  medicines: Medicine[];
  initialFacilityId?: string;
  initialMedicineId?: string;
  onClose: () => void;
  onSubmitBatch: (data: {
    facilityId: string;
    medicineId: string;
    lotCode: string;
    quantity: number;
    dailyConsumptionRate: number;
    expiresInDays: number;
  }) => Promise<void>;
  onSubmitUsage: (data: {
    facilityId: string;
    medicineId: string;
    unitsUsed: number;
  }) => Promise<void>;
}

export const BatchModal: React.FC<BatchModalProps> = ({
  mode,
  facilities,
  medicines,
  initialFacilityId,
  initialMedicineId,
  onClose,
  onSubmitBatch,
  onSubmitUsage,
}) => {
  const [facilityId, setFacilityId] = useState('');
  const [medicineId, setMedicineId] = useState('');
  const [lotCode, setLotCode] = useState('LOT-2026-01');
  const [quantity, setQuantity] = useState(40);
  const [dailyRate, setDailyRate] = useState(2.0);
  const [expiresInDays, setExpiresInDays] = useState(45);
  const [unitsUsed, setUnitsUsed] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode) {
      setFacilityId(initialFacilityId || facilities[0]?.id || '');
      setMedicineId(initialMedicineId || medicines[0]?.id || '');
      setError(null);
    }
  }, [mode, initialFacilityId, initialMedicineId, facilities, medicines]);

  useEffect(() => {
    if (!mode) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mode, onClose]);

  if (!mode) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedFacilityId = facilityId || facilities[0]?.id || '';
    const resolvedMedicineId = medicineId || medicines[0]?.id || '';

    if (!resolvedFacilityId || !resolvedMedicineId) {
      setError('Please select both a hospital and a medicine.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (mode === 'batch') {
        await onSubmitBatch({
          facilityId: resolvedFacilityId,
          medicineId: resolvedMedicineId,
          lotCode,
          quantity,
          dailyConsumptionRate: dailyRate,
          expiresInDays,
        });
      } else {
        await onSubmitUsage({
          facilityId: resolvedFacilityId,
          medicineId: resolvedMedicineId,
          unitsUsed,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save record');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'batch' ? 'Add Medicine Batch' : 'Record Medicine Usage'}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            {mode === 'batch' ? 'Add New Medicine Stock' : 'Record Medicine Used'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label htmlFor="modal-facility" className="block text-xs font-semibold text-slate-700 mb-1">
              Hospital / Clinic
            </label>
            <select
              id="modal-facility"
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="modal-medicine" className="block text-xs font-semibold text-slate-700 mb-1">
              Medicine
            </label>
            <select
              id="modal-medicine"
              value={medicineId}
              onChange={(e) => setMedicineId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          {mode === 'batch' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="modal-lot" className="block text-xs font-semibold text-slate-700 mb-1">
                    Batch / Lot Number
                  </label>
                  <input
                    id="modal-lot"
                    type="text"
                    required
                    value={lotCode}
                    onChange={(e) => setLotCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="modal-quantity" className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity (units)
                  </label>
                  <input
                    id="modal-quantity"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="modal-rate" className="block text-xs font-semibold text-slate-700 mb-1">
                    Used Per Day (units)
                  </label>
                  <input
                    id="modal-rate"
                    type="number"
                    min={0.5}
                    step={0.25}
                    required
                    value={dailyRate}
                    onChange={(e) => setDailyRate(Math.max(0.25, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="modal-expiry" className="block text-xs font-semibold text-slate-700 mb-1">
                    Expires In (days)
                  </label>
                  <input
                    id="modal-expiry"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="modal-units-used" className="block text-xs font-semibold text-slate-700 mb-1">
                How Many Units Were Used?
              </label>
              <input
                id="modal-units-used"
                type="number"
                min={1}
                step={0.5}
                required
                value={unitsUsed}
                onChange={(e) => setUnitsUsed(Math.max(0.5, Number(e.target.value)))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Takes stock from the batch expiring soonest first so nothing is wasted.
              </p>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : mode === 'batch' ? 'Save Stock' : 'Save Usage'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
