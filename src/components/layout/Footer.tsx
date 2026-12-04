import React from 'react';
import { Globe, Mail, MessageCircle, Phone, ShoppingBag } from 'lucide-react';
import { KnownRoutePath, ProductCategory, SiteContentRecord } from '../../types/commerce';
import { PRODUCT_CATEGORIES } from '../../services/demoCatalogData';

interface FooterProps {
  onNavigate: (path: KnownRoutePath) => void;
  onSelectCategory: (category: ProductCategory) => void;
  siteContent?: SiteContentRecord;
  isHidden?: boolean;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigate,
  onSelectCategory,
  siteContent,
  isHidden = true,
}) => {
  if (isHidden) {
    return null;
  }

  const brandName = (siteContent?.siteName || '').trim() || 'Al Fatiha Dropshipping Platform';
  const brandLogoUrl = (siteContent?.siteLogoUrl || '').trim() || '/assets/brand-logo.jpg';
  const contactPhone = (siteContent?.contactPhone || '').trim();
  const contactEmail = (siteContent?.contactEmail || '').trim();
  const whatsappNumber = (siteContent?.whatsappNumber || '').trim();
  const facebookUrl = (siteContent?.facebookUrl || '').trim();
  const youtubeUrl = (siteContent?.youtubeUrl || '').trim();

  return (
    <footer className="bg-white border-t border-slate-200/90 text-slate-600">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Brand Summary & Configured Contacts */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <img
                src={brandLogoUrl}
                alt={brandName}
                className="w-8 h-8 rounded-full object-cover border border-emerald-700/30 shrink-0 shadow-xs"
              />
              <span className="font-display text-base font-bold text-slate-900">
                {brandName}
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — আপনার আস্থার প্রথম ধাপ। Your Business. Our Support.
            </p>
            {(contactPhone || contactEmail || whatsappNumber) && (
              <div className="pt-1 space-y-1.5 text-xs text-slate-600">
                {contactPhone && (
                  <p className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#064E3B] shrink-0" />
                    <span>{contactPhone}</span>
                  </p>
                )}
                {whatsappNumber && (
                  <p className="flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>WhatsApp: {whatsappNumber}</span>
                  </p>
                )}
                {contactEmail && (
                  <p className="flex items-center gap-1.5 break-all">
                    <Mail className="w-3.5 h-3.5 text-[#064E3B] shrink-0" />
                    <span>{contactEmail}</span>
                  </p>
                )}
              </div>
            )}
            {(facebookUrl || youtubeUrl) && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                {facebookUrl && (
                  <a
                    href={facebookUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#064E3B] font-semibold hover:underline"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Facebook Page</span>
                  </a>
                )}
                {youtubeUrl && (
                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-rose-700 font-semibold hover:underline"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>YouTube</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Categories */}
          <div>
            <h3 className="text-xs font-semibold text-slate-900 mb-3">প্রোডাক্ট ক্যাটাগরি</h3>
            <ul className="space-y-2 text-xs">
              {PRODUCT_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                <li key={cat}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat);
                      onNavigate('/products');
                    }}
                    className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                  >
                    {cat}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Storefront Navigation */}
          <div>
            <h3 className="text-xs font-semibold text-slate-900 mb-3">প্রধান লিংকসমূহ</h3>
            <ul className="space-y-2 text-xs">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  হোম পেজ
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/products')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  সকল প্রোডাক্ট
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/posts')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  পোস্ট ও আপডেট
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/reseller-dashboard')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  রিসেলার ড্যাশবোর্ড
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/ai-agents')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  AI Agent কিনুন
                </button>
              </li>
            </ul>
          </div>

          {/* Customer & Policies */}
          <div>
            <h3 className="text-xs font-semibold text-slate-900 mb-3">তথ্য ও সহায়তা</h3>
            <ul className="space-y-2 text-xs">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/about')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  আমাদের সম্পর্কে
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/policies')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  নীতিমালা (Policies)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/reviews')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  রিভিউ (Reviews)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="text-slate-600 hover:text-emerald-800 hover:underline transition-colors"
                >
                  লগইন / রেজিস্ট্রেশন
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <p>© {new Date().getFullYear()} {brandName} · Bangladesh (৳ BDT)</p>
          <p>Al Fatiha Dropshipping Platform · Your Business. Our Support.</p>
        </div>
      </div>
    </footer>
  );
};
