import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  TrendingDown,
  ArrowLeftRight,
  ShoppingCart,
  FileBarChart,
  Settings,
  Plus,
  Play,
  FastForward,
  RotateCcw,
  BrainCircuit,
  AlertTriangle,
  Clock,
  Pill,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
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
import { MedSupplyLogo } from './components/MedSupplyLogo';
import { AuthView } from './components/AuthView';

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

type NavView =
  | 'dashboard'
  | 'inventory'
  | 'predictions'
  | 'redistribution'
  | 'procurement'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavView; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', Icon: Package },
  { id: 'predictions', label: 'Predictions', Icon: TrendingDown },
  { id: 'redistribution', label: 'Redistribution', Icon: ArrowLeftRight },
  { id: 'procurement', label: 'Procurement', Icon: ShoppingCart },
  { id: 'reports', label: 'Reports', Icon: FileBarChart },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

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
  const roleLabel =
    currentUser.role === 'admin'
      ? 'Admin'
      : currentUser.role === 'pharmacist'
        ? 'Pharmacist'
        : 'Viewer';

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-100 via-sky-100 to-blue-200/70 text-slate-900 flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-slate-900 focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar (248px) */}
      <aside className="hidden lg:flex w-[248px] shrink-0 bg-white/95 border-r border-blue-200/80 flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-blue-200/70 bg-gradient-to-r from-blue-100/80 to-sky-50">
            <MedSupplyLogo />
          </div>

          <nav className="p-3 space-y-1" aria-label="Main navigation">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive = activeView === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveView(id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <button
            type="button"
            onClick={() => triggerAiExplain({})}
            className="w-full px-3.5 py-2.5 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-800 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <BrainCircuit className="w-4 h-4 text-teal-700" />
            AI Decision Intelligence
          </button>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{currentUser.name}</p>
              <p className="text-[11px] text-slate-500">{roleLabel}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/40">
          <aside className="w-64 bg-white h-full border-r border-slate-200 flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <MedSupplyLogo compact />
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {NAV_ITEMS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveView(id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      activeView === id ? 'bg-teal-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">{currentUser.name}</p>
                <p className="text-[11px] text-slate-500">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compliant 3-Zone Top Header */}
        <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sm:gap-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <MedSupplyLogo compact />
            </div>
            <h1 className="hidden lg:block text-lg font-semibold text-slate-900 whitespace-nowrap shrink-0">
              {activeNavLabel}
            </h1>
          </div>

          <nav className="hidden xl:flex items-center gap-6 text-sm text-slate-600">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveView('inventory')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Facilities
            </button>
            <button
              type="button"
              onClick={() => setActiveView('redistribution')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Transfers
            </button>
            <button
              type="button"
              onClick={() => setActiveView('procurement')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Orders
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden md:inline text-xs text-slate-600">
              {currentUser.name} · <strong className="text-slate-900">{roleLabel}</strong>
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setModalInitialFac(selectedFacilityId ?? undefined);
                  setModalInitialMed(undefined);
                  setModalMode('batch');
                }}
                className="px-3.5 sm:px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Batch
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden px-2.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Mobile Quick Section Strip */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {NAV_ITEMS.map(({ id, label }) => {
            const isActive = activeView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveView(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Demo Time Controls */}
        {snapshot && (
          <div className="bg-blue-50/90 border-b border-blue-200/80 px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                Demo Day {snapshot.currentSimDay}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {canEdit
                  ? 'Test mode: automatically uses soonest-expiring medicine batches first'
                  : 'Read-only Viewer access · Ask an Admin to enable stock edits'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <button
                    type="button"
                    disabled={simBusy}
                    onClick={() => handleSimulate({ days: 1 })}
                    className="px-3 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3 h-3 text-teal-700" />
                    Next Day (+1)
                  </button>
                  <button
                    type="button"
                    disabled={simBusy}
                    onClick={() => handleSimulate({ days: 3 })}
                    className="px-3 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <FastForward className="w-3 h-3 text-teal-700" />
                    Skip 3 Days (+3)
                  </button>
                </>
              )}
              {isAdmin && (
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => handleSimulate({ reset: true })}
                  className="px-2.5 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:text-slate-900 rounded-md inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Demo
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerAiExplain({})}
                className="px-3 py-2 sm:py-1.5 text-xs font-medium border border-teal-700/30 bg-teal-100/70 hover:bg-teal-100 text-teal-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <BrainCircuit className="w-3.5 h-3.5" />
                Ask AI
              </button>
            </div>
          </div>
        )}

        {/* Workspace Viewport */}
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
              fallback={
                <div className="h-64 bg-white/80 border border-slate-200 rounded-xl p-6 animate-pulse" />
              }
            >
              {activeView === 'dashboard' && (
                <div className="space-y-6">
                  {/* 4-Column KPI Row with soft semantic tints */}
                  <section aria-label="Key supply metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="bg-gradient-to-br from-teal-50/90 to-white border border-teal-200/80 rounded-xl p-5 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-slate-600">Total Medicines Tracked</p>
                        <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                          {snapshot.kpis.totalMedicinesTracked}
                        </p>
                        <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                          {snapshot.kpis.totalUnitsNetwork} total units across {snapshot.facilities.length} hospitals
                        </p>
                      </div>
                      <Pill className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
                    </div>

                    <div className="bg-gradient-to-br from-rose-50/90 to-white border border-rose-200/80 rounded-xl p-5 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-slate-600">At Risk of Stockout</p>
                        <p className="text-3xl font-bold font-mono tabular-nums text-red-700 mt-1.5">
                          {snapshot.kpis.atRiskStockoutCount}
                        </p>
                        <p className="text-xs text-red-700 mt-1 font-medium">Within 7 days · Needs action</p>
                      </div>
                      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" aria-hidden="true" />
                    </div>

                    <div className="bg-gradient-to-br from-amber-50/90 to-white border border-amber-200/80 rounded-xl p-5 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-slate-600">Expiring Soon</p>
                        <p className="text-3xl font-bold font-mono tabular-nums text-amber-700 mt-1.5">
                          {snapshot.kpis.expiringSoonCount}
                        </p>
                        <p className="text-xs text-amber-700 mt-1 font-medium">Batches within 30 days</p>
                      </div>
                      <Clock className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
                    </div>

                    <div className="bg-gradient-to-br from-emerald-50/90 to-white border border-emerald-200/80 rounded-xl p-5 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-slate-600">Suggested Transfers</p>
                        <p className="text-3xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5">
                          {snapshot.kpis.suggestedTransfersCount}
                        </p>
                        <p className="text-xs text-emerald-700 mt-1 font-mono tabular-nums">
                          {snapshot.kpis.unitsRescuedByTransfers} units rescued so far
                        </p>
                      </div>
                      <ArrowLeftRight className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
                    </div>
                  </section>

                  {/* 3-Panel Dashboard Grid matching reference screenshot */}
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
                        onSelectFacility={(facId) => {
                          setSelectedFacilityId((cur) => (cur === facId ? null : facId));
                        }}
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

                  {/* Compact Live Snapshot Matrix Below the Fold */}
                  <InventoryView
                    snapshot={snapshot}
                    canEdit={canEdit}
                    selectedFacilityId={selectedFacilityId}
                    onSelectFacility={setSelectedFacilityId}
                    onOpenLogBatch={(facId, medId) => {
                      setModalInitialFac(facId);
                      setModalInitialMed(medId);
                      setModalMode('batch');
                    }}
                    onOpenRecordUsage={(facId, medId) => {
                      setModalInitialFac(facId);
                      setModalInitialMed(medId);
                      setModalMode('usage');
                    }}
                  />
                </div>
              )}

              {activeView === 'inventory' && (
                <InventoryView
                  snapshot={snapshot}
                  canEdit={canEdit}
                  selectedFacilityId={selectedFacilityId}
                  onSelectFacility={setSelectedFacilityId}
                  onOpenLogBatch={(facId, medId) => {
                    setModalInitialFac(facId);
                    setModalInitialMed(medId);
                    setModalMode('batch');
                  }}
                  onOpenRecordUsage={(facId, medId) => {
                    setModalInitialFac(facId);
                    setModalInitialMed(medId);
                    setModalMode('usage');
                  }}
                />
              )}

              {activeView === 'predictions' && (
                <PredictionsView
                  snapshot={snapshot}
                  onExplainCell={(cell: FacilityMedicineCell) =>
                    triggerAiExplain({
                      medicineId: cell.medicineId,
                      facilityId: cell.facilityId,
                    })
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

      {/* Modals & AI Slide-over */}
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
