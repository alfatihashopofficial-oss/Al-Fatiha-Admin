import React, { useState } from 'react';
import { Monitor } from 'lucide-react';

interface WebsitePackagePreviewImageProps {
  src?: string;
  alt: string;
  packageName?: string;
  className?: string;
}

export const WebsitePackagePreviewImage: React.FC<WebsitePackagePreviewImageProps> = ({
  src,
  alt,
  packageName,
  className = '',
}) => {
  const [hasError, setHasError] = useState(false);
  const cleanSrc = String(src || '').trim();
  const showImage = Boolean(cleanSrc) && !hasError;

  if (!showImage) {
    return (
      <div
        className={`relative w-full aspect-video bg-slate-100 border-b border-slate-200 overflow-hidden flex flex-col justify-between p-4 select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        {/* Minimal editorial wireframe preview fallback */}
        <div className="flex items-center justify-between border-b border-slate-200/90 pb-2.5">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-300" />
            <span className="w-2 h-2 rounded-full bg-slate-300" />
            <span className="w-2 h-2 rounded-full bg-slate-300" />
          </div>
          <div className="h-2.5 w-24 rounded bg-slate-200" />
        </div>
        <div className="grid grid-cols-12 gap-2.5 my-auto py-2">
          <div className="col-span-7 bg-white rounded-lg border border-slate-200/80 p-2.5 space-y-1.5">
            <div className="h-2 w-12 rounded bg-blue-600/20" />
            <div className="h-2.5 w-4/5 rounded bg-slate-200" />
            <div className="h-2 w-2/3 rounded bg-slate-100" />
          </div>
          <div className="col-span-5 bg-white rounded-lg border border-slate-200/80 p-2 flex flex-col items-center justify-center gap-1">
            <Monitor className="w-5 h-5 text-blue-700/70" />
            <span className="text-[11px] font-medium text-slate-600 text-center line-clamp-1">
              {packageName || 'E-commerce Preview'}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="h-6 rounded bg-white border border-slate-200/80" />
          <div className="h-6 rounded bg-white border border-slate-200/80" />
          <div className="h-6 rounded bg-white border border-slate-200/80" />
        </div>
      </div>
    );
  }

  return (
    <div className={`relative w-full aspect-video bg-slate-100 overflow-hidden ${className}`}>
      <img
        src={cleanSrc}
        alt={alt}
        loading="lazy"
        onError={() => setHasError(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
    </div>
  );
};
