import { useState, useEffect, useRef } from "react";
import { Sun, Moon, Printer, RefreshCw, ChevronDown } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

export function CommonControls({ 
  loading, 
  onRefresh,
  lastRefreshedDate 
}: { 
  loading?: boolean; 
  onRefresh?: () => void;
  lastRefreshedDate?: number | null;
}) {
  const [isDark, setIsDark] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    if (loading) {
      setIsSpinning(true);
      return undefined;
    } else {
      const t = setTimeout(() => setIsSpinning(false), 600);
      return () => clearTimeout(t);
    }
  }, [loading]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const lastRefreshed = lastRefreshedDate
    ? (() => {
        const d = new Date(lastRefreshedDate);
        const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
        const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return `${time} on ${date}`;
      })()
    : null;

  return (
    <div className="flex items-center gap-3 pt-2 print:hidden">
      {lastRefreshed && (
        <span className="text-[12px] text-muted-foreground mr-2 hidden sm:inline-block">
          Refreshed: {lastRefreshed}
        </span>
      )}
      
      {onRefresh && (
        <div 
          ref={dropdownRef}
          className="relative flex items-center rounded-[6px] overflow-hidden h-[26px] text-[12px]"
          style={{
            backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
            color: isDark ? "#c8c9cc" : "#4b5563",
          }}
        >
          <button 
            onClick={onRefresh} 
            disabled={loading} 
            className="flex items-center gap-1 px-2 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSpinning ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <div className="w-px h-4 shrink-0" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.15)" }} />
          <button 
            onClick={() => setDropdownOpen((o) => !o)} 
            className="flex items-center justify-center px-1.5 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          
          {dropdownOpen && (
            <div className="absolute top-[30px] right-0 bg-popover border border-border rounded-md shadow-md p-2 w-[180px] z-50">
              <div className="text-xs font-semibold px-2 py-1 text-muted-foreground">Auto-refresh (Not Implemented)</div>
              {/* Auto-refresh options would go here */}
            </div>
          )}
        </div>
      )}

      <button
        onClick={() => window.print()}
        disabled={loading}
        className="flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors disabled:opacity-50"
        style={{
          backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
          color: isDark ? "#c8c9cc" : "#4b5563",
        }}
        aria-label="Export as PDF"
      >
        <Printer className="w-3.5 h-3.5" />
      </button>

      <button
        onClick={() => setIsDark((d) => !d)}
        className="flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors"
        style={{
          backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2",
          color: isDark ? "#c8c9cc" : "#4b5563",
        }}
        aria-label="Toggle dark mode"
      >
        {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}
