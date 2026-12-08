import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { medSupplyApi, setApiAuthToken, setOnUnauthorized } from './api';
import type {
  AiDecisionExplanation,
  AiRecommendationCard,
  AuthStatus,
  AuthUser,
  DashboardSnapshot,
  FacilityMedicineCell,
  TransferProposal,
} from './types';
import { ForecastChart } from './components/ForecastChart';
import { FacilityNetworkMap } from './components/FacilityNetworkMap';
import { RecommendationsPanel } from './components/RecommendationsPanel';
import { AuthView } from './components/AuthView';
import {
  DemoToolbar,
  KpiOverviewGrid,
  MobileDrawer,
  NAV_ITEMS,
  SidebarNav,
  TopHeader,
  formatRoleLabel,
  type NavView,
} from './components/AppChrome';

const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const RedistributionView = lazy(() =>
  import('./components/RedistributionView').then((m) => ({ default: m.RedistributionView }))
);
const ProcurementView = lazy(() =>
  import('./components/ProcurementView').then((m) => ({ default: m.ProcurementView }))
);
const PredictionsView = lazy(() =>
  import('./components/PredictionsView').then((m) => ({ default: m.PredictionsView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AiIntelligenceDrawer = lazy(() =>
  import('./components/AiIntelligenceDrawer').then((m) => ({ default: m.AiIntelligenceDrawer }))
);
const BatchModal = lazy(() =>
  import('./components/BatchModal').then((m) => ({ default: m.BatchModal }))
);

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [modalMode, setModalMode] = useState<'batch' | 'usage' | null>(null);
  const [modalInitialFac, setModalInitialFac] = useState<string | undefined>(undefined);
  const [modalInitialMed, setModalInitialMed] = useState<string | undefined>(undefined);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiExplanation, setAiExplanation] = useState<AiDecisionExplanation | null>(null);
  const [lastAiFocus, setLastAiFocus] = useState<{
    medicineId?: string;
    facilityId?: string;
    transferId?: string;
    question?: string;
  }>({});

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage((cur) => (cur === msg ? null : cur)), 3500);
  };

  const resetSessionState = useCallback(() => {
    setApiAuthToken(null);
    setCurrentUser(null);
    setSnapshot(null);
    setAiOpen(false);
    setModalMode(null);
    medSupplyApi.getAuthStatus().then(setAuthStatus).catch(() => {});
  }, []);

  useEffect(() => {
    setOnUnauthorized(resetSessionState);
    return () => setOnUnauthorized(null);
  }, [resetSessionState]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await medSupplyApi.getDashboard();
      setSnapshot(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load supply intelligence dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    medSupplyApi
      .getAuthStatus()
      .then((status) => setAuthStatus(status))
      .catch(() => setAuthStatus({ hasAdmin: false, passcodeRequired: false }));
  }, []);

  useEffect(() => {
    if (currentUser) {
      loadDashboard();
    }
  }, [currentUser, loadDashboard]);

  const handleAuthenticated = (token: string, user: AuthUser) => {
    setApiAuthToken(token);
    setCurrentUser(user);
    setAuthStatus({ hasAdmin: true, passcodeRequired: authStatus?.passcodeRequired ?? false });
    setActiveView('dashboard');
  };

  const handleLogout = async () => {
    try {
      await medSupplyApi.logout();
    } catch {
      // Ignore network errors on sign out
    }
    resetSessionState();
  };

  const handleSimulate = async (body: { days?: number; reset?: boolean }) => {
    setSimBusy(true);
    try {
      const updated = await medSupplyApi.simulate(body);
      setSnapshot(updated);
      showToast(
        body.reset
          ? 'Network simulation reset to Day 0.'
          : `Simulated +${body.days} day${body.days === 1 ? '' : 's'} of consumption & transit.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimBusy(false);
    }
  };

  const handleTransferAction = async (
    transferId: string,
    action: 'approve' | 'dispatch' | 'complete' | 'reject'
  ) => {
    setBusyItemId(transferId);
    try {
      const updated = await medSupplyApi.transferAction(transferId, action);
      setSnapshot(updated);
      const label =
        action === 'approve'
          ? 'Transfer approved for dispatch.'
          : action === 'dispatch'
            ? 'Transfer dispatched and in transit.'
            : action === 'complete'
              ? 'Transfer received at destination facility.'
              : 'Transfer proposal dismissed.';
      showToast(label);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Transfer update failed');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleOrderAction = async (orderId: string, action: 'order' | 'receive') => {
    setBusyItemId(orderId);
    try {
      const updated = await medSupplyApi.orderAction(orderId, action);
      setSnapshot(updated);
      showToast(action === 'order' ? 'Purchase order approved with supplier.' : 'Supplier stock received into inventory.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Order update failed');
    } finally {
      setBusyItemId(null);
    }
  };

  const triggerAiExplain = async (focus: {
    medicineId?: string;
    facilityId?: string;
    transferId?: string;
    question?: string;
  }) => {
    setLastAiFocus(focus);
    setAiOpen(true);
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await medSupplyApi.explainDecision(focus);
      setAiExplanation(result);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gemini AI explanation failed');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRecommendationAction = (rec: AiRecommendationCard) => {
    setActiveView(rec.targetView);
  };

  const openModal = (mode: 'batch' | 'usage', facId?: string, medId?: string) => {
    setModalInitialFac(facId);
    setModalInitialMed(medId);
    setModalMode(mode);
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Dashboard';

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-100 via-sky-100 to-blue-200/70 flex items-center justify-center p-6">
        <div className="bg-white/90 border border-blue-200 rounded-xl px-6 py-4 text-sm text-slate-600">
          Checking MedSupply security status...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthView authStatus={authStatus} onAuthenticated={handleAuthenticated} />;
  }

  const canEdit = currentUser.role === 'admin' || currentUser.role === 'pharmacist';
  const isAdmin = currentUser.role === 'admin';
  const roleLabel = formatRoleLabel(currentUser.role);

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-100 via-sky-100 to-blue-200/70 text-slate-900 flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-slate-900 focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      <SidebarNav
        activeView={activeView}
        currentUser={currentUser}
        roleLabel={roleLabel}
        onSelectView={setActiveView}
        onAskAi={() => triggerAiExplain({})}
        onLogout={handleLogout}
      />

      <MobileDrawer
        open={mobileNavOpen}
        activeView={activeView}
        currentUser={currentUser}
        roleLabel={roleLabel}
        onClose={() => setMobileNavOpen(false)}
        onSelectView={setActiveView}
        onLogout={handleLogout}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopHeader
          activeView={activeView}
          activeNavLabel={activeNavLabel}
          currentUser={currentUser}
          roleLabel={roleLabel}
          canEdit={canEdit}
          onOpenMobileMenu={() => setMobileNavOpen(true)}
          onSelectView={setActiveView}
          onOpenLogBatch={() => openModal('batch', selectedFacilityId ?? undefined, undefined)}
          onLogout={handleLogout}
        />

        {snapshot && (
          <DemoToolbar
            currentSimDay={snapshot.currentSimDay}
            canEdit={canEdit}
            isAdmin={isAdmin}
            simBusy={simBusy}
            onSimulate={handleSimulate}
            onAskAi={() => triggerAiExplain({})}
          />
        )}

        <main id="main-content" className="flex-1 p-3.5 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5 sm:space-y-6">
          {toastMessage && (
            <div
              role="status"
              aria-live="polite"
              className="bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg flex items-center justify-between gap-4"
            >
              <span>{toastMessage}</span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse" />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
              </div>
            </div>
          ) : loadError ? (
            <div role="alert" className="bg-white border border-red-200 rounded-xl p-8 text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-red-700 mx-auto" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">Unable to load database snapshot</h2>
              <p className="text-sm text-slate-600">{loadError}</p>
              <button
                type="button"
                onClick={loadDashboard}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : snapshot ? (
            <Suspense
              fallback={<div className="h-64 bg-white/80 border border-slate-200 rounded-xl p-6 animate-pulse" />}
            >
              {activeView === 'dashboard' && (
                <div className="space-y-6">
                  <KpiOverviewGrid snapshot={snapshot} />

                  <section aria-label="Supply forecast, hospital network, and recommendations" className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                    <div className="xl:col-span-5 flex flex-col">
                      <ForecastChart
                        series={snapshot.forecastSeries}
                        onSelectSeries={(s) =>
                          triggerAiExplain({
                            question: `Explain the depletion curve for ${s.medicineName} at ${s.facilityName} (${s.daysUntilStockout} days left).`,
                          })
                        }
                      />
                    </div>

                    <div className="xl:col-span-4 flex flex-col">
                      <FacilityNetworkMap
                        facilityStatuses={snapshot.facilityStatuses}
                        transfers={snapshot.transfers}
                        selectedFacilityId={selectedFacilityId}
                        onSelectFacility={(facId) => setSelectedFacilityId((cur) => (cur === facId ? null : facId))}
                      />
                    </div>

                    <div className="xl:col-span-3 flex flex-col">
                      <RecommendationsPanel
                        recommendations={snapshot.recommendations}
                        onAction={handleRecommendationAction}
                        onExplain={(rec) =>
                          triggerAiExplain({
                            medicineId: rec.medicineId,
                            facilityId: rec.facilityId,
                            transferId: rec.relatedTransferId,
                          })
                        }
                      />
                    </div>
                  </section>

                  <InventoryView
                    snapshot={snapshot}
                    canEdit={canEdit}
                    selectedFacilityId={selectedFacilityId}
                    onSelectFacility={setSelectedFacilityId}
                    onOpenLogBatch={(facId, medId) => openModal('batch', facId, medId)}
                    onOpenRecordUsage={(facId, medId) => openModal('usage', facId, medId)}
                  />
                </div>
              )}

              {activeView === 'inventory' && (
                <InventoryView
                  snapshot={snapshot}
                  canEdit={canEdit}
                  selectedFacilityId={selectedFacilityId}
                  onSelectFacility={setSelectedFacilityId}
                  onOpenLogBatch={(facId, medId) => openModal('batch', facId, medId)}
                  onOpenRecordUsage={(facId, medId) => openModal('usage', facId, medId)}
                />
              )}

              {activeView === 'predictions' && (
                <PredictionsView
                  snapshot={snapshot}
                  onExplainCell={(cell: FacilityMedicineCell) =>
                    triggerAiExplain({ medicineId: cell.medicineId, facilityId: cell.facilityId })
                  }
                />
              )}

              {activeView === 'redistribution' && (
                <RedistributionView
                  snapshot={snapshot}
                  canEdit={canEdit}
                  busyId={busyItemId}
                  onTransferAction={handleTransferAction}
                  onExplainTransfer={(trf: TransferProposal) =>
                    triggerAiExplain({
                      medicineId: trf.medicineId,
                      facilityId: trf.targetFacilityId,
                      transferId: trf.id,
                    })
                  }
                />
              )}

              {activeView === 'procurement' && (
                <ProcurementView
                  snapshot={snapshot}
                  canEdit={canEdit}
                  busyId={busyItemId}
                  onOrderAction={handleOrderAction}
                  onCreateManualOrder={async (data) => {
                    const updated = await medSupplyApi.createOrder(data);
                    setSnapshot(updated);
                    showToast('Purchase order placed with supplier.');
                  }}
                />
              )}

              {activeView === 'reports' && <ReportsView snapshot={snapshot} />}

              {activeView === 'settings' && (
                <SettingsView
                  snapshot={snapshot}
                  currentUser={currentUser}
                  simBusy={simBusy}
                  onResetNetwork={() => handleSimulate({ reset: true })}
                  onToast={showToast}
                  onAddFacility={async (data) => {
                    const updated = await medSupplyApi.addFacility(data);
                    setSnapshot(updated);
                    showToast(`Added ${data.name} to your hospital network.`);
                  }}
                />
              )}
            </Suspense>
          ) : null}
        </main>
      </div>

      <Suspense fallback={null}>
        <BatchModal
          mode={modalMode}
          facilities={snapshot?.facilities ?? []}
          medicines={snapshot?.medicines ?? []}
          initialFacilityId={modalInitialFac}
          initialMedicineId={modalInitialMed}
          onClose={() => setModalMode(null)}
          onSubmitBatch={async (data) => {
            const updated = await medSupplyApi.addBatch(data);
            setSnapshot(updated);
            showToast('New medicine batch saved to database.');
          }}
          onSubmitUsage={async (data) => {
            const updated = await medSupplyApi.recordUsage(data);
            setSnapshot(updated);
            showToast('Daily medicine usage logged.');
          }}
        />

        <AiIntelligenceDrawer
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          loading={aiLoading}
          error={aiError}
          explanation={aiExplanation}
          onRetryExplain={() => triggerAiExplain(lastAiFocus)}
        />
      </Suspense>
    </div>
  );
}
