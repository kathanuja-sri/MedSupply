export type StorageTemp = 'ambient' | 'cold_chain';

export type TransferStatus = 'proposed' | 'approved' | 'in_transit' | 'completed' | 'rejected';

export type OrderStatus = 'recommended' | 'ordered' | 'received';

export type RiskLevel = 'critical' | 'warning' | 'nominal' | 'surplus';

export interface Facility {
  id: string;
  code: string;
  name: string;
  facilityType: string;
  region: string;
  mapX: number;
  mapY: number;
  coldChainCertified: boolean;
  transitDays: Record<string, number>;
}

export interface Medicine {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: string;
  unit: string;
  storageTemp: StorageTemp;
  supplierLeadDays: number;
  unitCost: number;
}

export interface InventoryBatch {
  id: string;
  facilityId: string;
  medicineId: string;
  lotCode: string;
  quantity: number;
  dailyConsumptionRate: number;
  expiresInDays: number;
  updatedAt: string;
}

export interface TransferProposal {
  id: string;
  medicineId: string;
  medicineName: string;
  sourceFacilityId: string;
  sourceFacilityName: string;
  targetFacilityId: string;
  targetFacilityName: string;
  batchId: string;
  lotCode: string;
  quantity: number;
  transitDays: number;
  remainingTransitDays: number;
  status: TransferStatus;
  reason: string;
  impactSummary: string;
  createdAt: string;
}

export interface PurchaseOrder {
  id: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  quantity: number;
  estimatedArrivalDays: number;
  status: OrderStatus;
  totalCost: number;
  reason: string;
  createdAt: string;
}

export interface ConsumptionLog {
  id: number;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  simDay: number;
  unitsConsumed: number;
  unitsExpired: number;
  loggedAt: string;
}

export interface FacilityMedicineCell {
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  totalQuantity: number;
  dailyBurnRate: number;
  daysUntilStockout: number;
  earliestExpiryDays: number;
  expiringBeforeUseUnits: number;
  expiringWithin30DaysUnits: number;
  riskLevel: RiskLevel;
  batches: InventoryBatch[];
}

export interface FacilityOverviewStatus {
  facility: Facility;
  totalUnits: number;
  criticalCount: number;
  expiringCount: number;
  surplusCount: number;
  overallStatus: RiskLevel;
  headlineNote: string;
}

export interface ForecastCurvePoint {
  day: number;
  label: string;
  quantity: number;
}

export interface ForecastCurveSeries {
  id: string;
  label: string;
  facilityName: string;
  medicineName: string;
  daysUntilStockout: number;
  color: string;
  points: ForecastCurvePoint[];
}

export interface AiRecommendationCard {
  id: string;
  type: 'prevent_stockout' | 'redistribute' | 'procurement';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  description: string;
  ctaLabel: string;
  targetView: 'redistribution' | 'procurement' | 'predictions';
  relatedTransferId?: string;
  relatedOrderId?: string;
  medicineId: string;
  facilityId: string;
}

export type UserRole = 'admin' | 'pharmacist' | 'viewer';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthStatus {
  hasAdmin: boolean;
  passcodeRequired: boolean;
}

export interface AuditLogEntry {
  id: number;
  userId: string | null;
  userEmail: string;
  userName: string;
  userRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string;
  createdAt: string;
}

export interface DashboardSnapshot {
  currentSimDay: number;
  kpis: {
    totalMedicinesTracked: number;
    totalUnitsNetwork: number;
    atRiskStockoutCount: number;
    expiringSoonCount: number;
    suggestedTransfersCount: number;
    unitsRescuedByTransfers: number;
    expiredWasteUnits: number;
  };
  facilities: Facility[];
  medicines: Medicine[];
  batches: InventoryBatch[];
  matrixCells: FacilityMedicineCell[];
  facilityStatuses: FacilityOverviewStatus[];
  forecastSeries: ForecastCurveSeries[];
  transfers: TransferProposal[];
  purchaseOrders: PurchaseOrder[];
  recommendations: AiRecommendationCard[];
  recentLogs: ConsumptionLog[];
  auditLogs: AuditLogEntry[];
}

export interface AiDecisionExplanation {
  headline: string;
  rootCause: string;
  affectedFacilities: string[];
  recommendedAction: string;
  urgencyWindow: string;
  riskReductionNote: string;
}
