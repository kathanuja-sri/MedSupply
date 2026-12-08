import { GoogleGenAI, Type } from '@google/genai';
import type { AiDecisionExplanation, DashboardSnapshot } from '../src/types.ts';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientHighDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED')
  );
}

function formatFriendlyAiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return 'The AI service is temporarily busy due to high traffic. Please click Try Again in a moment.';
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return 'Please check your GEMINI_API_KEY in Settings > Secrets.';
  }
  return 'Could not complete the AI explanation right now. Please try again.';
}

async function generateWithFallback(
  ai: GoogleGenAI,
  buildParams: (model: string) => Parameters<typeof ai.models.generateContent>[0]
) {
  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ai.models.generateContent(buildParams(model));
      } catch (err) {
        lastError = err;
        if (!isTransientHighDemandError(err)) {
          throw new Error(formatFriendlyAiError(err));
        }
        await sleep(500 * (attempt + 1));
      }
    }
  }

  throw new Error(formatFriendlyAiError(lastError));
}

function summarizeSnapshotForPrompt(snapshot: DashboardSnapshot): string {
  const cellLines = snapshot.matrixCells.map(
    (c) =>
      `- ${c.facilityName} | ${c.medicineName}: ${c.totalQuantity} units, daily_usage=${c.dailyBurnRate}/day, runs_out_in=${c.daysUntilStockout}d, earliest_expiry=${c.earliestExpiryDays}d, expiring_unused=${c.expiringBeforeUseUnits} units, status=${c.riskLevel}`
  );
  const transferLines = snapshot.transfers
    .filter((t) => t.status === 'proposed' || t.status === 'approved' || t.status === 'in_transit')
    .map(
      (t) =>
        `- [${t.status}] Transfer ${t.quantity} ${t.medicineName} (lot ${t.lotCode}) from ${t.sourceFacilityName} -> ${t.targetFacilityName} (delivery ${t.transitDays}d): ${t.impactSummary}`
    );
  const orderLines = snapshot.purchaseOrders
    .filter((o) => o.status !== 'received')
    .map(
      (o) =>
        `- [${o.status}] Order ${o.quantity} ${o.medicineName} for ${o.facilityName} (arrives in ${o.estimatedArrivalDays}d, cost $${o.totalCost})`
    );

  return [
    `Current Demo Day: Day ${snapshot.currentSimDay}`,
    `Network Summary: ${snapshot.kpis.totalMedicinesTracked} medicines, ${snapshot.kpis.atRiskStockoutCount} low-stock warnings (<=7d), ${snapshot.kpis.expiringSoonCount} batches expiring <=30d, ${snapshot.kpis.suggestedTransfersCount} suggested transfers.`,
    'Hospital Stock Table:',
    ...cellLines,
    'Suggested & Active Transfers:',
    ...(transferLines.length ? transferLines : ['- None']),
    'Supplier Orders:',
    ...(orderLines.length ? orderLines : ['- None']),
  ].join('\n');
}

const AI_CACHE_TTL_MS = 45_000;
const AI_CACHE_MAX_ENTRIES = 50;

interface CachedEntry<T> {
  value: T;
  expiresAt: number;
}

const aiResponseCache = new Map<string, CachedEntry<AiDecisionExplanation | { answer: string }>>();

function buildSnapshotFingerprint(snapshot: DashboardSnapshot): string {
  return [
    snapshot.currentSimDay,
    snapshot.kpis.totalUnitsNetwork,
    snapshot.kpis.atRiskStockoutCount,
    snapshot.kpis.expiringSoonCount,
    snapshot.kpis.suggestedTransfersCount,
    snapshot.batches.length,
    snapshot.transfers.length,
    snapshot.purchaseOrders.length,
  ].join(':');
}

function getCachedAi<T extends AiDecisionExplanation | { answer: string }>(key: string): T | null {
  const entry = aiResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    aiResponseCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCachedAi(key: string, value: AiDecisionExplanation | { answer: string }): void {
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey !== undefined) {
      aiResponseCache.delete(oldestKey);
    }
  }
  aiResponseCache.set(key, { value, expiresAt: Date.now() + AI_CACHE_TTL_MS });
}

export async function explainSupplyDecision(
  snapshot: DashboardSnapshot,
  focus: { medicineId?: string; facilityId?: string; transferId?: string; question?: string }
): Promise<AiDecisionExplanation> {
  const cacheKey = `explain:${buildSnapshotFingerprint(snapshot)}:${focus.medicineId ?? ''}:${focus.facilityId ?? ''}:${focus.transferId ?? ''}:${(focus.question ?? '').trim().toLowerCase()}`;
  const cached = getCachedAi<AiDecisionExplanation>(cacheKey);
  if (cached) return cached;

  const ai = getClient();
  const context = summarizeSnapshotForPrompt(snapshot);

  const med = snapshot.medicines.find((m) => m.id === focus.medicineId);
  const fac = snapshot.facilities.find((f) => f.id === focus.facilityId);
  const trf = snapshot.transfers.find((t) => t.id === focus.transferId);

  const focusPrompt = [
    med ? `Focus Medicine: ${med.name} (${med.category}, storage: ${med.storageTemp}, supplier delivery: ${med.supplierLeadDays}d)` : '',
    fac ? `Focus Hospital: ${fac.name} (${fac.facilityType})` : '',
    trf ? `Focus Transfer: ${trf.quantity} units from ${trf.sourceFacilityName} to ${trf.targetFacilityName} (${trf.reason})` : '',
    focus.question ? `User Question: ${focus.question}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateWithFallback(ai, (model) => ({
    model,
    contents: `${context}\n\n${focusPrompt || 'Explain the most urgent medicine shortage and expiry risk across these hospitals and the easiest way to fix it.'}`,
    config: {
      systemInstruction:
        'You are a clear, helpful hospital pharmacy advisor for Project MedSupply. Use simple, everyday English—avoid jargon. Ground every hospital name, unit count, and day number strictly in the provided live data.',
      maxOutputTokens: 512,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING, description: 'Simple 1-sentence summary in plain English.' },
          rootCause: { type: Type.STRING, description: 'Simple explanation of why the shortage or expiry risk is happening.' },
          affectedFacilities: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'List of affected hospitals and what is happening at each one.',
          },
          recommendedAction: {
            type: Type.STRING,
            description: 'Clear next step (transfer or supplier order) in plain English.',
          },
          urgencyWindow: {
            type: Type.STRING,
            description: 'How many days remain before stock runs out or expires.',
          },
          riskReductionNote: {
            type: Type.STRING,
            description: 'How this step prevents waste or protects patients.',
          },
        },
        required: [
          'headline',
          'rootCause',
          'affectedFacilities',
          'recommendedAction',
          'urgencyWindow',
          'riskReductionNote',
        ],
      },
    },
  }));

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('AI returned an empty response. Please try again.');
  }
  const parsed = JSON.parse(rawText) as AiDecisionExplanation;
  setCachedAi(cacheKey, parsed);
  return parsed;
}

export async function askSupplyIntelligence(
  snapshot: DashboardSnapshot,
  question: string
): Promise<{ answer: string }> {
  const normalizedQ = question.trim().toLowerCase();
  const cacheKey = `ask:${buildSnapshotFingerprint(snapshot)}:${normalizedQ}`;
  const cached = getCachedAi<{ answer: string }>(cacheKey);
  if (cached) return cached;

  const ai = getClient();
  const context = summarizeSnapshotForPrompt(snapshot);

  const response = await generateWithFallback(ai, (model) => ({
    model,
    contents: `Live Hospital Network Inventory:\n${context}\n\nQuestion: ${question}`,
    config: {
      systemInstruction:
        'You are the Project MedSupply assistant. Answer in simple, easy-to-understand English using exact hospital names, unit counts, expiry days, and transfer times from the live data. Keep your reply concise (2-4 short sentences).',
      maxOutputTokens: 512,
    },
  }));

  const answer = (response.text ?? '').trim();
  if (!answer) {
    throw new Error('AI returned an empty answer. Please try again.');
  }
  const result = { answer };
  setCachedAi(cacheKey, result);
  return result;
}
