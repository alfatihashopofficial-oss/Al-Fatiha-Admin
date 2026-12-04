import React from 'react';
import { Megaphone } from 'lucide-react';
import { NoticeItem } from '../../types/commerce';

interface ScrollingNoticeBarProps {
  notices: NoticeItem[];
}

/**
 * Slim Scrolling Notice Bar (Phase 1)
 * -----------------------------------
 * - Placed directly below the hero banner.
 * - Continuously scrolls text from right to left without causing page horizontal overflow.
 * - Designed as a reusable component ready to consume active notices from Cloud Firestore.
 */
export const ScrollingNoticeBar: React.FC<ScrollingNoticeBarProps> = ({ notices }) => {
  const activeNotices = notices
    .filter((n) => n.active)
    .sort((a, b) => a.priority - b.priority);

  if (activeNotices.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Store announcements"
      className="w-full bg-emerald-950 text-emerald-50 border-b border-emerald-900/80 overflow-hidden"
    >
      <div className="max-w-7xl mx-auto flex items-center h-9 sm:h-10 px-3 sm:px-6 overflow-hidden">
        {/* Static Left Label */}
        <div className="flex items-center gap-1.5 pr-3 mr-3 border-r border-emerald-800/90 shrink-0 bg-emerald-950 z-10">
          <Megaphone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="text-[11px] sm:text-xs font-semibold tracking-wide text-amber-300 whitespace-nowrap">
            Notice
          </span>
        </div>

        {/* Right-to-Left Continuous Marquee Viewport */}
        <div className="relative flex-1 overflow-hidden">
          <div className="animate-alfatiha-marquee items-center">
            {/* Render sequence twice for seamless -50% loop */}
            {[0, 1].map((passIndex) => (
              <div
                key={passIndex}
                aria-hidden={passIndex === 1}
                className="flex items-center shrink-0"
              >
                {activeNotices.map((notice) => (
                  <div key={`${passIndex}-${notice.id}`} className="flex items-center shrink-0">
                    <span className="text-xs sm:text-[13px] font-medium text-emerald-50/95 whitespace-nowrap px-4">
                      {notice.text}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-amber-400/70 text-xs select-none px-2"
                    >
                      ·
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
