import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { SRI_LANKA_DISTRICTS } from '../types';

interface DistrictSelectProps {
  id?: string;
  value: string;
  onChange: (district: string) => void;
  className?: string;
  placeholder?: string;
}

export function DistrictSelect({
  id,
  value,
  onChange,
  className = 'w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:border-neutral-900',
  placeholder = 'Select or type district',
}: DistrictSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [isTyping, setIsTyping] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync display text when parent changes district (e.g. reset or auto-fill from city)
  useEffect(() => {
    if (!isTyping) {
      setQuery(value);
    }
  }, [value, isTyping]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setIsTyping(false);
        setQuery(value);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [value]);

  const filteredDistricts = useMemo(() => {
    const q = isTyping ? query.trim().toLowerCase() : '';
    if (!q) return SRI_LANKA_DISTRICTS;
    const prefix = SRI_LANKA_DISTRICTS.filter((d) => d.toLowerCase().startsWith(q));
    const includes = SRI_LANKA_DISTRICTS.filter(
      (d) => !d.toLowerCase().startsWith(q) && d.toLowerCase().includes(q)
    );
    return [...prefix, ...includes];
  }, [query, isTyping]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  function selectDistrict(district: string) {
    onChange(district);
    setQuery(district);
    setIsTyping(false);
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type="text"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setIsTyping(false);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            setIsTyping(true);
            setOpen(true);
            const exact = SRI_LANKA_DISTRICTS.find(
              (d) => d.toLowerCase() === val.trim().toLowerCase()
            );
            if (exact && exact !== value) {
              onChange(exact);
            }
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              setOpen(true);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => Math.min(filteredDistricts.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && open && filteredDistricts.length > 0) {
              e.preventDefault();
              selectDistrict(filteredDistricts[Math.min(activeIndex, filteredDistricts.length - 1)]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              setIsTyping(false);
              setQuery(value);
            }
          }}
          className={`${className} pr-9`}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle district list"
          onClick={() => {
            if (open) {
              setOpen(false);
              setIsTyping(false);
              setQuery(value);
            } else {
              setOpen(true);
              setIsTyping(false);
              inputRef.current?.focus();
            }
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open && (
        <ul
          role="listbox"
          className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-neutral-200 rounded-xl shadow-xl py-1 text-sm"
        >
          {filteredDistricts.length === 0 ? (
            <li className="px-3.5 py-2.5 text-xs text-neutral-500">
              No matching district found
            </li>
          ) : (
            filteredDistricts.map((d, idx) => {
              const isSelected = d === value;
              const isHighlighted = idx === activeIndex;
              return (
                <li key={d} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectDistrict(d);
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
                    <span className="truncate">{d}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#9a7420] shrink-0" />}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
