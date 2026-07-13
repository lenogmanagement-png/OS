import { Link } from "wouter";
import {
  Workflow,
  FileText,
  ClipboardList,
  LayoutDashboard,
  LayoutGrid,
  Clock,
  History,
  ArrowRight,
  ArrowDown,
  ChevronRight,
} from "lucide-react";
import { SRF_STAGES } from "@/lib/srf-stages";

const HUBS = [
  {
    href: "/",
    label: "Dashboard",
    desc: "KPIs, charts & pending claims",
    icon: LayoutDashboard,
  },
  {
    href: "/contracts",
    label: "Contract Record",
    desc: "Master contracts & their SRFs",
    icon: FileText,
  },
  {
    href: "/board",
    label: "Workflow Board",
    desc: "SRFs grouped by current stage",
    icon: LayoutGrid,
  },
  {
    href: "/timesheet-mcs",
    label: "Timesheet & Manpower Control Sheet",
    desc: "Worker timesheets & Manpower Control Sheet docs",
    icon: Clock,
  },
  {
    href: "/activity",
    label: "Activity Log",
    desc: "Every change across the system",
    icon: History,
  },
];

export default function DigitalWorkflow() {
  return (
    <div className="p-6 space-y-8 max-w-[1800px] mx-auto">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <Workflow className="h-5 w-5 text-primary" />
          <h1 className="text-lg font-bold">Digital Workflow</h1>
        </div>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          How the system is structured and how work flows from a contract down
          to payment.
        </p>
      </div>

      {/* Hierarchy map */}
      <section className="bg-card border rounded-xl p-6">
        <h2 className="text-sm font-semibold mb-5">System Hierarchy</h2>
        <div className="flex flex-col items-center gap-3">
          {/* Contract node */}
          <Link href="/contracts" className="group w-full max-w-md">
            <div className="border-2 border-primary/30 bg-primary/5 rounded-xl p-4 flex items-center gap-3 group-hover:border-primary group-hover:shadow-md transition-all">
              <div className="w-10 h-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm flex items-center gap-1">
                  Contract (Master)
                  <ChevronRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-xs text-muted-foreground">
                  A CTR agreement — the top-level record. Click to open Contract
                  Record.
                </div>
              </div>
            </div>
          </Link>

          <ArrowDown className="w-5 h-5 text-muted-foreground/50" />

          {/* SRF node */}
          <div className="w-full max-w-md">
            <div className="border border-primary/30 bg-primary/5 rounded-xl p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm">
                  SRF Records (Children)
                </div>
                <div className="text-xs text-muted-foreground">
                  Each contract holds many Service Request Forms — the actual
                  jobs billed & tracked.
                </div>
              </div>
            </div>
          </div>

          <ArrowDown className="w-5 h-5 text-muted-foreground/50" />

          {/* Stages */}
          <div className="w-full">
            <p className="text-center text-xs text-muted-foreground mb-3">
              Every SRF moves through 9 required stages, plus an optional remark
              stage
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SRF_STAGES.map((s, i) => (
                <div
                  key={s.id}
                  className="relative border rounded-lg p-3 bg-muted/20 hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <span
                      className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${s.optional ? "bg-muted border border-dashed border-border text-muted-foreground" : "bg-primary text-primary-foreground"}`}
                    >
                      {s.id}
                    </span>
                    <span className="font-semibold text-xs truncate">
                      {s.name}
                    </span>
                    {s.optional && (
                      <span className="text-[9px] text-muted-foreground shrink-0">
                        (optional)
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground leading-snug">
                    {s.desc}
                  </p>
                  {i < SRF_STAGES.length - 1 && (
                    <ArrowRight className="hidden sm:block absolute -right-[9px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/40 z-10" />
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-center mt-4">
              <Link
                href="/board"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                View all SRFs on the Workflow Board
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Quick navigation */}
      <section>
        <h2 className="text-sm font-semibold mb-3">Where to go</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {HUBS.map((h) => {
            const Icon = h.icon;
            return (
              <Link key={h.href} href={h.href} className="group">
                <div className="border rounded-xl p-4 bg-card hover:border-primary/40 hover:shadow-md transition-all h-full">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <span className="font-semibold text-sm">{h.label}</span>
                    <ChevronRight className="w-4 h-4 ml-auto text-muted-foreground/40 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">{h.desc}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
