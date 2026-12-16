import { ClassicStyle } from "@/lib/style-scope";
import { useQuery } from "@tanstack/react-query";
import { usePresentationMode } from "@/components/presentation-mode";
import {
  Treemap,
  Cell,
  Customized,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  AreaChart,
  Area,
  ComposedChart,
  LabelList,
  ErrorBar,
} from "recharts";
import { useState, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "wouter";
import { DashboardSrfDrilldownDialog } from "@/pages/dashboard-srf-drilldown";
import {
  RefreshCw,
  X,
  Calendar,
  FileText,
  FileDown,
  Activity,
  Briefcase,
  CheckCircle2,
  Hourglass,
  CreditCard,
  Send,
  Wallet,
  Receipt,
  DollarSign,
  type LucideIcon,
  ChevronDown,
  Filter,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import { CommercialDarkReport } from "@/components/commercial-dark-report";
// The composition the printed sheet is built from, shared with it so the two
// media cannot drift. The palette is the sheet's own in dark, restated for ink
// in light — see the notes in the kit.
import {
  useSheetPalette,
  SheetPanel,
  SheetPanelTitle,
  SheetMoneyCard,
  SheetKpi,
  SheetDonut,
  SheetLegend,
  SheetStageLabels,
  sheetStages,
  greenRamp,
  sheetMoney,
  sheetMonth,
  compactAmount,
  nonZero,
  StackedBarLabels,
  barTopLabel,
  pointLabel,
} from "@/components/commercial-sheet-kit";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  buildSectionMonthly,
  sectionMonthlyLabels,
  type SectionMonthlyRow,
  type SectionUtilisationRow,
} from "@/lib/section-utilisation";
import { ReportCard, CardTitle, CARD_SURFACE } from "@/components/report-ui";
import {
  buildProjectedStageRows,
  buildCostRevenueProjection,
} from "@/lib/forecast";
import {
  STATUS_COLORS as STATUS_TOKENS,
  jobTypeColorFrom,
  orderJobTypes,
  legendCaps,
  useIsDark,
  type AccentKey,
} from "@/lib/chart-palette";
// The company header mark — logo and tagline, 607x204.
import logoUrl from "@assets/Lenog Company Header (Labuan)_page-0001 - Copy111.jpg";

// ─── Theme-aware structural colors — these follow the app's own light/dark
// toggle via CSS variables. Accent/chart colors stay fixed across themes,
// which is normal for data visualization (a status shouldn't change hue
// just because the user switched themes). ──────────────────────────────
const BG = "hsl(var(--background))";
const PANEL = "hsl(var(--card))";
const BORDER = "hsl(var(--border))";
const TEXT = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";
/**
 * The commercial dashboard's own run, drawn from the company mark.
 *
 * The logo is four steps of one green — #0D6C54, #269076, #57B39E, #A2D5CA —
 * and this page is the document the company presents with, so it leads with
 * those colours in the commercial figures.
 *
 * Brand green alone cannot carry six series, so the supporting hues are chosen
 * around it rather than sampled from it: a steel blue, an ochre, a plum and a
 * brick, each spaced far enough in hue to survive being adjacent in a stack.
 * Slots 1 and 4 are both green and are told apart by lightness, which is why
 * they sit three apart in the order.
 *
 * Every light step clears 4.5:1 on a white card and every dark step clears it
 * on a dark one — these hues are text as often as they are fill (a KPI figure,
 * a legend name), so a merely decorative palette would fail the page.
 *
 * The names are POSITIONS, kept from the shared palette's own convention so
 * the call sites did not have to be rewritten: TEAL is slot 0, ORANGE slot 1,
 * and so on, whatever hue happens to fill them.
 */
const BRAND_SERIES_LIGHT = [
  "#0D6C54", // brand green, the darkest logo step
  "#1B5E8C", // steel blue
  "#B97309", // ochre
  "#2F9E7A", // brand green, lighter — the logo's mid step, deepened for text
  "#6B4C9A", // plum
  "#B23A3A", // brick
] as const;
const BRAND_SERIES_DARK = [
  "#2FAE8C",
  "#6BB7E8",
  "#E9B949",
  "#57B39E", // the logo's own light step, which is already a dark-mode colour
  "#B79CE8",
  "#F08A84",
] as const;
const [TEAL, ORANGE, BLUE, GOLD, PURPLE, RED] = BRAND_SERIES_LIGHT;
const DONUT_FALLBACK = BRAND_SERIES_LIGHT;

/**
 * The run resolved for the theme in force, by slot name.
 *
 * Brand green is dark by design — it is the logo's own step — and a dark step
 * on a dark card is a line nobody can follow. So every chart asks for its
 * hues through this rather than reading the light run directly, and dark mode
 * gets the bright end of the same hues. The export always prints light, which
 * is the run the names are written against.
 */
function useBrandHues() {
  const run = useIsDark() ? BRAND_SERIES_DARK : BRAND_SERIES_LIGHT;
  return {
    teal: run[0],
    orange: run[1],
    blue: run[2],
    gold: run[3],
    purple: run[4],
    red: run[5],
    run,
  };
}

/**
 * A status segment's colour for the theme in force — the same name-keyed map
 * as `statusColor`, resolved against the brand run rather than the light one.
 */
function useStatusColor() {
  const { run } = useBrandHues();
  const dark = useIsDark();
  return (name: string, fallbackIndex: number) => {
    const key = name.trim().toLowerCase();
    const themed: Record<string, string> = {
      submitted: run[0],
      completed: run[0],
      yes: run[0],
      "received payment": run[0],
      "ongoing job": run[1],
      ongoing: run[1],
      "sent for payment": run[1],
      "not started": MUTED,
      // Outstanding keeps one red in both themes: it already clears the card
      // either way, and a slice that changed hue with the theme would be the
      // one thing on the page a reader could not carry between screens.
      "pending submission": OUTSTANDING_RED,
      pending: OUTSTANDING_RED,
      no: OUTSTANDING_RED,
    };
    return themed[key] ?? (dark ? BRAND_SERIES_DARK : BRAND_SERIES_LIGHT)[
      fallbackIndex % run.length
    ];
  };
}

/**
 * Card accents, keyed the way `ACCENTS` is so the call sites read the same.
 *
 * A local map rather than the shared accents for the same reason the series
 * run is local: these are the figures on the cards a client sees, and they
 * should be the company's greens. Both steps of each pair clear 4.5:1 against
 * the card they sit on.
 */
const BRAND_ACCENTS: Record<string, { light: string; dark: string }> = {
  teal: { light: "#0D6C54", dark: "#2FAE8C" },
  green: { light: "#1E7A50", dark: "#5FD3A8" },
  blue: { light: "#1B5E8C", dark: "#6BB7E8" },
  amber: { light: "#B97309", dark: "#E9B949" },
  orange: { light: "#C05621", dark: "#F2A25C" },
  purple: { light: "#6B4C9A", dark: "#B79CE8" },
  red: { light: "#B23A3A", dark: "#F08A84" },
};
function useBrandAccent(key: string): string {
  const dark = useIsDark();
  const pair = BRAND_ACCENTS[key] ?? BRAND_ACCENTS.teal;
  return dark ? pair.dark : pair.light;
}
/**
 * Outstanding, on a donut.
 *
 * A true red rather than the darker alarm step the critical status token
 * carries: every donut on the page has an outstanding slice, so this is the
 * ordinary state of work in progress rather than a fault, but it is the thing
 * the eye should land on first.
 */
const OUTSTANDING_RED = "#ef4444";

// ─── Status names are matched case-insensitively so a segment's color is
// tied to what it means, not to where it lands in the array. This is
// deliberate: an earlier version colored donut segments by index, and the
// second-position color (a near-black navy) became invisible the moment
// "Pending Submission" — usually small — became the dominant category in
// real data. Naming the color instead of positioning it prevents that
// failure mode from recurring if category order or count ever changes. ──
const STATUS_COLORS: Record<string, string> = {
  // Done is brand green, at the logo's own darkest step.
  submitted: TEAL,
  completed: TEAL,
  yes: TEAL,
  "pending submission": OUTSTANDING_RED,
  pending: OUTSTANDING_RED,
  no: OUTSTANDING_RED,
  "ongoing job": ORANGE,
  ongoing: ORANGE,
  // Payment Status. Money in is the same "done" green-teal every other donut
  // uses for a finished stage; money on its way is the in-progress hue. Left
  // to the index fallback these two took whichever colours their positions
  // happened to hold, which is how "Received Payment" came out the same as a
  // pending slice on the donut beside it.
  "received payment": TEAL,
  "sent for payment": ORANGE,
  // Booked but not begun — deliberately muted, so it does not compete with
  // the categories that describe work actually in progress.
  "not started": MUTED,
};
/**
 * The light-mode answer, for anything drawn outside a component. Inside one,
 * `useStatusColor` gives the same names resolved for the theme in force.
 */
function statusColor(name: string, fallbackIndex: number) {
  return (
    STATUS_COLORS[name.trim().toLowerCase()] ??
    DONUT_FALLBACK[fallbackIndex % DONUT_FALLBACK.length]
  );
}

/**
 * A job type's colour, off this page's own run.
 *
 * Still through `jobTypeColorFrom`, so a named type keeps one slot wherever it
 * appears rather than taking whatever position it happens to land in — only
 * the run it indexes into is the brand one.
 */
const jobTypeColor = (name: string, unknownIndex = 0) =>
  jobTypeColorFrom(BRAND_SERIES_LIGHT, name, unknownIndex);


const MYR = (n: number | null | undefined, compact = true) => {
  if (n == null) return "—";
  if (compact && Math.abs(n) >= 1_000_000)
    return "RM" + (n / 1_000_000).toFixed(2) + "M";
  if (compact && Math.abs(n) >= 1_000)
    return "RM" + (n / 1_000).toFixed(1) + "K";
  return "RM" + n.toLocaleString("en-MY", { maximumFractionDigits: 0 });
};

function buildQs(params: Record<string, string>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v !== "__all__") qs.set(k, v);
  });
  return qs.toString();
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  const dt = new Date(Number(y), Number(m) - 1, 1);
  return dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}


type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  parentContractId: number | null;
  sectionsV2: { name: string; ctrCode: string }[] | null;
};

type CommercialSummary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    pendingPayment: number;
    sentForPayment: number;
    paid: number;
    totalPoAmount: number;
    totalInvoiceAmount: number;
    srfSubmittedAmount: number;
    pendingToScAmount: number;
    pendingPaymentAmount: number;
    paidAmount: number;
  };
  srfStatusDonut: { name: string; value: number }[];
  cwcStatusDonut: { name: string; value: number }[];
  scStatusDonut: { name: string; value: number }[];
  paymentStatusDonut: { name: string; value: number }[];
  jobTypeMonthly: Record<string, number | string>[];
  /** The same months split by job classification, plus that stack's order. */
  srfTypeMonthly: Record<string, number | string>[];
  srfTypes: string[];
  /** PO value per Section — the free-text field, biggest first. */
  sectionPoAmounts: { section: string; po: number }[];
  /**
   * Utilisation By Section tab: per free-text Section, the On-Going Job and
   * Pending to SC counts (same rules as those two cards) and the PO value.
   * SRFs with no Section are left out, as in `sectionPoAmounts`.
   */
  sectionUtilisation?: SectionUtilisationRow[];
  /**
   * The same Sections by month, both on the job start month: PO value, and
   * SC value (invoice amount of those with an SC submitted). Keyed by Section.
   */
  sectionMonthly?: SectionMonthlyRow[];
  /**
   * Both counts sit on the SRF's start month — see the note on the server.
   * The submission count is "of the POs against jobs starting this month,
   * how many have been claimed", not "how many claims were raised this
   * month".
   */
  /** scCount: of those POs, how many have had their SC submitted. */
  poVsClaimMonthly: { month: string; poCount: number; submissionCount: number; scCount?: number }[];
  /**
   * `invoiceAmount` is every SRF's invoice figure, submitted or not.
   * `claimAmount` is only what has actually been claimed — the line the PO
   * value should be read against.
   */
  netTransactionMonthly: {
    month: string;
    poValue: number;
    invoiceAmount: number;
    claimAmount: number;
  }[];
  costMarginMonthly: {
    month: string;
    cost: number;
    revenue: number;
    profit: number;
    /** Whole percent, already summed-profit over summed-revenue. */
    margin: number;
  }[];
  latestContractEndDate: string | null;
  departmentAmounts: {
    mtce: { section: string; claimed: number; planned: number }[];
    nonMtce: { section: string; claimed: number; planned: number }[];
  };
  plants: {
    plant: string;
    jobTypeAmount: { jobType: string; amount: number }[];
    monthlyByJobType: Record<string, number | string>[];
    poReceived: number;
  }[];
};

/**
 * Report cards share a surface, a small-caps title and one fixed header band so
 * two cards side by side start their content on the same line.
 *
 * Kept as a local name rather than calling ReportCard at ~15 sites — the
 * wrapper is where the page's own defaults would go if it ever needs one, and
 * the rename would be noise in the diff.
 */
/**
 * One Utilisation By Section chart: a horizontal bar per Section, biggest
 * first, so every Section name stays readable however many there are, shaded
 * with the Overview's green ramp from deepest (biggest) to palest. Zero
 * rows are dropped — a Section with nothing ongoing is not a bar. Clicking a
 * bar opens the SRFs behind it, the same as every other chart on the page.
 */
function SectionBarPanel({
  title,
  rows,
  ramp,
  format,
  empty,
  onPick,
}: {
  title: string;
  rows: { section: string; value: number }[];
  /** The Overview's greenRamp, bound to the page's sheet palette. */
  ramp: (n: number) => string[];
  format: (n: number) => string;
  empty: string;
  onPick: (section: string) => void;
}) {
  const data = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const total = data.reduce((t, r) => t + r.value, 0);
  const shades = ramp(data.length);
  return (
    <Panel title={`${title} (${format(total)})`}>
      {data.length > 0 ? (
        <ResponsiveContainer width="100%" height={Math.max(160, data.length * 26 + 24)}>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 48, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="2 3" stroke={BORDER} horizontal={false} />
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="section"
              width={96}
              interval={0}
              tick={{ fontSize: 10, fill: TEXT }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: PANEL,
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                fontSize: 11,
                color: TEXT,
              }}
              formatter={(v: number) => [format(v), title]}
              cursor={{ fill: MUTED, opacity: 0.12 }}
            />
            <Bar
              dataKey="value"
              radius={[0, 3, 3, 0]}
              barSize={16}
              className="cursor-pointer"
              onClick={(bar: { section?: string; payload?: { section?: string } }) => {
                const section = bar?.section ?? bar?.payload?.section;
                if (section) onPick(section);
              }}
            >
              {data.map((r, i) => (
                <Cell key={r.section} fill={shades[i]} />
              ))}
              <LabelList
                dataKey="value"
                position="right"
                formatter={(v: number) => format(v)}
                style={{ fontSize: 10, fill: MUTED }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <p className="text-xs py-12 text-center" style={{ color: MUTED }}>
          {empty}
        </p>
      )}
    </Panel>
  );
}

/**
 * PO value and SC value per month, each stacked by Section, side by side in
 * every month on one RM axis: the solid bar is PO value, the lighter bar next
 * to it is the invoice amount of SRFs whose Service Confirmation went in that
 * month. Coloured with the Overview's green ramp, deepest for the biggest
 * Section by PO value, and each Section keeps its step in both stacks. The
 * six biggest get their own segment; the rest fold into "Other" (the palest
 * step), because twenty stacked shades cannot be told apart. Clicking a named segment
 * opens its SRFs; "Other" is several Sections, so it has no single list.
 */
function SectionMonthlyPanel({
  data,
  ramp,
  outline,
  onPick,
}: {
  data: SectionMonthlyRow[];
  /** The Overview's greenRamp, bound to the page's sheet palette. */
  ramp: (n: number) => string[];
  /** Edge colour for the lighter SC segments, so pale steps keep a border. */
  outline: string;
  onPick: (month: string, section: string, series: "po" | "sc") => void;
}) {
  // Latest six months, top six Sections plus "Other" — shaped by the same
  // helper the dark presentation export uses, so the two cannot disagree.
  const monthly = buildSectionMonthly(data);
  const { named, groups, groupTotals } = monthly;
  const rows = monthly.rows.map((r) => ({ ...r, label: monthLabel(String(r.month)) }));
  const shades = ramp(groups.length);
  const colourOf = (i: number) => shades[i];
  const { segmentLabel, stackLabel } = sectionMonthlyLabels({
    ink: TEXT,
    halo: PANEL,
    format: (n) => MYR(n),
    stackTotal: monthly.stackTotal,
  });

  const pick = (series: "po" | "sc", i: number) => (bar: { payload?: { month?: string } }) => {
    const month = bar?.payload?.month;
    if (month && i < named.length) onPick(month, named[i], series);
  };

  return (
    <Panel title="PO Value and SC Value per Month, by Section (latest 6 months)">
      {rows.length > 0 ? (
        <>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={rows} margin={{ top: 16, right: 4, left: 4, bottom: 0 }} barGap={2}>
              <CartesianGrid strokeDasharray="2 3" stroke={BORDER} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={false} />
              <YAxis
                tick={{ fontSize: 10, fill: MUTED }}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(v: number) => MYR(v)}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: PANEL,
                  border: `1px solid ${BORDER}`,
                  borderRadius: 8,
                  fontSize: 11,
                  color: TEXT,
                }}
                cursor={{ fill: MUTED, opacity: 0.12 }}
                formatter={(v: number, name: string) =>
                  v ? [MYR(v, false), name] : [null, null]
                }
              />
              {groups.map((g, i) => (
                <Bar
                  key={`po_${i}`}
                  stackId="po"
                  dataKey={`po_${i}`}
                  name={`PO · ${g}`}
                  fill={colourOf(i)}
                  className={i < named.length ? "cursor-pointer" : undefined}
                  onClick={pick("po", i)}
                >
                  <LabelList content={segmentLabel} />
                  {i === groups.length - 1 && <LabelList content={stackLabel("po")} />}
                </Bar>
              ))}
              {groups.map((g, i) => (
                <Bar
                  key={`sc_${i}`}
                  stackId="sc"
                  dataKey={`sc_${i}`}
                  name={`SC · ${g}`}
                  fill={colourOf(i)}
                  fillOpacity={0.5}
                  stroke={outline}
                  strokeWidth={0.75}
                  className={i < named.length ? "cursor-pointer" : undefined}
                  onClick={pick("sc", i)}
                >
                  <LabelList content={segmentLabel} />
                  {i === groups.length - 1 && <LabelList content={stackLabel("sc")} />}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[10px]" style={{ color: MUTED }}>
            {groups.map((g, i) => (
              <span key={g} className="inline-flex items-center gap-1">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: colourOf(i) }} />
                <span style={{ color: TEXT }}>{g}</span>
                <span className="tabular-nums">
                  PO {MYR(groupTotals[i].po)} · SC {MYR(groupTotals[i].sc)}
                </span>
              </span>
            ))}
          </div>
          <p className="text-[10px] mt-1" style={{ color: MUTED }}>
            Both bars sit on the SRF start month: the solid bar is PO value and the lighter bar beside it is SC value — the invoice amount of those SRFs whose SC has been submitted; each Section's figure is inside its segment (hover for the ones too thin to label) and each bar's total is above it. Legend figures are each Section's totals for the months shown.
          </p>
        </>
      ) : (
        <p className="text-xs py-12 text-center" style={{ color: MUTED }}>
          No SRF with a Section has a PO value or an SC value yet.
        </p>
      )}
    </Panel>
  );
}

function Panel({
  title,
  children,
  tight = false,
  fill = false,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  /**
   * Drops the shared card's fixed 34px header band and most of its padding.
   *
   * That band exists so cards standing side by side start their content on the
   * same line, and it is worth its height on a card holding a 220px plot. On
   * the four status bars — a 28px mark and two lines of legend — it was a
   * third of the card, and they are a block of their own that lines up with
   * itself. Everything else on the page keeps the shared band.
   */
  tight?: boolean;
  /**
   * Takes the height its grid cell is given instead of its content's.
   *
   * For a card standing beside a column of several: the row is already as tall
   * as that column, and without this the card sizes to its own plot and stops
   * short of the bottom. The body becomes a flex child with a definite height,
   * which is also what lets a chart inside it ask for `height="100%"` and get
   * a real number — see the note on the treemap.
   */
  fill?: boolean;
}) {
  if (fill)
    return (
      <div className={`${CARD_SURFACE} p-4 h-full flex flex-col`}>
        <div className="min-h-[34px] mb-2.5">
          <CardTitle>{title}</CardTitle>
        </div>
        <div className="flex-1 min-h-0">{children}</div>
      </div>
    );
  if (!tight) return <ReportCard title={title}>{children}</ReportCard>;
  return (
    <div className={`${CARD_SURFACE} px-3 pt-2.5 pb-1`}>
      <div className="mb-0.5">
        <CardTitle>{title}</CardTitle>
      </div>
      {children}
    </div>
  );
}

/**
 * A scroll box that grows down to the bottom of the page's scroll area.
 *
 * For a list that is the last thing on its tab: a fixed max height left most
 * of a tall screen empty under it while the rows scrolled in a short window.
 * Measured rather than done in CSS because nothing above it has a fixed
 * height: the filter bar wraps, presentation mode drops the header, and the
 * dashboard sits inside a contract's workspace too.
 *
 * The height is worked out in the scroll area's own coordinates (its scrollTop
 * added back), so it is the same whether the page is scrolled or not, and the
 * padding and borders of every box between this one and the scroll area are
 * kept below it, so the card still closes with its own padding. It is a max
 * height: a short list stays as short as its rows. It never goes under `min`,
 * which is what the box used to be, so a small window is no worse than before.
 */
function FillToBottom({
  min,
  disabled = false,
  fixedMaxHeight,
  className,
  style,
  children,
}: {
  min: number;
  /** Keep `min` and skip measuring, e.g. while the page is laid out for paper. */
  disabled?: boolean;
  /** Use this CSS max height instead of measuring, e.g. in a full-screen overlay. */
  fixedMaxHeight?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState(min);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || disabled) {
      setMaxHeight(min);
      return;
    }

    // The nearest ancestor that scrolls (the layout's <main>), else the page.
    let area: HTMLElement | null = box.parentElement;
    while (area) {
      const oy = getComputedStyle(area).overflowY;
      if (oy === "auto" || oy === "scroll") break;
      area = area.parentElement;
    }
    const scroller = area ?? (document.scrollingElement as HTMLElement | null) ?? document.documentElement;

    const measure = () => {
      const isPage = scroller === document.scrollingElement || scroller === document.documentElement;
      const areaTop = isPage ? 0 : scroller.getBoundingClientRect().top;
      const areaHeight = isPage ? window.innerHeight : scroller.clientHeight;
      const top = box.getBoundingClientRect().top - areaTop + scroller.scrollTop;

      // Padding and borders below the box, up to and including the scroll area.
      let below = 0;
      for (let el = box.parentElement; el; el = el.parentElement) {
        const cs = getComputedStyle(el);
        below += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
        if (el === scroller) break;
      }

      setMaxHeight(Math.max(min, Math.floor(areaHeight - top - below)));
    };

    measure();
    // The scroll area changes size with the window and with presentation
    // mode; its content changes when the filter bar above wraps.
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [min, disabled, fixedMaxHeight]);

  return (
    <div ref={ref} className={className} style={{ ...style, maxHeight: fixedMaxHeight ?? maxHeight }}>
      {children}
    </div>
  );
}

type SCurvePoint = {
  month: string;
  po: number | null;
  srf: number | null;
  sc: number | null;
  payment: number | null;
  poMonthly: number;
  srfMonthly: number;
  scMonthly: number;
  paymentMonthly: number;
};

type SCurveData = {
  series: SCurvePoint[];
  counts: { po: number; srf: number; sc: number; payment: number };
  totals: { po: number; srf: number; sc: number; payment: number };
  implausibleDates: number;
};

/**
 * S-Curve — cumulative RM against time, for the four stages money passes
 * through between an order and a payment.
 *
 * Read vertically it is a conversion funnel with a time axis: the gap between
 * two curves at any month is value that has cleared the earlier stage and not
 * the later one. Read horizontally the same gap is how long that is taking.
 * Cumulative rather than monthly for exactly that reason — monthly bars answer
 * "how busy was March", this answers "where is the money".
 *
 * Each curve starts where its first value lands rather than at zero, so the
 * four do not sit stacked on the axis for however long the earliest record
 * predates them.
 */
function SCurvePanel({
  data,
  compact = false,
}: {
  data: SCurveData | undefined;
  /**
   * The chart alone, shorter, for a card standing beside another rather than
   * spanning the page: no per-stage totals under it, and a plot sized to a
   * half-width cell.
   */
  compact?: boolean;
}) {
  const hue = useBrandHues();
  const series = data?.series ?? [];
  const empty =
    series.length === 0 ||
    (data != null &&
      data.counts.po +
        data.counts.srf +
        data.counts.sc +
        data.counts.payment ===
        0);

  const LINES = [
    {
      key: "po",
      name: "PO Received",
      color: hue.blue,
      note: "SRF start date · PO value, or the invoice once raised",
    },
    {
      key: "srf",
      name: "SRF Submitted",
      color: hue.teal,
      note: "Closure date · same amount",
    },
    {
      key: "sc",
      name: "SC Submitted",
      color: hue.gold,
      note: "SC submission date · invoice amount",
    },
    {
      key: "payment",
      name: "Payment Received",
      color: hue.purple,
      note: "Expected payment date · invoice amount, received only",
    },
  ] as const;

  return (
    <Panel title="Cumulative Value by Stage">
      {/* The reading note this used to open with is gone; what stays is the
          one thing the chart cannot show on its own — the rows it had to
          leave off the axis. Rendered only when there are some, so a clean
          data set gets no empty line. */}
      {data && data.implausibleDates > 0 && (
        <p className="text-[10px] mb-2" style={{ color: MUTED }}>
          {data.implausibleDates} date
          {data.implausibleDates === 1 ? " was" : "s were"} outside a plausible
          year and left off the axis.
        </p>
      )}
      {empty ? (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          No data
        </p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={compact ? 260 : 440}>
            <AreaChart
              data={series}
              margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
            >
              {/* One gradient per stage, fading to nothing at the baseline —
                  the curves overlay: each is a cumulative total in its own right, and
                  stacking them would draw a figure the contract does not have.
                  The fills are light enough that four overlapping stages stay
                  readable, and each keeps its stroke at full strength so the
                  line, not the wash, is what is read. */}
              <defs>
                {LINES.map((l) => (
                  <linearGradient
                    key={l.key}
                    id={`sc-${l.key}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={l.color} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={l.color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={BORDER}
              />
              <XAxis
                dataKey="month"
                tickFormatter={monthLabel}
                tick={{ fontSize: 10, fill: MUTED }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tickFormatter={(v) => MYR(v)}
                tick={{ fontSize: 10, fill: MUTED }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: PANEL,
                  border: `1px solid ${BORDER}`,
                  borderRadius: 8,
                  fontSize: 11,
                }}
                labelFormatter={monthLabel}
                formatter={(v: number) => MYR(v, false)}
              />
              <Legend
                formatter={legendCaps}
                wrapperStyle={{ fontSize: 10, color: MUTED }}
              />
              {LINES.map((l) => (
                <Area
                  key={l.key}
                  type="monotone"
                  dataKey={l.key}
                  name={l.name}
                  stroke={l.color}
                  fill={`url(#sc-${l.key})`}
                  strokeWidth={2}
                  dot={false}
                  // A curve is null until its first value; joining across that
                  // would draw it back to the start of the axis.
                  connectNulls={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>

          {/* What each curve ended at, and how many SRFs built it — a curve
              that stops early is usually a stage nothing has reached yet
              rather than a gap in the chart. Dropped in the compact form,
              where there is no width for four tiles and the tab of its own
              carries them. */}
          {!compact && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
            {LINES.map((l) => (
              <div
                key={l.key}
                className="rounded-lg border px-2.5 py-2"
                style={{ borderColor: BORDER }}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="inline-block w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: l.color }}
                  />
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wider truncate"
                    style={{ color: MUTED }}
                  >
                    {l.name}
                  </span>
                </div>
                <div
                  className="text-[15px] font-semibold mt-0.5"
                  style={{ color: TEXT }}
                >
                  {MYR(data?.totals[l.key] ?? 0)}
                </div>
                <div className="text-[10px]" style={{ color: MUTED }}>
                  {data?.counts[l.key] ?? 0} SRFs · {l.note}
                </div>
              </div>
            ))}
          </div>
          )}
        </>
      )}
    </Panel>
  );
}

export function MultiSelectFilter({
  label,
  placeholder,
  options,
  selected,
  onChange,
  disabled,
  width = 200,
}: {
  label: string;
  placeholder: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  width?: number;
}) {
  const toggle = (value: string) =>
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value],
    );

  const summary =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${selected.length} selected`;

  return (
    <div className="flex flex-col gap-1">
      <label className="text-[10px] font-medium" style={{ color: MUTED }}>
        {label}
      </label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className="h-8 text-xs rounded-md border px-3 text-left flex items-center justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              width,
              backgroundColor: PANEL,
              borderColor: BORDER,
              color: selected.length === 0 ? MUTED : TEXT,
            }}
          >
            <span className="truncate">{summary}</span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-50" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[260px] p-2 max-h-[320px] overflow-y-auto"
        >
          {options.length === 0 ? (
            <p className="text-[11px] text-muted-foreground px-1 py-1.5">
              Nothing to pick.
            </p>
          ) : (
            <>
              {options.map((o) => (
                <label
                  key={o.value}
                  className="flex items-center gap-2 px-1 py-1 text-xs cursor-pointer rounded hover:bg-muted"
                >
                  <Checkbox
                    checked={selected.includes(o.value)}
                    onCheckedChange={() => toggle(o.value)}
                  />
                  <span className="truncate">{o.label}</span>
                </label>
              ))}
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="mt-1.5 w-full text-[11px] text-muted-foreground hover:text-foreground text-left px-1"
                >
                  Clear — {placeholder.toLowerCase()}
                </button>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// The whole commercial dashboard, reusable outside the standalone page.
//
// `lockedContractId` pins it to one contract family — the server's
// contractId filter already means "this parent row plus every SRF under
// it", so the same endpoints return contract-scoped figures without any
// new API surface. The contract picker is hidden in that mode (the page
// around it already says which contract you're in) while Sub Contract and
// the date range stay live and useful.
//
// `embedded` drops the page chrome — background, max width, title bar —
// for when it renders inside another page's tab.
export function CommercialDashboard({
  lockedContractId,
  embedded = false,
  overviewOnly = false,
  contractIds,
}: {
  lockedContractId?: number;
  embedded?: boolean;
  /**
   * Just the Overview tab's panels — no title box, filters or tab strip.
   * The Weekly Contract Progress Update's "Overall Summary" is this, so the
   * two can never drift apart.
   */
  overviewOnly?: boolean;
  /** Contracts chosen by the host page, in place of this page's own picker. */
  contractIds?: string[];
}) {
  const [, navigate] = useLocation();
  const contractPinned = lockedContractId != null;
  // Both filters take several values. Empty means "all" — the sentinel the
  // single-value pickers used is gone, since an empty list says it already.
  const [pickedContractIds, setContractIds] = useState<string[]>([]);
  const [activeContractsOnly, setActiveContractsOnly] = useState(false);
  const [sectionNames, setSectionNames] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [drilldown, setDrilldown] = useState<{ bucket: string; searchString: string } | null>(null);

  // Derived, never stored. Navigating between contracts re-renders this
  // component rather than remounting it — wouter keeps the same element for
  // /contracts/:id — and useState ignores a changed initial value, so a
  // pinned id held in state would stay stuck on whichever contract was
  // opened first and quietly show its figures on every other contract.
  // The wire format both filters travel in: a comma-separated list the
  // dashboard endpoints parse back apart (see `parseList` in
  // routes/dashboard.ts). One value is a list of one, so a pinned contract
  // and an old saved link both keep working.
  const contractId = contractPinned
    ? String(lockedContractId)
    : (contractIds ?? pickedContractIds).join(",");
  const sectionName = sectionNames.join(",");

  // A section picked under the previous contract is meaningless under the
  // new one, since sections are registered per parent.
  const [lastPinned, setLastPinned] = useState(lockedContractId);
  if (lastPinned !== lockedContractId) {
    setLastPinned(lockedContractId);
    setSectionNames([]);
  }

  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts"],
    queryFn: async () => (await fetch("/api/dashboard/contracts")).json(),
    staleTime: 60_000,
  });

  const filters = useMemo(
    () => ({
      contractId,
      sectionName,
      fromDate,
      toDate,
      activeOnly: activeContractsOnly ? "true" : "",
    }),
    [contractId, sectionName, fromDate, toDate, activeContractsOnly],
  );
  const qs = useMemo(() => buildQs(filters), [filters]);

  // Keep the dashboard mounted so its filters, tab and scroll position survive.
  const openDrilldown = (bucket: string) => setDrilldown({ bucket, searchString: qs });

  /**
   * Where a CHART slice leads.
   *
   * Same drill-down as the KPI cards, narrowed by the dimensions the clicked
   * bar, segment or point stands for. Charts that answer no card use the
   * "srfReceived" bucket, whose predicate matches everything, so the slice
   * alone decides which rows come back. The dashboard's own filters still
   * ride along, exactly as they do for a card.
   */
  const chartFilters = useMemo(
    () =>
      (slice: Record<string, string | number | boolean | null | undefined>, bucket = "srfReceived") => {
        const p = new URLSearchParams(qs);
        for (const [k, v] of Object.entries(slice)) {
          if (v == null || v === "") continue;
          p.set(k, String(v));
        }
        const search = p.toString();
        return { bucket, searchString: search };
      },
    [qs],
  );

  // Recharts hands click payloads back in several shapes depending on the
  // element; every chart slice opens the same filtered drill-down dialog.
  const goToSlice = useMemo(
    () =>
      (slice: Record<string, string | number | boolean | null | undefined>, bucket?: string) => {
        setDrilldown(chartFilters(slice, bucket));
      },
    [chartFilters],
  );

  const hue = useBrandHues();
  const sheet = useSheetPalette();
  const stages = sheetStages(sheet);
  const { presenting } = usePresentationMode();
  // True only while the PDF export needs the page laid out for paper.
  const [pdfPreparing, setPdfPreparing] = useState(false);
  // Ticket #76: the Pending Service Confirmation table can be opened over the
  // whole window, so a long list can be read without the card's height cap.
  const [pendingScFull, setPendingScFull] = useState(false);
  useEffect(() => {
    if (!pendingScFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPendingScFull(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [pendingScFull]);
  // A PDF export renders every tab as printed pages; never print the overlay.
  const pendingScExpanded = pendingScFull && !pdfPreparing;
  const [darkReportOpen, setDarkReportOpen] = useState(false);

  const summary = useQuery<CommercialSummary>({
    queryKey: ["dashboard", "commercial-summary", filters],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/commercial-summary?${qs}`);
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // response wasn't JSON — keep the generic status message
        }
        throw new Error(message);
      }
      return res.json();
    },
  });

  const sCurve = useQuery<SCurveData>({
    queryKey: ["dashboard", "s-curve", filters],
    queryFn: async () => (await fetch(`/api/dashboard/s-curve?${qs}`)).json(),
  });

  const pendingSc = useQuery<
    {
      id: number;
      srfReference: string | null;
      invoiceNo: string | null;
      description: string | null;
      /** The descriptive Section, null when not filled in. */
      sectionFreeText: string | null;
      invoiceDate: string | null;
      srfClosureDate: string | null;
      daysWaiting: number | null;
      invoiceAmount: number;
      contractTitle: string;
    }[]
  >({
    queryKey: ["dashboard", "pending-sc", filters],
    queryFn: async () =>
      (await fetch(`/api/dashboard/pending-sc?${qs}`)).json(),
  });

  // A pinned contract isn't a "filter" the user applied, so it neither
  // lights up the filter summary nor gets wiped by Clear.
  const hasFilters =
    activeContractsOnly ||
    (!contractPinned && pickedContractIds.length > 0) ||
    sectionNames.length > 0 ||
    !!fromDate ||
    !!toDate;
  const showFilterSummary = hasFilters || !contractPinned;

  function clearFilters() {
    setActiveContractsOnly(false);
    setContractIds([]);
    setSectionNames([]);
    setFromDate("");
    setToDate("");
  }
  const contractOptions = (contracts.data ?? []).filter(
    (c) => !c.parentContractId,
  );
  /**
   * The one contract in scope, when exactly one is. Several selected has no
   * single description to put in a page title, so the header falls back to
   * naming the dashboard rather than picking one of them arbitrarily.
   */
  const selectedContractIds = contractPinned
    ? [String(lockedContractId)]
    : (contractIds ?? pickedContractIds);
  const activeContract =
    selectedContractIds.length === 1
      ? contracts.data?.find((c) => c.id === Number(selectedContractIds[0]))
      : undefined;
  const selectedContractNames = selectedContractIds.map((id) => {
    const contract = contracts.data?.find((c) => c.id === Number(id));
    const description = contract?.description?.trim();
    const words = description?.split(/\s+/) ?? [];
    const shortDescription = words
      .filter((_, index) => (index >= 3 && index < 6) || index >= words.length - 2)
      .join(" ");
    return shortDescription || description || contract?.ctrNumber || `Contract ${id}`;
  });
  // Sections live on the parent contract itself, not as separate rows —
  // an SRF just references one by name. So the picker reads straight from
  // the selected parents' own registered lists, pooled and de-duplicated by
  // name: two contracts can both register a "Mechanical", and picking it
  // should mean both of theirs.
  const sectionOptions = useMemo(() => {
    const picked = new Set(selectedContractIds.map(Number));
    const seen = new Map<string, { name: string; ctrCode: string }>();
    for (const c of contracts.data ?? []) {
      if (picked.size > 0 && !picked.has(c.id)) continue;
      for (const sec of c.sectionsV2 ?? []) {
        if (sec?.name && !seen.has(sec.name)) seen.set(sec.name, sec);
      }
    }
    return Array.from(seen.values());
  }, [contracts.data, selectedContractIds.join(",")]);
  const d = summary.data;
  const today = new Date().toLocaleDateString("en-GB");

  /**
   * Completed work whose SRF has not been submitted — the "Pending Submission"
   * slice of the SRF Status donut.
   *
   * Taken from that series rather than counted again here: it has no KPI
   * bucket on the payload, and a second rule for it on this page is how the
   * chip and the segment would come to disagree. Matched by name because the
   * server names its own segments.
   */
  const srfPendingSubmission =
    d?.srfStatusDonut.find((x) => x.name === "Pending Submission")?.value ?? 0;

  /**
   * PO booked per Section — the free-text field, not the Sub-CTR — biggest
   * first, capped at the eight the panel can label.
   */
  const sectionPo = (d?.sectionPoAmounts ?? [])
    .filter((r) => r.po > 0)
    .slice(0, 8)
    .map((r) => ({ name: r.section, value: r.po }));

  const stageRows = buildProjectedStageRows(sCurve.data?.series ?? []);

  /**
   * The monthly stack: one row per month, one key per job type, the count of
   * SRFs in the cells.
   *
   * The keys are the union across every month rather than the first month's —
   * a job type that only appears in March would otherwise never get a bar —
   * and `orderJobTypes` then puts them in the product's own order, so a type
   * keeps its colour and its place in the stack as the months pass.
   */
  const jobTypeMonths = useMemo(() => {
    // The latest 12 months only: across every month the bars were ~5px and
    // too thin to carry their count labels. The keys come from these months,
    // so the legend lists only types the chart actually draws.
    const rows = (d?.jobTypeMonthly ?? []).slice(-12);
    const keys = new Set<string>();
    for (const row of rows)
      for (const k of Object.keys(row)) if (k !== "month") keys.add(k);
    return { rows, keys: orderJobTypes(Array.from(keys)) };
  }, [d]);


  return (
    <div
      // The export prints this subtree and nothing else, at a fixed canvas
      // width zoomed onto the sheet. `print-prep` is
      // set only while one is running, and pins the responsive grids so the
      // paper gets the desktop composition rather than a re-flowed one.
      className={`${embedded ? "" : "min-h-full dot-grid-bg"} commercial-dashboard-print-area${
        pdfPreparing ? " dashboard-print-prep" : ""
      }`}
      style={embedded ? undefined : { backgroundColor: BG }}
    >
      <div
        className={
          embedded ? "space-y-4" : "max-w-[1900px] mx-auto p-5 space-y-4"
        }
      >
        {!overviewOnly && (
        <>
        {/* The title box, embedded or not.
        
            It used to be dropped inside a contract's workspace, on the
            reasoning that the page around it already names the contract. But
            this is also the masthead of the exported PDF, and a sheet that
            does not say which contract it covers is a sheet nobody can file —
            so it is always here, and always says both: the contract, then
            what the document is.
        
            Scoped to several contracts at once there is no single description
            to name, so the title stands on its own rather than picking one of
            them arbitrarily. */}
        <div
          className="rounded-xl border flex items-center justify-between px-5 py-3 gap-4 flex-wrap"
          style={{ backgroundColor: PANEL, borderColor: BORDER }}
        >
          <h1
            className="text-lg font-bold tracking-wide"
            style={{ color: TEXT }}
          >
            {[
              activeContract?.description || activeContract?.ctrNumber,
              "Commercial Summary Dashboard",
            ]
              .filter(Boolean)
              .join(" — ")}
          </h1>
          {/* h-8 rather than h-6: this mark carries the tagline under the
              wordmark, and at 24px that line stops being readable. */}
          <img src={logoUrl} alt="Lenog" className="h-8 object-contain" />
        </div>

        {/* Filters */}
        <div className={`flex items-center gap-2 flex-wrap ${showFilterSummary ? "justify-between" : "justify-end"}`}>
          {showFilterSummary && (
            <p className="text-[11px]" style={{ color: MUTED }}>
              {hasFilters
                ? `Filtered by${activeContractsOnly ? " Active contracts only" : ""}${
                    !contractPinned && pickedContractIds.length > 0
                      ? ` Contract: ${
                          activeContract
                            ? activeContract.description ||
                              activeContract.ctrNumber
                            : `${pickedContractIds.length} contracts`
                        }`
                      : ""
                  }${
                    sectionNames.length > 0
                      ? ` · Sub Contract: ${
                          sectionNames.length <= 2
                            ? sectionNames.join(", ")
                            : `${sectionNames.length} selected`
                        }`
                      : ""
                  }${fromDate || toDate ? ` · ${fromDate || "…"} to ${toDate || "…"}` : ""}`
                : "All contracts"}
            </p>
          )}
          {/* The controls leave the sheet; the line above them does not. A
              dropdown is how the reader narrows the dashboard on screen and on
              paper it is a control nobody can operate — but a printed summary
              that does not say which contracts it covers is worse than one
              with no filters at all. See `.dashboard-export-hide`. */}
          <div className="dashboard-export-hide flex items-end gap-2 flex-wrap">
            {!contractPinned && (
              <button
                type="button"
                aria-pressed={activeContractsOnly}
                onClick={() => setActiveContractsOnly((value) => !value)}
                className="flex items-center gap-1.5 h-8 text-xs font-medium border rounded-md px-2.5 transition-colors"
                style={{
                  borderColor: activeContractsOnly ? hue.teal : BORDER,
                  color: activeContractsOnly ? hue.teal : TEXT,
                  backgroundColor: PANEL,
                }}
                title="Exclude closed contracts from the dashboard"
              >
                <Filter className="w-3.5 h-3.5" /> Active contracts only
              </button>
            )}
            {!contractPinned && (
              <MultiSelectFilter
                label="Contract"
                placeholder="All Contracts"
                options={contractOptions.map((c) => ({
                  value: String(c.id),
                  label: c.description || c.ctrNumber || `ID ${c.id}`,
                }))}
                selected={pickedContractIds}
                onChange={(next) => {
                  setContractIds(next);
                  // Sections belong to the specific parent they are
                  // registered under, so any that no longer sit under a
                  // selected contract are dropped rather than left applying
                  // silently. Clearing the contract filter leaves them alone:
                  // "all contracts" pools every section, so they are all
                  // still valid.
                  if (next.length > 0) {
                    const picked = new Set(next.map(Number));
                    const stillValid = new Set<string>();
                    for (const c of contracts.data ?? []) {
                      if (!picked.has(c.id)) continue;
                      for (const sec of c.sectionsV2 ?? [])
                        if (sec?.name) stillValid.add(sec.name);
                    }
                    setSectionNames((prev) =>
                      prev.filter((n) => stillValid.has(n)),
                    );
                  }
                }}
              />
            )}
            <MultiSelectFilter
              label="Sub-CTR"
              placeholder="All Sub-CTRs"
              options={sectionOptions.map((sec) => ({
                value: sec.name,
                label: `${sec.name} (${sec.ctrCode})`,
              }))}
              selected={sectionNames}
              onChange={setSectionNames}
              disabled={sectionOptions.length === 0}
            />
            <div className="flex flex-col gap-1">
              <label
                className="text-[10px] font-medium"
                style={{ color: MUTED }}
              >
                Date From
              </label>
              <Input
                type="date"
                value={fromDate}
                title="SRF start date on or after this date"
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 text-xs w-[165px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                className="text-[10px] font-medium"
                style={{ color: MUTED }}
              >
                Date To
              </label>
              <Input
                type="date"
                value={toDate}
                title="SRF start date on or before this date"
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 text-xs w-[165px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
            </div>
            {hasFilters && (
              <button
                onClick={clearFilters}
                className="flex items-center gap-1 text-[10px] border rounded-md px-2 py-1.5 transition-colors"
                style={{
                  borderColor: BORDER,
                  color: MUTED,
                  backgroundColor: PANEL,
                }}
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
            {/* The export: the dashboard's figures composed as dark landscape
                sheets. It replaced the "Export PDF" button that printed this
                page scaled onto paper. */}
            <button
              onClick={() => setDarkReportOpen(true)}
              className="flex items-center gap-1.5 text-[10px] border rounded-md px-2.5 py-1.5 transition-colors print:hidden"
              style={{
                borderColor: BORDER,
                color: TEXT,
                backgroundColor: PANEL,
              }}
              title="Dark landscape sheets, in the presentation styling"
            >
              <FileDown className="w-3 h-3" /> Export Report
            </button>
            <div
              className="flex items-center gap-1.5 text-[11px] border rounded-md px-2.5 py-1.5"
              style={{
                borderColor: BORDER,
                color: MUTED,
                backgroundColor: PANEL,
              }}
            >
              <Calendar className="w-3 h-3" /> {today}
            </div>
          </div>
        </div>

        </>
        )}

        {summary.isError ? (
          <div className="py-16 text-center space-y-2">
            <p
              className="text-sm font-semibold"
              style={{ color: STATUS_TOKENS.critical.light }}
            >
              Couldn't load the dashboard
            </p>
            <p className="text-xs" style={{ color: MUTED }}>
              {summary.error instanceof Error
                ? summary.error.message
                : "Unknown error"}
            </p>
            <button
              onClick={() => summary.refetch()}
              className="text-xs underline mt-2"
              style={{ color: hue.teal }}
            >
              Try again
            </button>
          </div>
        ) : !d ? (
          <div className="py-20 text-center" style={{ color: MUTED }}>
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading…
          </div>
        ) : (
          <>
          <Tabs defaultValue="overview" className="w-full">
            {/* One tab per sheet of the export.
            
                The tabs are the page breaks: the export force-mounts every
                panel and gives each its own sheet, so what is a click on
                screen is a page on paper and the two can never disagree about
                where one section ends. */}
            {!overviewOnly && (
            <TabsList className="h-9">
              <TabsTrigger value="overview" className="text-xs px-3">
                Overview
              </TabsTrigger>
              <TabsTrigger value="stages" className="text-xs px-3">
                Cumulative Value
              </TabsTrigger>
              <TabsTrigger value="by-section" className="text-xs px-3">
                Utilisation By Section
              </TabsTrigger>
              <TabsTrigger value="pending-sc" className="text-xs px-3">
                Pending SC
              </TabsTrigger>
            </TabsList>
            )}

            {/* Page one of the export, live.
            
                The printed sheet and this tab are one composition in two
                media: the same money row, rings, counts and month series, in
                the same order and the same treatments, through the same
                components in commercial-sheet-kit. What differs is what has
                to — the charts measure themselves here instead of being fixed
                to a canvas, and every card and segment is a link to the SRFs
                behind it, which a sheet of paper cannot be. */}
            <TabsContent
              value="overview"
              forceMount={pdfPreparing || undefined}
              className="mt-3 space-y-3"
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
                <SheetMoneyCard
                  p={sheet}
                  label="Total PO Amount (RM)"
                  value={sheetMoney(d.kpis.totalPoAmount)}
                  icon={DollarSign}
                />
                <SheetMoneyCard
                  p={sheet}
                  label="Total SRF Submitted Value (RM)"
                  value={sheetMoney(d.kpis.srfSubmittedAmount)}
                  icon={Receipt}
                />
                <SheetMoneyCard
                  p={sheet}
                  label="Pending to SC (RM)"
                  value={sheetMoney(d.kpis.pendingToScAmount)}
                  icon={Hourglass}
                  onClick={() => openDrilldown("pendingToSc")}
                />
                <SheetMoneyCard
                  p={sheet}
                  label="Pending Payment (RM)"
                  value={sheetMoney(d.kpis.pendingPaymentAmount)}
                  icon={CreditCard}
                  onClick={() => openDrilldown("pendingPayment")}
                />
                <SheetMoneyCard
                  p={sheet}
                  label="Total Paid (RM)"
                  value={sheetMoney(d.kpis.paidAmount)}
                  icon={Wallet}
                  onClick={() => openDrilldown("paid")}
                />
              </div>

              {/* Three rings and the job-type stack, as the sheet runs them. */}
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.1fr] gap-3">
                <SheetPanel p={sheet}>
                  <SheetDonut
                    p={sheet}
                    title="SRF Status"
                    data={d.srfStatusDonut}
                    height={196}
                    onSlice={(name) =>
                      goToSlice({
                        srfStatus:
                          name === "Submitted"
                            ? "submitted"
                            : name === "Ongoing Job"
                              ? "ongoing"
                              : name === "Not Started"
                                ? "notStarted"
                                : "pendingSubmission",
                      })
                    }
                  />
                </SheetPanel>
                <SheetPanel p={sheet}>
                  <SheetDonut
                    p={sheet}
                    title="CWC Submission Status"
                    data={d.cwcStatusDonut}
                    height={196}
                    onSlice={(name) =>
                      goToSlice({ cwc: name === "Yes" ? "yes" : "pending" })
                    }
                  />
                </SheetPanel>
                <SheetPanel p={sheet}>
                  <SheetDonut
                    p={sheet}
                    title="SC Submission Status"
                    data={d.scStatusDonut}
                    height={196}
                    onSlice={(name) =>
                      goToSlice({
                        sc: name === "Completed" ? "completed" : "pending",
                      })
                    }
                  />
                </SheetPanel>
                <SheetPanel p={sheet}>
                  <SheetPanelTitle p={sheet}>SRF Based on Job Type</SheetPanelTitle>
                  {jobTypeMonths.rows.length > 0 ? (
                    <ResponsiveContainer width="100%" height={206}>
                      <BarChart
                        data={jobTypeMonths.rows}
                        layout="vertical"
                        margin={{ top: 2, right: 26, left: 2, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="2 3" stroke={sheet.line} horizontal={false} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 8.5, fill: sheet.muted }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="month"
                          tickFormatter={sheetMonth}
                          tick={{ fontSize: 8.5, fill: sheet.muted }}
                          tickLine={false}
                          axisLine={false}
                          width={44}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: sheet.panel,
                            border: `1px solid ${sheet.line}`,
                            borderRadius: 8,
                            fontSize: 11,
                            color: sheet.ink,
                          }}
                          labelFormatter={sheetMonth}
                          cursor={{ fill: sheet.muted, opacity: 0.15 }}
                        />
                        {jobTypeMonths.keys.map((k, i) => (
                          <Bar
                            key={k}
                            dataKey={k}
                            stackId="jt"
                            fill={greenRamp(jobTypeMonths.keys.length, sheet)[i]}
                            className="cursor-pointer"
                            onClick={(e: any) =>
                              goToSlice({
                                month: e?.payload?.month,
                                monthBy: "start",
                                jobType: k,
                              })
                            }
                          />
                        ))}
                        {/* Counts inside each segment, or after the bar when
                            the segment is too narrow for its number. */}
                        <Customized
                          component={(p: any) => (
                            <StackedBarLabels
                              {...p}
                              rows={jobTypeMonths.rows}
                              categoryKey="month"
                              keys={jobTypeMonths.keys}
                              colours={greenRamp(jobTypeMonths.keys.length, sheet)}
                              muted={sheet.muted}
                            />
                          )}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <p className="text-xs py-16 text-center" style={{ color: sheet.muted }}>
                      No data
                    </p>
                  )}
                  <div className="flex flex-wrap justify-center gap-x-2 gap-y-0.5 mt-1">
                    {jobTypeMonths.keys.map((k, i) => (
                      <span key={k} className="inline-flex items-center gap-1">
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full"
                          style={{ background: greenRamp(jobTypeMonths.keys.length, sheet)[i] }}
                        />
                        <span className="text-[8px]" style={{ color: sheet.muted }}>
                          {k}
                        </span>
                      </span>
                    ))}
                  </div>
                </SheetPanel>
              </div>

              {/* The seven counts. */}
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5">
                <SheetKpi p={sheet} label="SRF Received" value={d.kpis.srfReceived} icon={FileText} onClick={() => openDrilldown("srfReceived")} />
                <SheetKpi p={sheet} label="PO Received" value={d.kpis.poReceived} icon={Briefcase} onClick={() => openDrilldown("poReceived")} />
                <SheetKpi p={sheet} label="On-Going Job" value={d.kpis.onGoingJob} icon={Activity} onClick={() => openDrilldown("onGoingJob")} />
                <SheetKpi p={sheet} label="Completed Job" value={d.kpis.completedJob} icon={CheckCircle2} onClick={() => openDrilldown("completedJob")} />
                <SheetKpi p={sheet} label="Pending To SC" value={d.kpis.pendingToSc} icon={Hourglass} onClick={() => openDrilldown("pendingToSc")} />
                <SheetKpi p={sheet} label="Sent for Payment" value={d.kpis.sentForPayment} icon={Send} onClick={() => openDrilldown("sentForPayment")} />
                <SheetKpi p={sheet} label="Paid" value={d.kpis.paid} icon={Wallet} onClick={() => openDrilldown("paid")} />
              </div>

              {/* The three month series, one panel, as on the sheet. */}
              <SheetPanel p={sheet}>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 divide-y lg:divide-y-0 lg:divide-x" style={{ borderColor: sheet.line }}>
                  <div className="min-w-0 lg:pr-3">
                    <SheetPanelTitle p={sheet}>PO Received vs Claim Submission vs SC Submission</SheetPanelTitle>
                    {d.poVsClaimMonthly.length > 0 ? (
                      <ResponsiveContainer width="100%" height={226}>
                        <BarChart data={d.poVsClaimMonthly} margin={{ top: 22, right: 6, left: -14, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="2 3" stroke={sheet.line} vertical={false} />
                          <XAxis
                            dataKey="month"
                            tickFormatter={sheetMonth}
                            tick={{ fontSize: 8, fill: sheet.muted }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={8}
                          />
                          <YAxis tick={{ fontSize: 9, fill: sheet.muted }} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: sheet.panel,
                              border: `1px solid ${sheet.line}`,
                              borderRadius: 8,
                              fontSize: 11,
                              color: sheet.ink,
                            }}
                            labelFormatter={sheetMonth}
                            cursor={{ fill: sheet.muted, opacity: 0.15 }}
                          />
                          <Bar dataKey="poCount" name="PO Count" fill={sheet.dark ? sheet.ink : sheet.muted}>
                            <LabelList dataKey="poCount" content={barTopLabel({ fill: sheet.muted, halo: sheet.panel })} />
                          </Bar>
                          <Bar dataKey="submissionCount" name="Invoice Count" fill={sheet.teal}>
                            <LabelList dataKey="submissionCount" content={barTopLabel({ fill: sheet.teal, halo: sheet.panel })} />
                          </Bar>
                          {/* Mid step of the page's green ramp: a third green
                              the reader can tell from the teal beside it. */}
                          <Bar dataKey="scCount" name="SC Count" fill={greenRamp(3, sheet)[1]}>
                            <LabelList dataKey="scCount" content={barTopLabel({ fill: sheet.muted, halo: sheet.panel })} />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="text-xs py-16 text-center" style={{ color: sheet.muted }}>
                        No data
                      </p>
                    )}
                    {d.poVsClaimMonthly.length > 0 && (
                      <SheetLegend
                        p={sheet}
                        items={[
                          { name: "PO Count", colour: sheet.dark ? sheet.ink : sheet.muted },
                          { name: "Invoice Count", colour: sheet.teal },
                          { name: "SC Count", colour: greenRamp(3, sheet)[1] },
                        ]}
                      />
                    )}
                  </div>

                  <div className="min-w-0 lg:px-3 pt-3 lg:pt-0">
                    <SheetPanelTitle p={sheet}>Contract Net Transaction</SheetPanelTitle>
                    {d.netTransactionMonthly.length > 0 ? (
                      <ResponsiveContainer width="100%" height={226}>
                        <ComposedChart data={d.netTransactionMonthly} margin={{ top: 12, right: 8, left: 4, bottom: 0 }}>
                          <defs>
                            <linearGradient id="sheetNet" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={sheet.teal} stopOpacity={0.35} />
                              <stop offset="100%" stopColor={sheet.teal} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="2 3" stroke={sheet.line} vertical={false} />
                          <XAxis
                            dataKey="month"
                            tickFormatter={sheetMonth}
                            tick={{ fontSize: 8, fill: sheet.muted }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={14}
                          />
                          <YAxis
                            tick={{ fontSize: 9, fill: sheet.muted }}
                            tickLine={false}
                            axisLine={false}
                            width={52}
                            tickFormatter={(v: number) => sheetMoney(v)}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: sheet.panel,
                              border: `1px solid ${sheet.line}`,
                              borderRadius: 8,
                              fontSize: 11,
                              color: sheet.ink,
                            }}
                            labelFormatter={sheetMonth}
                            formatter={(v: number) => sheetMoney(v)}
                          />
                          <Area
                            type="monotone"
                            dataKey="invoiceAmount"
                            name="Invoice Amount"
                            stroke={sheet.teal}
                            strokeWidth={1.8}
                            fill="url(#sheetNet)"
                          >
                            <LabelList dataKey="invoiceAmount" content={pointLabel({ fill: sheet.teal, halo: sheet.panel, placement: "below" })} />
                          </Area>
                          <Line
                            type="monotone"
                            dataKey="poValue"
                            name="PO Value"
                            stroke={sheet.dark ? sheet.ink : sheet.muted}
                            strokeWidth={1.6}
                            dot={false}
                          >
                            <LabelList dataKey="poValue" content={pointLabel({ fill: sheet.dark ? sheet.ink : sheet.muted, halo: sheet.panel, placement: "above" })} />
                          </Line>
                        </ComposedChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="text-xs py-16 text-center" style={{ color: sheet.muted }}>
                        No data
                      </p>
                    )}
                    {d.netTransactionMonthly.length > 0 && (
                      <SheetLegend
                        p={sheet}
                        items={[
                          { name: "Invoice Amount", colour: sheet.teal },
                          { name: "PO Value", colour: sheet.dark ? sheet.ink : sheet.muted, line: true },
                        ]}
                      />
                    )}
                  </div>

                  <div className="min-w-0 lg:pl-3 pt-3 lg:pt-0">
                    <SheetPanelTitle p={sheet}>PO Amount by Section</SheetPanelTitle>
                    {sectionPo.length > 0 ? (
                      <ResponsiveContainer width="100%" height={226}>
                        <BarChart data={sectionPo} margin={{ top: 28, right: 4, left: -6, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="2 3" stroke={sheet.line} vertical={false} />
                          <XAxis
                            dataKey="name"
                            tick={{ fontSize: 7.5, fill: sheet.muted }}
                            tickLine={false}
                            axisLine={false}
                            interval={0}
                            angle={-90}
                            textAnchor="end"
                            height={46}
                          />
                          <YAxis
                            tick={{ fontSize: 9, fill: sheet.muted }}
                            tickLine={false}
                            axisLine={false}
                            width={48}
                            tickFormatter={(v: number) => sheetMoney(v)}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: sheet.panel,
                              border: `1px solid ${sheet.line}`,
                              borderRadius: 8,
                              fontSize: 11,
                              color: sheet.ink,
                            }}
                            formatter={(v: number) => sheetMoney(v)}
                            cursor={{ fill: sheet.muted, opacity: 0.15 }}
                          />
                          <Bar dataKey="value">
                            {sectionPo.map((r, i) => (
                              <Cell key={r.name} fill={greenRamp(sectionPo.length, sheet)[i]} />
                            ))}
                            <LabelList dataKey="value" content={barTopLabel({ fill: sheet.muted, halo: sheet.panel, format: compactAmount })} />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="text-xs py-16 text-center" style={{ color: sheet.muted }}>
                        No data
                      </p>
                    )}
                    {sectionPo.length > 0 && (
                      <SheetLegend
                        p={sheet}
                        items={sectionPo.map((r, i) => ({
                          name: r.name,
                          colour: greenRamp(sectionPo.length, sheet)[i],
                        }))}
                      />
                    )}
                  </div>
                </div>
              </SheetPanel>
            </TabsContent>

            {/* Page two of the export, live: the stage curves with every
                month's figure on them, the projection, and the four stage
                cards. */}
            <TabsContent
              value="stages"
              forceMount={pdfPreparing || undefined}
              className="mt-3 space-y-3"
            >
              <SheetPanel p={sheet}>
                <SheetPanelTitle p={sheet}>Cumulative Value by Stage</SheetPanelTitle>
                {stageRows.length === 0 ? (
                  <p className="text-xs py-16 text-center" style={{ color: sheet.muted }}>
                    No data
                  </p>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={440}>
                      <ComposedChart data={stageRows} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                        <defs>
                          {stages.map((st) => (
                            <linearGradient key={st.key} id={`sheetStage-${st.key}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={st.colour} stopOpacity={0.3} />
                              <stop offset="100%" stopColor={st.colour} stopOpacity={0} />
                            </linearGradient>
                          ))}
                        </defs>
                        <CartesianGrid strokeDasharray="2 3" stroke={sheet.line} vertical={false} />
                        <XAxis
                          dataKey="month"
                          tickFormatter={sheetMonth}
                          tick={{ fontSize: 9, fill: sheet.muted }}
                          tickLine={false}
                          axisLine={false}
                          minTickGap={18}
                        />
                        <YAxis
                          tick={{ fontSize: 9, fill: sheet.muted }}
                          tickLine={false}
                          axisLine={false}
                          width={58}
                          tickFormatter={(v: number) => sheetMoney(v)}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: sheet.panel,
                            border: `1px solid ${sheet.line}`,
                            borderRadius: 8,
                            fontSize: 11,
                            color: sheet.ink,
                          }}
                          labelFormatter={sheetMonth}
                          formatter={(v: number) => sheetMoney(v)}
                        />
                        {stages.map((st) => (
                          <Area
                            key={st.key}
                            type="monotone"
                            dataKey={st.key}
                            name={st.name}
                            stroke={st.colour}
                            fill={`url(#sheetStage-${st.key})`}
                            strokeWidth={2}
                            dot={{ r: 1.6, fill: st.colour, strokeWidth: 0 }}
                            connectNulls={false}
                          />
                        ))}
                        {/* The shaded band uses ±10% of the monthly PO rate. */}
                        <Area
                          type="linear"
                          dataKey="projectedBand"
                          name="Monthly PO rate ±10%"
                          stroke="none"
                          fill={sheet.projection}
                          fillOpacity={0.14}
                          connectNulls
                          activeDot={false}
                          tooltipType="none"
                        />
                        <Line
                          type="linear"
                          dataKey="projected"
                          name="Projected PO Value"
                          stroke={sheet.projection}
                          strokeWidth={1.6}
                          strokeDasharray="5 3"
                          dot={false}
                          connectNulls
                        >
                          <ErrorBar
                            dataKey="projectedErr"
                            direction="y"
                            width={4}
                            stroke={sheet.projection}
                            strokeWidth={1}
                            strokeOpacity={0.7}
                          />
                        </Line>
                        <Customized
                          component={(cp: any) => (
                            <SheetStageLabels
                              {...cp}
                              rows={stageRows}
                              p={sheet}
                              stages={stages}
                              projectionLabel={stageRows.some((row) => row.projected != null)}
                            />
                          )}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mt-2">
                      {stages.map((st) => (
                        <div
                          key={st.key}
                          style={{
                            background: sheet.countFill,
                            border: `1px solid ${sheet.countBorder}`,
                            borderRadius: 10,
                            padding: "8px 10px",
                          }}
                        >
                          <p
                            className="flex items-center gap-1.5 m-0 text-[9.5px] font-bold"
                            style={{ color: st.colour }}
                          >
                            <span
                              className="inline-block w-2 h-2 rounded-full"
                              style={{ background: st.colour }}
                            />
                            {st.name}
                          </p>
                          <p
                            className="text-[19px] font-extrabold leading-tight mt-0.5"
                            style={{ color: sheet.ink }}
                          >
                            {sheetMoney(sCurve.data?.totals[st.key])}
                          </p>
                          <p className="text-[8.5px] mt-0.5" style={{ color: sheet.muted }}>
                            {sCurve.data?.counts[st.key] ?? 0} SRFs · {st.note}
                          </p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </SheetPanel>
            </TabsContent>

            {/* Utilisation By Section — the descriptive (free-text) Section,
                the same field as "PO Amount by Section" on the Overview, not
                the Sub-CTR the Section filter picks. The two counts are the
                On-Going Job and Pending to SC cards split by Section, so each
                bar opens exactly those SRFs. */}
            <TabsContent
              value="by-section"
              forceMount={pdfPreparing || undefined}
              className="mt-3 space-y-3"
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <SectionBarPanel
                  title="Ongoing SRF per Section"
                  rows={(d.sectionUtilisation ?? []).map((r) => ({ section: r.section, value: r.ongoing }))}
                  ramp={(n) => greenRamp(n, sheet)}
                  format={(n) => n.toLocaleString("en-MY")}
                  empty="No ongoing SRF has a Section."
                  onPick={(section) => goToSlice({ sectionFreeText: section }, "onGoingJob")}
                />
                <SectionBarPanel
                  title="Pending SC Submission per Section"
                  rows={(d.sectionUtilisation ?? []).map((r) => ({ section: r.section, value: r.pendingScAmount ?? 0 }))}
                  ramp={(n) => greenRamp(n, sheet)}
                  format={(n) => MYR(n)}
                  empty="No SRF with a Section is waiting on its Service Confirmation."
                  onPick={(section) => goToSlice({ sectionFreeText: section }, "pendingToSc")}
                />
                <SectionBarPanel
                  title="Total PO Value per Section"
                  rows={(d.sectionUtilisation ?? []).map((r) => ({ section: r.section, value: r.po }))}
                  ramp={(n) => greenRamp(n, sheet)}
                  format={(n) => MYR(n)}
                  empty="No SRF with a Section has a PO value."
                  onPick={(section) => goToSlice({ sectionFreeText: section })}
                />
              </div>
              <SectionMonthlyPanel
                data={d.sectionMonthly ?? []}
                ramp={(n) => greenRamp(n, sheet)}
                outline={sheet.teal}
                onPick={(month, section, series) =>
                  goToSlice(
                    series === "po"
                      ? { month, monthBy: "start", sectionFreeText: section }
                      : { month, monthBy: "start", sectionFreeText: section, scSubmitted: true },
                  )
                }
              />
              <p className="text-[11px]" style={{ color: MUTED }}>
                Grouped by each SRF's descriptive Section. SRFs with no Section filled in are not shown.
              </p>
            </TabsContent>

            <TabsContent
              value="pending-sc"
              forceMount={pdfPreparing || undefined}
              className="mt-3 space-y-4"
            >
              {/* Pending Service Confirmation — the SRFs behind the Pending to
                SC tile, each with what it is worth and when the invoice it is
                owed against went out.

                A table in the SRF list's own format rather than the grouped
                rows this used to be: the same 11px monospace-figure grid, the
                same tinted sticky header, the same hover. It is not SrfList
                itself — that is fifty editable columns over full SRF records,
                and this endpoint returns seven read-only fields — so the
                contract each row belongs to is a column here, exactly as it is
                in the drill-down's own list. */}
            {/* Fullscreen (ticket #76): the same card, lifted into a fixed
                layer over the whole window. The header and Total rows were
                already sticky, so in the overlay only the rows scroll. Esc,
                the button, or the backdrop closes it. */}
            {pendingScExpanded && (
              <div
                className="fixed inset-0 z-40 bg-black/50"
                aria-hidden="true"
                onClick={() => setPendingScFull(false)}
              />
            )}
            <div
              className={
                pendingScExpanded
                  ? "fixed inset-3 sm:inset-6 z-50 flex flex-col [&>div]:flex-1 [&>div]:min-h-0 [&>div]:flex [&>div]:flex-col"
                  : undefined
              }
              role={pendingScExpanded ? "dialog" : undefined}
              aria-modal={pendingScExpanded || undefined}
              aria-label={pendingScExpanded ? "Pending Service Confirmation, full screen" : undefined}
            >
            <Panel
              title={
                <span className="flex w-full items-center justify-between gap-2">
                  <span>{`Pending Service Confirmation (${pendingSc.data?.length ?? 0})`}</span>
                  {!pdfPreparing && pendingSc.data && pendingSc.data.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPendingScFull((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium normal-case tracking-normal hover:bg-muted/40"
                      style={{ borderColor: BORDER, color: TEXT }}
                      title={pendingScExpanded ? "Exit full screen (Esc)" : "Show this table full screen"}
                      aria-pressed={pendingScExpanded}
                    >
                      {pendingScExpanded ? (
                        <>
                          <Minimize2 className="h-3.5 w-3.5" /> Close
                        </>
                      ) : (
                        <>
                          <Maximize2 className="h-3.5 w-3.5" /> Maximise
                        </>
                      )}
                    </button>
                  )}
                </span>
              }
            >
              {pendingSc.data && pendingSc.data.length > 0 ? (
                <FillToBottom
                  min={420}
                  disabled={pdfPreparing}
                  fixedMaxHeight={pendingScExpanded ? "calc(100vh - 7.5rem)" : undefined}
                  className="overflow-auto rounded-lg border"
                  style={{ borderColor: BORDER }}
                >
                  <table className="w-full text-[11px] whitespace-nowrap border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
                    <thead className="sticky top-0 z-10 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
                      <tr className="border-b border-border bg-muted">
                        <th className="text-left px-2 py-2 font-semibold text-muted-foreground">
                          Contract
                        </th>
                        <th className="text-left px-2 py-2 font-semibold text-muted-foreground">
                          SRF Ref
                        </th>
                        <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                          Description
                        </th>
                        <th className="text-left px-2 py-2 font-semibold text-muted-foreground">
                          Section
                        </th>
                        <th className="text-left px-2 py-2 font-semibold text-muted-foreground">
                          Invoice No
                        </th>
                        <th className="text-center px-2 py-2 font-semibold text-muted-foreground">
                          Invoice Date
                        </th>
                        <th className="text-center px-2 py-2 font-semibold text-muted-foreground">
                          Closure Date
                        </th>
                        <th className="text-center px-2 py-2 font-semibold text-muted-foreground" title="Today minus closure date, in days">
                          Waiting
                        </th>
                        <th className="text-right px-2 py-2 font-semibold text-muted-foreground">
                          Invoice Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingSc.data.map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => navigate(`/contracts/${item.id}`)}
                          className="border-b border-border/60 hover:bg-muted/20 cursor-pointer"
                          title="Open this SRF's contract"
                        >
                          <td
                            className={`px-2 py-1.5 ${pendingScExpanded ? "min-w-[260px] max-w-[420px] whitespace-normal" : "max-w-[220px] truncate"}`}
                            style={{ color: MUTED }}
                            title={item.contractTitle}
                          >
                            {item.contractTitle}
                          </td>
                          <td className="px-2 py-1.5 font-mono font-semibold" style={{ color: hue.teal }}>
                            {item.srfReference ?? "—"}
                          </td>
                          <td
                            className={`px-2 py-1.5 ${pendingScExpanded ? "min-w-[320px] max-w-[560px] whitespace-normal" : "max-w-[320px] truncate"}`}
                            style={{ color: TEXT }}
                            title={item.description ?? undefined}
                          >
                            {item.description ?? "—"}
                          </td>
                          <td className="px-2 py-1.5" style={{ color: MUTED }}>
                            {item.sectionFreeText ?? "—"}
                          </td>
                          <td className="px-2 py-1.5" style={{ color: MUTED }}>
                            {item.invoiceNo ?? "—"}
                          </td>
                          <td className="px-2 py-1.5 text-center tabular-nums" style={{ color: MUTED }}>
                            {item.invoiceDate
                              ? new Date(item.invoiceDate).toLocaleDateString("en-GB")
                              : "—"}
                          </td>
                          <td className="px-2 py-1.5 text-center tabular-nums" style={{ color: MUTED }}>
                            {item.srfClosureDate
                              ? new Date(item.srfClosureDate).toLocaleDateString("en-GB")
                              : "—"}
                          </td>
                          {/* How long it has been waiting — the figure that
                              says which confirmation to chase first, and what
                              the rows are already sorted by. */}
                          <td className="px-2 py-1.5 text-center tabular-nums" style={{ color: MUTED }}>
                            {item.daysWaiting != null ? `${item.daysWaiting}d` : "—"}
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums" style={{ color: TEXT }}>
                            {MYR(item.invoiceAmount, false)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 z-10 bg-muted shadow-[0_-1px_0_0_hsl(var(--border))]">
                      <tr className="border-t border-border">
                        <th scope="row" colSpan={8} className="px-2 py-2 text-right font-semibold" style={{ color: TEXT }}>
                          Total Invoice Amount
                        </th>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums" style={{ color: TEXT }}>
                          {MYR(pendingSc.data.reduce((total, item) => total + (item.invoiceAmount ?? 0), 0), false)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </FillToBottom>
              ) : (
                <p
                  className="text-xs py-6 text-center"
                  style={{ color: MUTED }}
                >
                  No SRF is waiting on a Service Confirmation right now.
                </p>
              )}
            </Panel>
            </div>
            </TabsContent>

          </Tabs>
          </>
        )}
      </div>

      <DashboardSrfDrilldownDialog drilldown={drilldown} onClose={() => setDrilldown(null)} />

      <CommercialDarkReport
        filters={filters}
        contractNames={selectedContractNames}
        title={
          activeContract
            ? `${activeContract.description || activeContract.ctrNumber || "Contract"}${activeContractsOnly ? " · Active contracts only" : ""}`
            : activeContractsOnly ? "Active Contracts" : undefined
        }
        open={darkReportOpen}
        onOpenChange={setDarkReportOpen}
      />

    </div>
  );
}

function DashboardPage() {
  return <CommercialDashboard />;
}

/** Kept on its pre-refresh look — see ClassicStyle. */
export default function Dashboard() {
  return (
    <ClassicStyle>
      <DashboardPage />
    </ClassicStyle>
  );
}
