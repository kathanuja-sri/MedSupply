import React from 'react';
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
import type { AuthUser, DashboardSnapshot } from '../types';
import { MedSupplyLogo } from './MedSupplyLogo';

export type NavView =
  | 'dashboard'
  | 'inventory'
  | 'predictions'
  | 'redistribution'
  | 'procurement'
  | 'reports'
  | 'settings';

export const NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', Icon: Package },
  { id: 'predictions', label: 'Predictions', Icon: TrendingDown },
  { id: 'redistribution', label: 'Redistribution', Icon: ArrowLeftRight },
  { id: 'procurement', label: 'Procurement', Icon: ShoppingCart },
  { id: 'reports', label: 'Reports', Icon: FileBarChart },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function formatRoleLabel(role: AuthUser['role']): string {
  if (role === 'admin') return 'Admin';
  if (role === 'pharmacist') return 'Pharmacist';
  return 'Viewer';
}

interface SidebarNavProps {
  activeView: NavView;
  currentUser: AuthUser;
  roleLabel: string;
  onSelectView: (view: NavView) => void;
  onAskAi: () => void;
  onLogout: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeView,
  currentUser,
  roleLabel,
  onSelectView,
  onAskAi,
  onLogout,
}) => (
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
              onClick={() => onSelectView(id)}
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
        onClick={onAskAi}
        className="w-full px-3.5 py-2.5 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-800 flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <BrainCircuit className="w-4 h-4 text-teal-700" aria-hidden="true" />
        AI Decision Intelligence
      </button>

      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 truncate">{currentUser.name}</p>
          <p className="text-[11px] text-slate-500">{roleLabel}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Sign out"
          aria-label="Sign out"
          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  </aside>
);

interface MobileDrawerProps {
  open: boolean;
  activeView: NavView;
  currentUser: AuthUser;
  roleLabel: string;
  onClose: () => void;
  onSelectView: (view: NavView) => void;
  onLogout: () => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  open,
  activeView,
  currentUser,
  roleLabel,
  onClose,
  onSelectView,
  onLogout,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/40">
      <aside className="w-64 bg-white h-full border-r border-slate-200 flex flex-col justify-between p-4">
        <div>
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <MedSupplyLogo compact />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation menu"
              className="p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <nav className="mt-4 space-y-1" aria-label="Mobile navigation">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={activeView === id ? 'page' : undefined}
                onClick={() => {
                  onSelectView(id);
                  onClose();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                  activeView === id ? 'bg-teal-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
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
            onClick={onLogout}
            className="px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>
    </div>
  );
};

interface TopHeaderProps {
  activeView: NavView;
  activeNavLabel: string;
  currentUser: AuthUser;
  roleLabel: string;
  canEdit: boolean;
  onOpenMobileMenu: () => void;
  onSelectView: (view: NavView) => void;
  onOpenLogBatch: () => void;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeView,
  activeNavLabel,
  currentUser,
  roleLabel,
  canEdit,
  onOpenMobileMenu,
  onSelectView,
  onOpenLogBatch,
  onLogout,
}) => (
  <>
    <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sm:gap-8">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="lg:hidden">
          <MedSupplyLogo compact />
        </div>
        <h1 className="hidden lg:block text-lg font-semibold text-slate-900 whitespace-nowrap shrink-0">
          {activeNavLabel}
        </h1>
      </div>

      <nav className="hidden xl:flex items-center gap-6 text-sm text-slate-600" aria-label="Quick section links">
        <button type="button" onClick={() => onSelectView('dashboard')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
          Overview
        </button>
        <button type="button" onClick={() => onSelectView('inventory')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
          Facilities
        </button>
        <button type="button" onClick={() => onSelectView('redistribution')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
          Transfers
        </button>
        <button type="button" onClick={() => onSelectView('procurement')} className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer">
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
            onClick={onOpenLogBatch}
            className="px-3.5 sm:px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Log Batch
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="lg:hidden px-2.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg inline-flex items-center gap-1 cursor-pointer"
          aria-label="Sign out"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
      {NAV_ITEMS.map(({ id, label }) => {
        const isActive = activeView === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectView(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isActive ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  </>
);

interface DemoToolbarProps {
  currentSimDay: number;
  canEdit: boolean;
  isAdmin: boolean;
  simBusy: boolean;
  onSimulate: (body: { days?: number; reset?: boolean }) => void;
  onAskAi: () => void;
}

export const DemoToolbar: React.FC<DemoToolbarProps> = ({
  currentSimDay,
  canEdit,
  isAdmin,
  simBusy,
  onSimulate,
  onAskAi,
}) => (
  <div className="bg-blue-50/90 border-b border-blue-200/80 px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <span className="font-mono font-semibold text-slate-900 tabular-nums">Demo Day {currentSimDay}</span>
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
            onClick={() => onSimulate({ days: 1 })}
            className="px-3 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3 h-3 text-teal-700" aria-hidden="true" />
            Next Day (+1)
          </button>
          <button
            type="button"
            disabled={simBusy}
            onClick={() => onSimulate({ days: 3 })}
            className="px-3 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <FastForward className="w-3 h-3 text-teal-700" aria-hidden="true" />
            Skip 3 Days (+3)
          </button>
        </>
      )}
      {isAdmin && (
        <button
          type="button"
          disabled={simBusy}
          onClick={() => onSimulate({ reset: true })}
          className="px-2.5 py-2 sm:py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:text-slate-900 rounded-md inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          Reset Demo
        </button>
      )}
      <button
        type="button"
        onClick={onAskAi}
        className="px-3 py-2 sm:py-1.5 text-xs font-medium border border-teal-700/30 bg-teal-100/70 hover:bg-teal-100 text-teal-900 rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
      >
        <BrainCircuit className="w-3.5 h-3.5" aria-hidden="true" />
        Ask AI
      </button>
    </div>
  </div>
);

export const KpiOverviewGrid: React.FC<{ snapshot: DashboardSnapshot }> = ({ snapshot }) => (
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
);
