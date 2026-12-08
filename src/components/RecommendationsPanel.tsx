import React from 'react';
import { AlertTriangle, ArrowLeftRight, ShoppingCart, BrainCircuit } from 'lucide-react';
import type { AiRecommendationCard } from '../types';

interface RecommendationsPanelProps {
  recommendations: AiRecommendationCard[];
  onAction: (rec: AiRecommendationCard) => void;
  onExplain: (rec: AiRecommendationCard) => void;
}

export const RecommendationsPanel: React.FC<RecommendationsPanelProps> = ({
  recommendations,
  onAction,
  onExplain,
}) => {
  const getStyle = (rec: AiRecommendationCard) => {
    switch (rec.severity) {
      case 'critical':
        return {
          container: 'bg-red-50/70 border-red-200',
          iconWrap: 'text-red-700',
          cta: 'bg-red-700 hover:bg-red-800 text-white',
          Icon: AlertTriangle,
        };
      case 'warning':
        return {
          container: 'bg-emerald-50/60 border-emerald-200',
          iconWrap: 'text-emerald-700',
          cta: 'bg-teal-700 hover:bg-teal-800 text-white',
          Icon: ArrowLeftRight,
        };
      default:
        return {
          container: 'bg-slate-50 border-slate-200',
          iconWrap: 'text-slate-700',
          cta: 'bg-slate-900 hover:bg-slate-800 text-white',
          Icon: ShoppingCart,
        };
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI Recommendations</h2>
          <p className="text-xs text-slate-500 mt-1">
            Prioritized actions to prevent shortages and expiry waste
          </p>
        </div>
      </div>

      {recommendations.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
          All facilities are balanced with sufficient safety stock and low expiry risk.
        </div>
      ) : (
        <div className="space-y-3">
          {recommendations.map((rec) => {
            const { container, iconWrap, cta, Icon } = getStyle(rec);
            return (
              <div
                key={rec.id}
                className={`border rounded-lg p-3.5 transition-colors ${container}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconWrap}`} />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                        {rec.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {rec.description}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => onExplain(rec)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <BrainCircuit className="w-3.5 h-3.5 text-teal-700" />
                    Why?
                  </button>
                  <button
                    type="button"
                    onClick={() => onAction(rec)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${cta}`}
                  >
                    {rec.ctaLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
