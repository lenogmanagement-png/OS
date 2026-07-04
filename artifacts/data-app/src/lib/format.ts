import { format } from "date-fns";

export const CHART_COLORS = {
  teal: "#0A5C47",
  mint: "#1DB896",
  deep: "#073D30",
  light: "#3EC99A",
  mid: "#0E7A5E",
};

export const CHART_COLOR_LIST = [
  CHART_COLORS.teal,
  CHART_COLORS.mid,
  CHART_COLORS.light,
  CHART_COLORS.mint,
  CHART_COLORS.deep,
];

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatMYR(value: number | null | undefined): string {
  if (value == null) return "—";
  return "RM " + value.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatMYRCompact(value: number | null | undefined): string {
  if (value == null) return "—";
  return "RM " + new Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatPercent(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value / 100);
}

export function formatCompact(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatDate(dateStr: string | null | undefined, fmt = "MMM d, yyyy"): string {
  if (!dateStr) return "";
  try {
    return format(parseLocalDate(dateStr), fmt);
  } catch (e) {
    return dateStr;
  }
}
