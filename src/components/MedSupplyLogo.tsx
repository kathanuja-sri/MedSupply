import React from 'react';

interface MedSupplyLogoProps {
  compact?: boolean;
}

export const MedSupplyLogo: React.FC<MedSupplyLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <svg
        width={compact ? 30 : 34}
        height={compact ? 30 : 34}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Clinical teal rounded medical cross */}
        <path
          d="M14 4C14 2.89543 14.8954 2 16 2H20C21.1046 2 22 2.89543 22 4V14H32C33.1046 14 34 14.8954 34 16V20C34 21.1046 33.1046 22 32 22H22V32C22 33.1046 21.1046 34 20 34H16C14.8954 34 14 33.1046 14 32V22H4C2.89543 22 2 21.1046 2 20V16C2 14.8954 2.89543 14 4 14H14V4Z"
          fill="#0F766E"
        />
        {/* Crisp white heartbeat pulse line across cross */}
        <path
          d="M5 18.5H11.5L14 12.5L18 24L21 15.5L23.5 18.5H31"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="leading-tight">
        <span
          className={`font-bold font-display tracking-tight text-slate-900 whitespace-nowrap block ${
            compact ? 'text-base' : 'text-lg'
          }`}
        >
          MedSupply
        </span>
        {!compact && (
          <span className="text-[11px] text-slate-500 block mt-0.5 whitespace-nowrap">
            Predict · Plan · Prevent
          </span>
        )}
      </div>
    </div>
  );
};
