import React, { useState } from 'react';

interface DriveOperatorLogoProps {
  operatorId: string;
  name?: string;
  shortCode?: string;
  logoUrl?: string;
  brandColor?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-9 h-9',
  md: 'w-11 h-11',
  lg: 'w-14 h-14',
};

function renderBuiltInSvgBrand(slug: string, name: string, shortCode: string, brandColor: string) {
  const key = slug.trim().toLowerCase();

  if (key.includes('robi')) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-white">
        <svg viewBox="0 0 48 48" className="w-[74%] h-[74%]" aria-hidden="true">
          {/* Geometric multi-facet Robi diamond emblem + Bangla label */}
          <polygon points="27,5 35,10 27,15" fill="#F97316" />
          <polygon points="35,10 35,20 27,15" fill="#FACC15" />
          <polygon points="35,20 27,25 27,15" fill="#E11D48" />
          <polygon points="27,15 27,25 19,20" fill="#BE123C" />
          <polygon points="19,20 27,15 19,10" fill="#FB7185" />
          <polygon points="19,10 27,5 27,15" fill="#EA580C" />
          <text
            x="24"
            y="41"
            textAnchor="middle"
            fill="#C8102E"
            fontSize="13.5"
            fontWeight="800"
            fontFamily="sans-serif"
          >
            রবি
          </text>
        </svg>
      </div>
    );
  }

  if (key.includes('airtel')) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-white">
        <svg viewBox="0 0 48 48" className="w-[78%] h-[78%]" aria-hidden="true">
          <path
            d="M27.5 10.5c-4.4 0-8.6 2.8-9.8 6.4-.5 1.6.5 2.7 2 2.2 2.4-.8 4.4-2.5 5.4-4.2.5-.9 1.6-.6 1.5.4-.4 4.1-4.8 7.5-9.5 8.1-2.5.3-4-1.3-3.1-3.8C15.8 14 21.8 9 28.1 9c4.7 0 7.7 2.9 7.1 7.1-.7 4.7-5.5 8.6-10.3 8.9-1.9.1-3.1-1.3-2.2-2.9.6-1.1 2-1.5 3.1-1.1 1.6.6 4.4-1.2 4.8-4.1.4-3-1.2-6.4-3.1-6.4z"
            fill="#DC2626"
          />
          <text
            x="24"
            y="40"
            textAnchor="middle"
            fill="#DC2626"
            fontSize="11.5"
            fontWeight="800"
            fontFamily="sans-serif"
          >
            airtel
          </text>
        </svg>
      </div>
    );
  }

  if (key.includes('banglalink') || key === 'bl') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-white">
        <svg viewBox="0 0 48 48" className="w-[78%] h-[78%]" aria-hidden="true">
          <rect x="11" y="9" width="26" height="24" rx="5" fill="#F97316" />
          <path
            d="M12 15c4-2 7 3 11 1s7-3 13 0M12 22c5-2 8 2 13 0s7-2 11 1M12 28c5-1 9 2 14 0s6-1 10 1"
            stroke="#1E293B"
            strokeWidth="2.1"
            fill="none"
            strokeLinecap="round"
          />
          <rect x="11" y="34" width="26" height="6" rx="2" fill="#EA580C" />
          <text
            x="24"
            y="38.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="5.2"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            banglalink
          </text>
        </svg>
      </div>
    );
  }

  if (key.includes('grameen') || key === 'gp') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-white">
        <svg viewBox="0 0 48 48" className="w-[80%] h-[80%]" aria-hidden="true">
          <path
            d="M24 18c-3.5-5.5 2-10 6.5-6.5 3.5 2.7.5 8-6.5 6.5z"
            fill="#0284C7"
          />
          <path
            d="M24 18c5.8-2.8 9.2 3 5 6.5-3 2.5-7.8-.2-5-6.5z"
            fill="#0EA5E9"
          />
          <path
            d="M24 18c1.6 6.2-4.8 8.8-7.4 4.4-1.9-3.2 1.2-7.5 7.4-4.4z"
            fill="#38BDF8"
          />
          <path
            d="M24 18c-6.2 1.6-8.4-4.6-4.1-7.2 3-1.8 7 1.3 4.1 7.2z"
            fill="#0369A1"
          />
          <text
            x="24"
            y="39"
            textAnchor="middle"
            fill="#0F172A"
            fontSize="6.4"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            grameenphone
          </text>
        </svg>
      </div>
    );
  }

  if (key.includes('teletalk') || key === 'tt') {
    return (
      <div className="w-full h-full flex items-center justify-center bg-white">
        <svg viewBox="0 0 48 48" className="w-[74%] h-[74%]" aria-hidden="true">
          <rect x="8" y="8" width="32" height="32" rx="7" fill="#4D9E2A" />
          <rect x="8" y="16" width="32" height="12" fill="#84CC16" opacity="0.35" />
          <text
            x="24"
            y="26.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="8.8"
            fontWeight="800"
            fontFamily="sans-serif"
          >
            টেলিটক
          </text>
        </svg>
      </div>
    );
  }

  const label = (shortCode || name.slice(0, 3) || 'OP').toUpperCase().slice(0, 4);
  return (
    <div
      className="w-full h-full flex items-center justify-center font-extrabold text-white text-xs tracking-tight"
      style={{ backgroundColor: brandColor || '#EA580C' }}
    >
      {label}
    </div>
  );
}

export const DriveOperatorLogo: React.FC<DriveOperatorLogoProps> = ({
  operatorId,
  name = '',
  shortCode = '',
  logoUrl = '',
  brandColor = '#EA580C',
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUrl = String(logoUrl || '').trim();
  const showCustomImage = Boolean(cleanUrl) && !imgFailed;

  return (
    <div
      className={`rounded-full overflow-hidden flex items-center justify-center shrink-0 bg-white ${SIZE_CLASSES[size]} ${className}`}
    >
      {showCustomImage ? (
        <img
          src={cleanUrl}
          alt={name || operatorId}
          className="w-full h-full object-contain p-1"
          onError={() => setImgFailed(true)}
        />
      ) : (
        renderBuiltInSvgBrand(operatorId, name, shortCode, brandColor)
      )}
    </div>
  );
};
