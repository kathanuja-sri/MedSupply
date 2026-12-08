import React, { useEffect, useState } from 'react';
import { X, BrainCircuit, Send, RefreshCw, AlertCircle } from 'lucide-react';
import type { AiDecisionExplanation } from '../types';
import { medSupplyApi } from '../api';

interface AiIntelligenceDrawerProps {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  error: string | null;
  explanation: AiDecisionExplanation | null;
  onRetryExplain: () => void;
}

export const AiIntelligenceDrawer: React.FC<AiIntelligenceDrawerProps> = ({
  open,
  onClose,
  loading,
  error,
  explanation,
  onRetryExplain,
}) => {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [qaHistory, setQaHistory] = useState<Array<{ q: string; a: string }>>([]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await medSupplyApi.askIntelligence(trimmed);
      setQaHistory((prev) => [{ q: trimmed, a: res.answer }, ...prev]);
      setQuestion('');
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to reach Gemini AI service');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35">
      <div
        className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label="AI Decision Intelligence"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="w-5 h-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">AI Decision Intelligence</h2>
              <p className="text-xs text-slate-500">Root-cause analysis & risk mitigation reasoning</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close AI intelligence panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Structured Explanation Section */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-slate-500 tracking-wide">
                Risk & Redistribution Analysis
              </h3>
              {!loading && (
                <button
                  type="button"
                  onClick={onRetryExplain}
                  className="text-xs text-teal-700 hover:text-teal-800 font-medium flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
              )}
            </div>

            {loading ? (
              <div className="space-y-3 border border-slate-200 rounded-xl p-4">
                <div className="h-4 bg-slate-100 rounded w-3/4 animate-pulse" />
                <div className="h-3 bg-slate-100 rounded w-full animate-pulse" />
                <div className="h-3 bg-slate-100 rounded w-5/6 animate-pulse" />
                <div className="h-16 bg-slate-100 rounded w-full animate-pulse" />
              </div>
            ) : error ? (
              <div className="border border-red-200 bg-red-50 rounded-xl p-4 text-sm text-red-800 space-y-2">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Could not generate AI explanation</span>
                </div>
                <p className="text-xs text-red-700">{error}</p>
                <button
                  type="button"
                  onClick={onRetryExplain}
                  className="px-3 py-1.5 text-xs font-medium bg-red-700 text-white rounded-md hover:bg-red-800 cursor-pointer"
                >
                  Try Again
                </button>
              </div>
            ) : explanation ? (
              <div className="border border-slate-200 rounded-xl p-5 space-y-4 bg-slate-50/50">
                <div>
                  <p className="text-xs font-mono text-teal-700 mb-1">
                    Urgency Window · {explanation.urgencyWindow}
                  </p>
                  <h4 className="text-sm font-semibold text-slate-900 leading-snug">
                    {explanation.headline}
                  </h4>
                </div>

                <div className="pt-3 border-t border-slate-200 space-y-3 text-xs leading-relaxed text-slate-700">
                  <div>
                    <span className="font-semibold text-slate-900 block mb-0.5">Why This Risk Occurs</span>
                    {explanation.rootCause}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900 block mb-1">Affected Facilities</span>
                    <ul className="space-y-1 list-disc list-inside text-slate-700">
                      {explanation.affectedFacilities.map((f, idx) => (
                        <li key={idx}>{f}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900 block mb-0.5">Recommended Action</span>
                    {explanation.recommendedAction}
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg p-3 text-slate-700">
                    <span className="font-semibold text-teal-800 block mb-0.5">Expected Impact</span>
                    {explanation.riskReductionNote}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Interactive Coordinator Q&A */}
          <div className="pt-4 border-t border-slate-200">
            <label htmlFor="ai-question" className="block text-xs font-semibold text-slate-500 tracking-wide mb-2">
              Ask Supply Intelligence
            </label>
            <form onSubmit={handleAsk} className="flex gap-2">
              <input
                id="ai-question"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. What happens if Facility B usage doubles?"
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="px-4 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {asking ? 'Analyzing...' : 'Ask'}
              </button>
            </form>

            {askError && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {askError}
              </p>
            )}

            {qaHistory.length > 0 && (
              <div className="mt-4 space-y-3">
                {qaHistory.map((item, idx) => (
                  <div key={idx} className="border border-slate-200 rounded-lg p-3.5 space-y-1.5 bg-white">
                    <p className="text-xs font-semibold text-slate-900">{item.q}</p>
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{item.a}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
