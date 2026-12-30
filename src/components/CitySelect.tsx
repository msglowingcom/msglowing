import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, X } from 'lucide-react';
import {
  getCitiesForDistrict,
  SRI_LANKA_CITIES_BY_DISTRICT,
} from '../data/sriLankaCities';

interface CitySelectProps {
  id?: string;
  district: string;
  value: string;
  onChange: (city: string) => void;
  /** Optional: automatically updates District when user picks a suggested city from another district */
  onDistrictSelect?: (district: string) => void;
  className?: string;
  placeholder?: string;
}

interface CitySuggestion {
  city: string;
  district: string;
  inCurrentDistrict: boolean;
}

const ALL_CITIES: Array<{ city: string; district: string }> = Object.entries(
  SRI_LANKA_CITIES_BY_DISTRICT
).flatMap(([dist, list]) => list.map((city) => ({ city, district: dist })));

export function CitySelect({
  id,
  district,
  value,
  onChange,
  onDistrictSelect,
  className = 'w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:border-neutral-900',
  placeholder = 'Select or type city / town',
}: CitySelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const suggestions = useMemo<CitySuggestion[]>(() => {
    const localCities = getCitiesForDistrict(district);
    const q = value.trim().toLowerCase();

    if (!q) {
      return localCities.map((city) => ({
        city,
        district,
        inCurrentDistrict: true,
      }));
    }

    const localPrefix: CitySuggestion[] = [];
    const localContains: CitySuggestion[] = [];
    for (const city of localCities) {
      const lower = city.toLowerCase();
      if (lower.startsWith(q)) {
        localPrefix.push({ city, district, inCurrentDistrict: true });
      } else if (lower.includes(q)) {
        localContains.push({ city, district, inCurrentDistrict: true });
      }
    }

    // Also suggest matching cities across other districts (super handy when customer types city first!)
    const otherPrefix: CitySuggestion[] = [];
    const otherContains: CitySuggestion[] = [];
    for (const item of ALL_CITIES) {
      if (item.district === district) continue;
      const lower = item.city.toLowerCase();
      if (lower.startsWith(q)) {
        otherPrefix.push({ ...item, inCurrentDistrict: false });
      } else if (lower.includes(q)) {
        otherContains.push({ ...item, inCurrentDistrict: false });
      }
    }

    return [...localPrefix, ...localContains, ...otherPrefix, ...otherContains].slice(0, 40);
  }, [district, value]);

  useEffect(() => {
    setActiveIndex(0);
  }, [value, district, open]);

  function selectSuggestion(item: CitySuggestion) {
    if (!item.inCurrentDistrict && onDistrictSelect) {
      onDistrictSelect(item.district);
    }
    onChange(item.city);
    setOpen(false);
    inputRef.current?.blur();
  }

  const trimmedQuery = value.trim();
  const hasExactMatch = suggestions.some(
    (s) => s.city.toLowerCase() === trimmedQuery.toLowerCase()
  );

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type="text"
          maxLength={80}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={value}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              setOpen(true);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => Math.min(suggestions.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && open && suggestions.length > 0 && !hasExactMatch) {
              e.preventDefault();
              selectSuggestion(suggestions[Math.min(activeIndex, suggestions.length - 1)]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className={`${className} pr-14`}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear city"
              onClick={() => {
                onChange('');
                setOpen(true);
                inputRef.current?.focus();
              }}
              className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle city list"
            onClick={() => {
              if (open) {
                setOpen(false);
              } else {
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {open && (
        <ul
          role="listbox"
          className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-neutral-200 rounded-xl shadow-xl py-1 text-sm"
        >
          {suggestions.length === 0 ? (
            <li className="px-3.5 py-2.5 text-xs text-neutral-600">
              {trimmedQuery ? (
                <span>
                  Use custom city: <strong className="text-neutral-900">&ldquo;{trimmedQuery}&rdquo;</strong>
                </span>
              ) : (
                <span>Type your city or town name</span>
              )}
            </li>
          ) : (
            <>
              {suggestions.map((item, idx) => {
                const isSelected =
                  item.city.toLowerCase() === trimmedQuery.toLowerCase() &&
                  item.inCurrentDistrict;
                const isHighlighted = idx === activeIndex;
                return (
                  <li
                    key={`${item.district}-${item.city}`}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectSuggestion(item);
                      }}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isHighlighted
                          ? 'bg-[#faf6eb] text-[#121110]'
                          : isSelected
                            ? 'bg-neutral-50 text-neutral-900 font-medium'
                            : 'text-neutral-700 hover:bg-neutral-50'
                      }`}
                    >
                      <span className="truncate">{item.city}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {!item.inCurrentDistrict && (
                          <span className="text-[10px] text-neutral-500">
                            {item.district}
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#9a7420]" />}
                      </span>
                    </button>
                  </li>
                );
              })}
              {trimmedQuery && !hasExactMatch && (
                <li className="border-t border-neutral-100 mt-1 pt-1 px-3.5 py-1.5 text-[11px] text-neutral-500">
                  Or keep typing &ldquo;{trimmedQuery}&rdquo; as your city
                </li>
              )}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
