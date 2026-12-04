import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import {
  ALL_BANGLADESH_DISTRICTS,
  DistrictEntry,
  getDistrictByName,
  getThanasForDistrict,
  searchDistricts,
} from '../../services/bangladeshLocations';

interface SearchableDistrictSelectorProps {
  selectedDistrict: string;
  onSelectDistrict: (districtEn: string) => void;
  disabled?: boolean;
}

export const SearchableDistrictSelector: React.FC<SearchableDistrictSelectorProps> = ({
  selectedDistrict,
  onSelectDistrict,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentDistrictInfo = useMemo(() => {
    return getDistrictByName(selectedDistrict);
  }, [selectedDistrict]);

  const filteredDistricts = useMemo(() => {
    return searchDistricts(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      // Auto-focus search input
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelect = (district: DistrictEntry) => {
    onSelectDistrict(district.nameEn);
    setIsOpen(false);
    setSearchQuery('');
  };

  return (
    <div className="space-y-1.5 relative" ref={containerRef}>
      <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
        <span>জেলা (District): *</span>
        <span className="text-[10px] text-slate-500 font-normal">
          (৬৪টি জেলার তালিকা থেকে বাছাই করুন)
        </span>
      </label>

      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm flex items-center justify-between focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none cursor-pointer transition-colors hover:bg-slate-50 text-left font-medium"
      >
        <span className="flex items-center gap-2 truncate">
          <MapPin className="w-4 h-4 text-orange-600 shrink-0" />
          {currentDistrictInfo ? (
            <span className="truncate">
              <b>{currentDistrictInfo.bn}</b>{' '}
              <span className="text-slate-500 font-normal">({currentDistrictInfo.name})</span>
            </span>
          ) : (
            <span className="text-slate-400">জেলা নির্বাচন করুন...</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180 text-orange-600' : ''
          }`}
        />
      </button>

      {/* Searchable Dropdown Popup */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Search Header */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50 space-y-1.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="বাংলা বা ইংরেজিতে জেলা খুঁজুন (যেমন: ঢাকা / Dhaka)..."
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span>ফলাফল: {filteredDistricts.length}টি জেলা</span>
              <span>বিভাগ অনুযায়ী সাজানো</span>
            </div>
          </div>

          {/* District Options List */}
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 p-1">
            {filteredDistricts.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                &quot;{searchQuery}&quot; নামের কোনো জেলা পাওয়া যায়নি।
              </div>
            ) : (
              filteredDistricts.map((d) => {
                const isSelected =
                  selectedDistrict.toLowerCase() === d.nameEn.toLowerCase() ||
                  selectedDistrict === d.nameBn;
                return (
                  <button
                    key={d.nameEn}
                    type="button"
                    onClick={() => handleSelect(d)}
                    className={`w-full px-3 py-2 text-left text-xs sm:text-sm rounded-lg flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-orange-50 text-orange-900 font-bold'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{d.nameBn}</span>
                      <span className="text-slate-500 text-xs">({d.nameEn})</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {d.divisionBn}
                      </span>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-orange-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface SearchableUpazilaThanaSelectorProps {
  selectedDistrict: string;
  selectedThana: string;
  onSelectThana: (thana: string) => void;
  disabled?: boolean;
}

export const SearchableUpazilaThanaSelector: React.FC<SearchableUpazilaThanaSelectorProps> = ({
  selectedDistrict,
  selectedThana,
  onSelectThana,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const availableThanas = useMemo(() => {
    return getThanasForDistrict(selectedDistrict);
  }, [selectedDistrict]);

  const filteredThanas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableThanas;
    return availableThanas.filter((t) => t.toLowerCase().includes(q));
  }, [availableThanas, searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelect = (thana: string) => {
    onSelectThana(thana);
    setIsOpen(false);
    setSearchQuery('');
  };

  return (
    <div className="space-y-1.5 relative" ref={containerRef}>
      <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
        <span>উপজেলা / থানা (Upazila / Thana): *</span>
        <span className="text-[10px] text-slate-500 font-normal">
          ({availableThanas.length}টি অন্তর্ভুক্ত)
        </span>
      </label>

      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm flex items-center justify-between focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none cursor-pointer transition-colors hover:bg-slate-50 text-left font-medium"
      >
        <span className="flex items-center gap-2 truncate">
          <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
          {selectedThana ? (
            <span className="truncate font-semibold text-slate-900">{selectedThana}</span>
          ) : (
            <span className="text-slate-400">উপজেলা / থানা নির্বাচন করুন...</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180 text-emerald-600' : ''
          }`}
        />
      </button>

      {/* Searchable Dropdown Popup */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Search Header */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50 space-y-1.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="উপজেলা বা থানা খুঁজুন (বাংলা / English)..."
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span>
                {selectedDistrict}-এর জন্য {filteredThanas.length}টি অপশন
              </span>
              <span>ক্লিক করে নির্বাচন করুন</span>
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 p-1">
            {filteredThanas.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                &quot;{searchQuery}&quot; নামের কোনো উপজেলা/থানা এই জেলায় পাওয়া যায়নি।
              </div>
            ) : (
              filteredThanas.map((t) => {
                const isSelected = selectedThana.toLowerCase() === t.toLowerCase();
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleSelect(t)}
                    className={`w-full px-3 py-2 text-left text-xs sm:text-sm rounded-lg flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-emerald-50 text-emerald-900 font-bold'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-medium">{t}</span>
                    {isSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
