import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { normalizeStgImageUrl } from '../../services/stgService';

export interface StgProductImageProps {
  src?: string | null;
  fallbackSrcs?: Array<string | null | undefined>;
  alt: string;
  className?: string;
  containerClassName?: string;
  compactFallback?: boolean;
  fallbackLabelBn?: string;
}

export const StgProductImage: React.FC<StgProductImageProps> = ({
  src,
  fallbackSrcs,
  alt,
  className = 'w-full h-full object-cover',
  containerClassName = 'w-full h-full',
  compactFallback = false,
  fallbackLabelBn = 'ছবি লোড হয়নি',
}) => {
  const candidates = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of [src, ...(fallbackSrcs || [])]) {
      const normalized = normalizeStgImageUrl(raw);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    }
    return out;
  }, [src, fallbackSrcs]);

  const candidatesKey = candidates.join('|');
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    candidates.length > 0 ? 'loading' : 'error'
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setCandidateIdx(0);
    setStatus(candidates.length > 0 ? 'loading' : 'error');
  }, [candidatesKey, candidates.length]);

  const activeUrl = candidates[candidateIdx] || '';

  useEffect(() => {
    if (!activeUrl) {
      setStatus('error');
      return;
    }
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setStatus('loaded');
      }
    }
  }, [activeUrl]);

  if (!activeUrl || status === 'error') {
    return (
      <div
        className={`relative flex flex-col items-center justify-center bg-slate-100 text-slate-400 select-none overflow-hidden ${containerClassName}`}
        role="img"
        aria-label={alt}
      >
        <ImageOff
          className={compactFallback ? 'w-4 h-4 text-slate-400' : 'w-6 h-6 text-slate-400 mb-1'}
        />
        {!compactFallback && (
          <span className="text-[10px] font-bold text-slate-500 text-center px-1.5 leading-tight">
            {fallbackLabelBn}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden ${containerClassName}`}>
      {status === 'loading' && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-slate-100 via-slate-200/70 to-slate-100 animate-pulse"
        />
      )}
      <img
        ref={imgRef}
        src={activeUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setStatus('loaded')}
        onError={() => {
          if (candidateIdx + 1 < candidates.length) {
            setCandidateIdx((prev) => prev + 1);
            setStatus('loading');
          } else {
            setStatus('error');
          }
        }}
        className={`${className} transition-opacity duration-200 ${
          status === 'loaded' ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
