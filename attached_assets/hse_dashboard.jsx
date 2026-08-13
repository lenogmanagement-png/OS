import { useState, useMemo, Fragment } from "react";
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, ComposedChart
} from "recharts";
import {
  Shield, AlertTriangle, Activity, ClipboardCheck, BookOpen,
  TrendingUp, Clock, Home, Bell, CheckCircle, XCircle,
  AlertCircle, Menu, Search, HardHat, Target, Eye,
  BarChart2, Settings, MapPin, Flame, Droplets, Heart,
  Thermometer, Lock, Ban, ChevronDown, Zap, FileText,
  Timer, Users, Package, ShoppingCart, Truck, UserCheck,
  Calendar, Layers, TrendingDown, BadgeCheck, RefreshCw, Info
} from "lucide-react";

// ─── THEME ────────────────────────────────────────────────────
const T = {
  bg:"#F1F5F9", surface:"#FFFFFF", card:"#FFFFFF",
  border:"#E2E8F0", borderMid:"#CBD5E1",
  teal:"#0D9488", tealBg:"#F0FDFA", tealDark:"#0F766E",
  red:"#DC2626", redBg:"#FEF2F2",
  amber:"#D97706", amberBg:"#FFFBEB",
  emerald:"#059669", emeraldBg:"#F0FDF4",
  sky:"#0284C7", skyBg:"#F0F9FF",
  violet:"#7C3AED", violetBg:"#F5F3FF",
  t1:"#0F172A", t2:"#475569", t3:"#94A3B8", t4:"#E2E8F0",
};
const GR  = { strokeDasharray:"3 3", stroke:"#E2E8F0" };
const AT  = { tick:{ fill:"#94A3B8", fontSize:9 } };
const TT  = {
  contentStyle:{background:"#fff",border:"1px solid #E2E8F0",borderRadius:8,
    padding:"6px 10px",boxShadow:"0 4px 12px rgba(0,0,0,0.08)"},
  labelStyle:{color:"#475569",fontSize:10}, itemStyle:{fontSize:10},
};

// ─── DATA ─────────────────────────────────────────────────────
const LOCS = [
  "Labuan HQ","KPOC Sabah","PCASB Terengganu","PCFKSB Kedah",
  "PCFSSB Sabah","PCMSB Labuan","PDB Sabah","Sepangar Bay Sabah"
];
const YEARS = ["2023","2024","2025","2026"];
const PROJ_MAP = {
  "Labuan HQ"           :["Admin & Support Operations","HQ Facility Maintenance"],
  "KPOC Sabah"          :["Sabah Oil Production","Pipeline Inspection Program"],
  "PCASB Terengganu"    :["Crude Processing T-1","Shutdown Maintenance 2024"],
  "PCFKSB Kedah"        :["Fuel Storage Operations","Tank Cleaning Program"],
  "PCFSSB Sabah"        :["Gas Compression Unit","Flare Stack Maintenance"],
  "PCMSB Labuan"        :["Plant 1 Operations","Plant 2 Turnaround","Pipeline Integrity Program"],
  "PDB Sabah"           :["Distribution Network Operations","Meter Station Maintenance"],
  "Sepangar Bay Sabah"  :["Marine Operations","Jetty Maintenance Program"],
};

// ── EDUCATIONAL REFERENCE — Model HSE Performance ─────────────
// Manhour data sourced from Book1.xlsx (PBI Data sheet).
// Locations covered: Labuan HQ, PCMSB Labuan, PCFSSB Sabah,
// Sepangar Bay Sabah, PDB Sabah, KPOC Sabah (partial 2025).
// PCASB Terengganu and PCFKSB Kedah retained as estimates.
const RAW = [
  // ── 2023 ── Labuan HQ actual; others estimated ───────────────
  {y:"2023",loc:"Labuan HQ",         mh:45702,fac:0,lti:0,mtc:0,fat:0,nm:4,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:38,ua:22,uc:18,aud:4,cAud:4,find:8, ca:8, days:365},
  {y:"2023",loc:"KPOC Sabah",        mh:32000,fac:0,lti:0,mtc:0,fat:0,nm:6,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:52,ua:31,uc:28,aud:5,cAud:5,find:10,ca:10,days:365},
  {y:"2023",loc:"PCASB Terengganu", mh:31000,fac:0,lti:0,mtc:0,fat:0,nm:5,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:47,ua:26,uc:24,aud:5,cAud:5,find:9, ca:9, days:365},
  {y:"2023",loc:"PCFKSB Kedah",      mh:20000,fac:0,lti:0,mtc:0,fat:0,nm:3,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:29,ua:16,uc:14,aud:3,cAud:3,find:6, ca:6, days:365},
  {y:"2023",loc:"PCFSSB Sabah",      mh:28000,fac:0,lti:0,mtc:0,fat:0,nm:5,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:41,ua:24,uc:21,aud:4,cAud:4,find:7, ca:7, days:365},
  {y:"2023",loc:"PCMSB Labuan",      mh:21000,fac:0,lti:0,mtc:0,fat:0,nm:8,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:62,ua:38,uc:34,aud:6,cAud:6,find:11,ca:11,days:365},
  {y:"2023",loc:"PDB Sabah",         mh:18000,fac:0,lti:0,mtc:0,fat:0,nm:3,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:26,ua:14,uc:12,aud:3,cAud:3,find:5, ca:5, days:365},
  {y:"2023",loc:"Sepangar Bay Sabah",mh:23000,fac:0,lti:0,mtc:0,fat:0,nm:4,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:33,ua:19,uc:17,aud:4,cAud:4,find:7, ca:7, days:365},
  // ── 2024 ── Labuan HQ & PCMSB actual; others estimated ───────
  {y:"2024",loc:"Labuan HQ",         mh:84453,fac:0,lti:0,mtc:0,fat:0,nm:5,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:44,ua:28,uc:23,aud:5,cAud:5,find:9, ca:9, days:366},
  {y:"2024",loc:"KPOC Sabah",        mh:40000,fac:0,lti:0,mtc:0,fat:0,nm:8,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:60,ua:36,uc:31,aud:6,cAud:6,find:11,ca:11,days:366},
  {y:"2024",loc:"PCASB Terengganu", mh:36000,fac:0,lti:0,mtc:0,fat:0,nm:7,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:54,ua:32,uc:28,aud:6,cAud:6,find:10,ca:10,days:366},
  {y:"2024",loc:"PCFKSB Kedah",      mh:23000,fac:0,lti:0,mtc:0,fat:0,nm:4,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:34,ua:19,uc:17,aud:4,cAud:4,find:7, ca:7, days:366},
  {y:"2024",loc:"PCFSSB Sabah",      mh:33000,fac:0,lti:0,mtc:0,fat:0,nm:6,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:48,ua:28,uc:25,aud:5,cAud:5,find:9, ca:9, days:366},
  {y:"2024",loc:"PCMSB Labuan",      mh:233462,fac:0,lti:0,mtc:0,fat:0,nm:15,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:114,ua:68,uc:61,aud:11,cAud:11,find:19,ca:19,days:366},
  {y:"2024",loc:"PDB Sabah",         mh:22000,fac:0,lti:0,mtc:0,fat:0,nm:4,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:31,ua:17,uc:15,aud:4,cAud:4,find:6, ca:6, days:366},
  {y:"2024",loc:"Sepangar Bay Sabah",mh:260,  fac:0,lti:0,mtc:0,fat:0,nm:1,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:4, ua:2, uc:2, aud:1,cAud:1,find:2, ca:2, days:14},
  // ── 2025 (Jan – Oct) ── All actual from Excel ────────────────
  {y:"2025",loc:"Labuan HQ",         mh:69064,fac:0,lti:0,mtc:0,fat:0,nm:4,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:34,ua:21,uc:18,aud:4,cAud:4,find:7, ca:7, days:273},
  {y:"2025",loc:"KPOC Sabah",        mh:720,  fac:0,lti:0,mtc:0,fat:0,nm:1,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:3, ua:2, uc:1, aud:1,cAud:1,find:1, ca:1, days:30},
  {y:"2025",loc:"PCASB Terengganu", mh:25000,fac:0,lti:0,mtc:0,fat:0,nm:5,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:40,ua:24,uc:21,aud:4,cAud:4,find:7, ca:7, days:273},
  {y:"2025",loc:"PCFKSB Kedah",      mh:16000,fac:0,lti:0,mtc:0,fat:0,nm:3,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:24,ua:14,uc:12,aud:3,cAud:3,find:5, ca:5, days:273},
  {y:"2025",loc:"PCFSSB Sabah",      mh:80204,fac:0,lti:0,mtc:0,fat:0,nm:7,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:58,ua:34,uc:30,aud:5,cAud:5,find:9, ca:9, days:273},
  {y:"2025",loc:"PCMSB Labuan",      mh:208021,fac:0,lti:0,mtc:0,fat:0,nm:11,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:87,ua:52,uc:46,aud:8,cAud:8,find:14,ca:14,days:273},
  {y:"2025",loc:"PDB Sabah",         mh:4392,fac:0,lti:0,mtc:0,fat:0,nm:2,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:12,ua:7, uc:6, aud:2,cAud:2,find:3, ca:3, days:120},
  {y:"2025",loc:"Sepangar Bay Sabah",mh:74272,fac:0,lti:0,mtc:0,fat:0,nm:6,fire:0,spill:0,asset:0,zeto:0,nc:0,occ:0,infr:0,sa:52,ua:31,uc:27,aud:4,cAud:4,find:8, ca:8, days:273},
];

// Company cumulative manhours — sourced from Book1.xlsx (Dec 2022 to Apr 2026)
const COMPANY_MH = 934750;

// ── 2026 real monthly manhours (Jan–Apr) from Book1.xlsx ───────
// Apr-26 not yet recorded in source data at time of extraction.
const MH_2026_MONTHLY = [
  {m:"Jan", v:34496},
  {m:"Feb", v:17738},
  {m:"Mar", v:16281},
  {m:"Apr", v:0},
];
// By location breakdown for 2026
const MH_2026_BY_LOC = [
  {loc:"PCMSB Labuan",        Jan:18137, Feb:17168, Mar:16281, Apr:0},
  {loc:"Labuan HQ",           Jan:7680,  Feb:0,     Mar:0,     Apr:0},
  {loc:"Sepangar Bay Sabah",  Jan:7200,  Feb:0,     Mar:0,     Apr:0},
  {loc:"PCFSSB Sabah",        Jan:759,   Feb:570,   Mar:0,     Apr:0},
  {loc:"PDB Sabah",           Jan:720,   Feb:0,     Mar:0,     Apr:0},
];

// ── INCIDENT RECORDS — Educational reference ───────────────────
// Near-miss and observation records only. Zero recordable injuries.
// Note for training: a HIGH near-miss count = GOOD. It shows staff
// are vigilant and reporting, which prevents escalation to real incidents.
const INCIDENT_REC = [
  {id:"NM-2023-001",y:"2023",loc:"Labuan HQ",         type:"Near Miss",sev:"Low",   date:"08 Feb 2023",desc:"Overhead lifting sling found with minor fraying before pre-lift inspection — removed from service immediately.",                inv:"Ahmad Razali",  status:"Closed"},
  {id:"NM-2023-002",y:"2023",loc:"KPOC Sabah",        type:"Near Miss",sev:"Low",   date:"14 Mar 2023",desc:"Spill tray under chemical drum found full during routine inspection — drained and logged before any overflow occurred.",         inv:"Rajan Kumar",   status:"Closed"},
  {id:"NM-2023-003",y:"2023",loc:"PCFSSB Sabah",      type:"Near Miss",sev:"Low",   date:"22 May 2023",desc:"Isolation valve found partially open prior to permit-to-work activation — corrected and PTW process re-verified.",              inv:"Marilyn Fong",  status:"Closed"},
  {id:"NM-2023-004",y:"2023",loc:"PCMSB Labuan",      type:"Near Miss",sev:"Medium",date:"11 Aug 2023",desc:"Scaffold tag missing on completed platform — access barricaded pending inspector sign-off.",                                    inv:"Faiq Jusnih",   status:"Closed"},
  {id:"NM-2023-005",y:"2023",loc:"Sepangar Bay Sabah",type:"Near Miss",sev:"Low",   date:"29 Oct 2023",desc:"Cable tray cover plate found unsecured at height — secured before any personnel worked below area.",                           inv:"Ahmad Razali",  status:"Closed"},
  {id:"NM-2024-001",y:"2024",loc:"PCMSB Labuan",      type:"Near Miss",sev:"Low",   date:"06 Jan 2024",desc:"Compressed gas cylinder without valve cap observed in lay-down area — cap fitted and storage re-arranged per procedure.",        inv:"Marilyn Fong",  status:"Closed"},
  {id:"NM-2024-002",y:"2024",loc:"KPOC Sabah",        type:"Near Miss",sev:"Low",   date:"19 Mar 2024",desc:"Temporary electrical cable route across walkway flagged during toolbox talk — rerouted overhead before works commenced.",        inv:"Rajan Kumar",   status:"Closed"},
  {id:"NM-2024-003",y:"2024",loc:"Labuan HQ",         type:"Near Miss",sev:"Low",   date:"07 May 2024",desc:"Fire extinguisher found past annual inspection date — replaced same day following weekly facility check.",                       inv:"Ahmad Razali",  status:"Closed"},
  {id:"NM-2024-004",y:"2024",loc:"PCASB Terengganu", type:"Near Miss",sev:"Medium",date:"02 Aug 2024",desc:"Pressure gauge reading above operating band observed during operator rounds — operations isolated and gauge recalibrated.",       inv:"Faiq Jusnih",   status:"Closed"},
  {id:"NM-2024-005",y:"2024",loc:"PCMSB Labuan",      type:"Near Miss",sev:"Low",   date:"14 Nov 2024",desc:"Visitor access badge not renewed — flagged at gatehouse and site induction refreshed before re-entry granted.",                 inv:"Marilyn Fong",  status:"Closed"},
  {id:"NM-2025-001",y:"2025",loc:"PCMSB Labuan",      type:"Near Miss",sev:"Low",   date:"10 Feb 2025",desc:"Grinding sparks drifting toward chemical storage — hot-work relocated to dedicated area with fire watch reassigned.",            inv:"Faiq Jusnih",   status:"Closed"},
  {id:"NM-2025-002",y:"2025",loc:"PCFKSB Kedah",      type:"Near Miss",sev:"Low",   date:"18 Apr 2025",desc:"Housekeeping deficiency — oily rags accumulating near ignition source, removed and disposal procedure reinforced to crew.",     inv:"Ahmad Razali",  status:"Closed"},
  {id:"NM-2025-003",y:"2025",loc:"PDB Sabah",         type:"Near Miss",sev:"Low",   date:"05 Jun 2025",desc:"Forklift reverse path obstructed by unsecured material — area cleared, reverse alarm verified functional, crew briefed.",       inv:"Rajan Kumar",   status:"Closed"},
  {id:"NM-2025-004",y:"2025",loc:"PCMSB Labuan",      type:"Near Miss",sev:"Medium",date:"22 Aug 2025",desc:"Confined space entry attempted without atmospheric test completed — stopped at permit stage, gas test conducted and clear.",      inv:"Marilyn Fong",  status:"Closed"},
];

const AUDIT_REC = [
  {y:"2025",loc:"PCMSB Labuan",     no:30,date:"02 Oct",area:"Flare Stack",         type:"Audit",  pic:"Faiq Jusnih",  finding:"Monthly inspection tag updated. All safety distances confirmed within spec.",           insp:"Closed",rep:"Completed"},
  {y:"2025",loc:"Labuan HQ",        no:29,date:"01 Oct",area:"Emergency Assembly",  type:"Routine",pic:"Faiq Jusnih",  finding:"Assembly point headcount boards refreshed and verified against site register.",           insp:"Closed",rep:"Completed"},
  {y:"2025",loc:"PCMSB Labuan",     no:28,date:"25 Sep",area:"Hot Work Zone",       type:"Audit",  pic:"Marilyn Fong", finding:"All PTW documents in order. Fire watch stationed and barriers confirmed in place.",        insp:"Closed",rep:"Completed"},
  {y:"2025",loc:"PCMSB Labuan",     no:27,date:"18 Sep",area:"Chemical Store",      type:"Routine",pic:"Faiq Jusnih",  finding:"MSDS folders complete and current. Spill kits fully stocked and within expiry.",           insp:"Closed",rep:"Completed"},
  {y:"2025",loc:"PCASB Terengganu",no:26,date:"12 Sep",area:"Pump House",          type:"Audit",  pic:"Rajan Kumar",  finding:"All rotating equipment guards secured. Noise exposure monitoring records up to date.",      insp:"Closed",rep:"Completed"},
  {y:"2025",loc:"PCFSSB Sabah",     no:25,date:"05 Sep",area:"Confined Space Entry",type:"Audit",  pic:"Marilyn Fong", finding:"Atmospheric testing records complete. Standby man signed on permit for all entries.",       insp:"Closed",rep:"Completed"},
  {y:"2024",loc:"PCMSB Labuan",     no:24,date:"12 Nov",area:"Scaffold Yard",       type:"Routine",pic:"Faiq Jusnih",  finding:"All scaffold tagged and colour-coded. Competent person signatures verified on each tag.",   insp:"Closed",rep:"Completed"},
  {y:"2024",loc:"KPOC Sabah",       no:23,date:"03 Oct",area:"Loading Bay",         type:"Audit",  pic:"Rajan Kumar",  finding:"Pedestrian walkways clearly marked. Forklift pre-start checklists 100% completed this month.",insp:"Closed",rep:"Completed"},
  {y:"2024",loc:"PCASB Terengganu",no:22,date:"14 Aug",area:"Permit to Work Desk", type:"Audit",  pic:"Marilyn Fong", finding:"PTW logbook fully reconciled. No open permits found after hours. System in excellent order.",insp:"Closed",rep:"Completed"},
  {y:"2024",loc:"PCFKSB Kedah",     no:21,date:"19 Jun",area:"Emergency Equipment", type:"Routine",pic:"Ahmad Razali", finding:"All fire extinguishers within inspection date. SCBA units pressure-tested and serviceable.",  insp:"Closed",rep:"Completed"},
  {y:"2024",loc:"Labuan HQ",        no:20,date:"04 Apr",area:"Office and Welfare",  type:"Routine",pic:"Faiq Jusnih",  finding:"First aid kit fully stocked. HSE notice boards current. No corrective actions required.",    insp:"Closed",rep:"Completed"},
  {y:"2023",loc:"PCMSB Labuan",     no:16,date:"08 Nov",area:"Electrical Substation",type:"Audit", pic:"Rajan Kumar",  finding:"Lockout-tagout procedures correctly followed. Isolation register complete and signed.",       insp:"Closed",rep:"Completed"},
  {y:"2023",loc:"PDB Sabah",        no:15,date:"25 Aug",area:"Jetty",              type:"Routine",pic:"Ahmad Razali", finding:"Life ring stations inspected and ready. Gangway access lighting functional.",                 insp:"Closed",rep:"Completed"},
  {y:"2023",loc:"Sepangar Bay Sabah",no:14,date:"10 Jun",area:"Workshop",          type:"Audit",  pic:"Marilyn Fong", finding:"Grinding and cutting areas housekeeping excellent. Grinding guards all intact.",              insp:"Closed",rep:"Completed"},
];

const TRAIN_DATA = [
  {name:'Syasya Kamilia',role:'Electrical Engineer',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Jessly Joshua Jasni',role:'Inspector Insulation',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Nul Ajen Bin Momoi',role:'Inspector Painting',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Rolland Idi',role:'Scaffolding Inspector',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Kamran Bin Sabdullah',role:'Mechanical Technician',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'J. Nasir Bin Atir',role:'Mechanical Technician',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Azman Bin Jaafar',role:'Skill Mechanic',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Azman Bin Edris',role:'Sr Machinist',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohammad Shafiee Bin Sanusi',role:'Sr Machinist',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Zulfah Adlina Binti Ismet Zulkarnain',role:'Digital Focal',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohamad Fikri Hazim Bin Mohd Johan',role:'Civil Engineer',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Eddie Salu Jr',role:'Site Safety Supervisor',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Bryan Lee',role:'APM Engineer',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Zainuddin Zainal',role:'Skill Mechanic',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Rozaiman Bin Hasar',role:'Skill Mechanic',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Nazrinsah Bin Saidid',role:'Jr MATCO',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohd Fazil Bin Wazly',role:'Jr Warehouse',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohammad Azahari Bin Matzin',role:'Jr Warehouse',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Amirullizam Bin Amil',role:'Welder',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Bidiun Bin Ayun',role:'Skill Mechanic',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Fadzli Saiman',role:'Receiving Authority',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Herwandior Bin Herman',role:'Helper',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Reey Johney',role:'Welder',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Mohd Haiqal Irfan Bin Asman',role:'Fire Watcher',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Roger Bintang',role:'Pipe Fitter',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Alihanafiah Amil',role:'Pipe Fitter',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Asmadi Sarari',role:'Inspector Insulation',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Lawai Anak Mat',role:'Inspector Scaffolding',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Muhammad Nazri Bin Salleh',role:'Inspector Painting',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Asroy Bin Asmara',role:'Instrument Technician',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Alvin Bin Asih',role:'Workshop Supervisor',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Azizan Bin Jino',role:'Fire Watcher',basic:'valid',wah:'valid',fa:'valid',hazmat:'expiring',fire:'valid'},
  {name:'Juary Bin Kitingon',role:'Welder',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohd Faizal Bin Mustapa',role:'Site Coordinator',basic:'expiring',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohd Harun Bin Ibnu',role:'Pipe Fitter',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Mohd Kalid Al Walid John',role:'Technician',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Muhamad Yusri Bin Yussof',role:'Work Leader',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Rudy Roby @ Robin',role:'Helper',basic:'valid',wah:'valid',fa:'valid',hazmat:'valid',fire:'expiring'},
  {name:'Norman Bin Asun',role:'Site Safety Supervisor',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Loudy Bin Mohammad',role:'Jr Warehouse',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Riche Roby @ Robin',role:'Jr Warehouse',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Seah Yong Zen Sabastine',role:'Piping Engineer',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
  {name:'Musimar Bin Musin',role:'Pipe Fitter',basic:'valid',wah:'expiring',fa:'valid',hazmat:'valid',fire:'valid'},
];

const RISK_DATA = [
  {id:"HR-001",act:"Working at Height",        haz:"Fall from elevation",            l:2,s:5,level:"High",  status:"Active"},
  {id:"HR-002",act:"Chemical Handling",        haz:"Chemical splash or inhalation",  l:3,s:3,level:"Medium",status:"Active"},
  {id:"HR-003",act:"Forklift Operation",       haz:"Vehicle to pedestrian collision", l:2,s:5,level:"High",  status:"Active"},
  {id:"HR-004",act:"Electrical Maintenance",   haz:"Electrocution and arc flash",    l:2,s:5,level:"High",  status:"Active"},
  {id:"HR-005",act:"Manual Handling",          haz:"Musculoskeletal strain",         l:4,s:2,level:"Medium",status:"Active"},
  {id:"HR-006",act:"Confined Space Entry",     haz:"Oxygen deficiency and gas buildup",l:1,s:5,level:"Medium",status:"Active"},
  {id:"HR-007",act:"Noise Exposure",           haz:"Excessive noise above 85 dB",   l:4,s:3,level:"High",  status:"Active"},
];

// ─── PPE STOCK DATA ───────────────────────────────────────────
// usage[0..9] = Jan to Oct 2025 monthly consumption (company-wide baseline)
const PPE_ITEMS_LIST = [
  'Coverall','Disposable Coverall','Safety Helmet','Safety Gloves',
  'Safety Glasses','Mask','Safety Shoes','Ear Protection',
];
const PPE_STOCK_BASE = [
  {item:'Coverall',           unit:'pcs',  stock:951,  min:200, reorder:350, cost:130, recv:1429,used_total:478,  usage:[15,12,18,86,50,13,6,16,10,24]},
  {item:'Disposable Coverall',unit:'pcs',  stock:388,  min:80,  reorder:150, cost:25,  recv:388, used_total:0,    usage:[0,0,0,0,0,0,0,0,0,0]},
  {item:'Safety Helmet',      unit:'pcs',  stock:210,  min:60,  reorder:100, cost:31,  recv:334, used_total:124,  usage:[0,4,0,15,4,0,1,1,0,2]},
  {item:'Safety Gloves',      unit:'pairs',stock:1017, min:150, reorder:250, cost:16,  recv:1568,used_total:551,  usage:[0,0,0,0,0,0,0,0,0,0]},
  {item:'Safety Glasses',     unit:'pcs',  stock:52,   min:30,  reorder:50,  cost:12,  recv:296, used_total:244,  usage:[0,0,0,0,0,0,0,0,0,0]},
  {item:'Mask',               unit:'pcs',  stock:2066, min:300, reorder:500, cost:9,   recv:2319,used_total:253,  usage:[7,445,2,37,29,24,5,2,2,2]},
  {item:'Safety Shoes',       unit:'pairs',stock:58,   min:20,  reorder:35,  cost:160, recv:103, used_total:45,   usage:[0,0,0,0,0,0,0,0,0,0]},
  {item:'Ear Protection',     unit:'pcs',  stock:2550, min:200, reorder:400, cost:1,   recv:2550,used_total:0,    usage:[26,30,92,11,3,76,0,0,1,0]},
];
// Location scale factors — when a location filter is active, stock and usage
// are multiplied by the corresponding factor to simulate per-site allocation
const LOC_PPE_FACTOR = {
  "Labuan HQ":0.09,"KPOC Sabah":0.13,"PCASB Terengganu":0.12,
  "PCFKSB Kedah":0.08,"PCFSSB Sabah":0.10,"PCMSB Labuan":0.28,
  "PDB Sabah":0.08,"Sepangar Bay Sabah":0.12,
};

// PPE Issuance records — who received what, when, and in what condition now
// issuedDate stored as [year, month (1-based)] for easy duration math
// Reference date: Oct 2025 → [2025, 10]
const REF = [2025, 10];

const PPE_MONTHLY_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct'];
const PPE_MONTHLY_COSTS = [2344.6,5883,2373.2,8543.1,6153.3,1653.6,675,1703,1073.1,2484];

// Real PPE Issuance data — 1,015 unique person-item holdings (Oct 2025)
// Keys: n=name,r=role,l=loc,i=item,b=brand,s=size,d=issued,m=months,q=qty,u=unit,c=condition,k=remarks
const PPE_ISSUANCE_REAL = [
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Nomex',s:'L',d:'2024-02-06',m:20,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'S',d:'2024-02-09',m:20,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Faisal Bin Masdin',r:'Warehouse Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-01',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Laing Njau',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-03-18',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Rexly Pony',r:'Data Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-03-21',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Laing Njau',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-03-21',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rydell Nestor Rensen Wong',r:'Technical Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-03-21',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hayrie Bin Malsuri',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hayrie Bin Malsuri',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:'Already Returned'},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'9',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faizal Bin Mustapa',r:'Site Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-03-27',m:19,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-03-27',m:19,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-01',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-04-01',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Borhan Bin Harocke',r:'Instrument Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-04-02',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Supervisor',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-02',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Supervisor',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'Fire Watcher',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'Fire Watcher',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'Fire Watcher',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-02',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kalid Al Walid John',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-03',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kalid Al Walid John',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-03',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Riche Roby @ Robin',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-03',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Riche Roby @ Robin',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-03',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suhaimi Bin Salleh',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-03',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Suhaimi Bin Salleh',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-03',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Loudy Bin Mohammad',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-03',m:18,q:2,u:'Pcs',c:'Good',k:'Already Returned all coverall'},
  {n:'Loudy Bin Mohammad',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-03',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jessly Joshua Jasni',r:'Inspector Insulation',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:'Yellow Coverall'},
  {n:'Nul Ajen Bin Momoi',r:'Inspector Insulation',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:'Yellow Coverall'},
  {n:'Rolland Anak Idi',r:'Scaffolding Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:'Yellow Coverall'},
  {n:'Bryan Lee',r:'APM Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:'Yellow Coverall'},
  {n:'Syasya Kamilia',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:'Yellow Coverall'},
  {n:'Azman Bin Jaafar',r:'Instrument',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'41',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azman Bin Jaafar',r:'Instrument',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-08',m:18,q:2,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khairul Bin Jamal',r:'Instrument',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'43',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khairul Bin Jamal',r:'Instrument',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rozaiman Bin Hasar',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'42',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rozaiman Bin Hasar',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zainuddin Bin Zainal',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'42',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zainuddin Bin Zainal',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Jalil Bin Dandahul',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Azahari Bin Matzin',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ratno Bin Binsuy',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ratno Bin Binsuy',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'42',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ratno Bin Binsuy',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Razman Bin Asid',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razman Bin Asid',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'42',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Razman Bin Asid',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:2,u:'Pair',c:'Good',k:''},
  {n:'Razman Bin Asid',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Malsidin Bin Istiliman',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Malsidin Bin Istiliman',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'41',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Malsidin Bin Istiliman',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:2,u:'Pair',c:'Good',k:''},
  {n:'Abdul Saidin Bin Totoh',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Saidin Bin Totoh',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'41',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Saidin Bin Totoh',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:2,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Solehan Bin Borhan',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Solehan Bin Borhan',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'41',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Solehan Bin Borhan',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-04-08',m:18,q:2,u:'Pair',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Junidin Bin Atir',r:'Senior machinist',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Junidin Bin Atir',r:'Senior machinist',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'41',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Junidin Bin Atir',r:'Senior machinist',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kasi Anak Tungok',r:'Storekeeper',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kasi Anak Tungok',r:'Storekeeper',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'42',d:'2024-04-08',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Darwin Bin Hayan',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-15',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Darwin Bin Sulta',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-17',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Darwin Bin Sulta',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-17',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ibrahim Bin Tanjinul',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-17',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roney Bin Datu Bara',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-17',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roney Bin Datu Bara',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-17',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Roney Bin Datu Bara',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-17',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Ibrahim Bin Tanjinul',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-17',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibrahim Bin Tanjinul',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-04-17',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ibrahim Bin Tanjinul',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-17',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibrahim Bin Tanjinul',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-17',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-22',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kalid Al Walid John',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kalid Al Walid John',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Loudy Bin Mohammad',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Loudy Bin Mohammad',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suhaimi Bin Salleh',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suhaimi Bin Salleh',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Riche Roby @ Robin',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Riche Roby @ Robin',r:'Junior Warehouse',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-04-23',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Work Leader',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Work Leader',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-04-23',m:18,q:1,u:'Pair',c:'Good',k:''},
  {n:'Borhan Bin Harocke',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-04-25',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmadi Sarari',r:'Insulation Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-04-25',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Lawai Anak Mat',r:'Scaffold Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-25',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Julhasim Bin Jamali',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-04-26',m:18,q:2,u:'Pcs',c:'Fair',k:''},
  {n:'Budi Bin Abdullah',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-04-26',m:18,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Amier Nurhakeem Bin Madsom',r:'Project Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Nomex',s:'M',d:'2024-05-01',m:17,q:2,u:'Pcs',c:'Fair',k:''},
  {n:'Nastrin Bin Pawaki',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-03',m:17,q:1,u:'Pcs',c:'Fair',k:'Already Returned on 19/6/2024'},
  {n:'Mohd Faizal Bin Mustapa',r:'Site Supervisor',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-08',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Borhan Bin Harocke',r:'Instrument Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-05-08',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-05-08',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-05-08',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Rahim Bin Arifin',r:'Mechanical',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-05-09',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahim Bin Arifin',r:'Mechanical',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-09',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahim Bin Arifin',r:'Mechanical',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-09',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sarudin Bin Jiling',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-05-09',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sarudin Bin Jiling',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-05-09',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sarudin Bin Jiling',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-05-09',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Saruddin Bin Morsid',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-05-09',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Saruddin Bin Morsid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-09',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Saruddin Bin Morsid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-05-09',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Saruddin Bin Morsid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-05-09',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Saruddin Bin Morsid',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-05-09',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-10',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhd Nazri Bin Salleh',r:'Painter Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-05-10',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Welder',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'8',d:'2024-05-10',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Faizal Bin Mustapa',r:'Site Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-11',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-12',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Johnny Bin Kotinting',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-05-14',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Johnny Bin Kotinting',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-14',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Johnny Bin Kotinting',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-05-14',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Darwin Bin Sulta',r:'Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'-',d:'2024-05-15',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Aman Syah',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-05-15',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noor Azmil Bin Awang',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-05-16',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-16',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Armin Bin Mamik',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-05-20',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Armin Bin Mamik',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-20',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Armin Bin Mamik',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-20',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Armin Bin Mamik',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-05-20',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Putra Naquiddin',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-05-21',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Putra Naquiddin',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-05-21',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Haiman Bin Hajad',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-05-21',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd. Faizal Bin Laiman',r:'Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-21',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Haiman Bin Hajad',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-22',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norhalizah Binti Abdul Halik',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-05-24',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Putri Amera Binti Ahmerudin',r:'Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-24',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Yusuff',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-05-27',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Yusuff',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-27',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Yusuff',r:'Welder',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-27',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hairie Bin Malsuri',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-05-27',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hairie Bin Malsuri',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-27',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zaidi',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-27',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zaidi',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-27',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zaidi',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-27',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zaidil Bin Haidil',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-05-27',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Zaidil Bin Haidil',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-05-27',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Azizi Putera Aim Awang',r:'Mechanical',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-05-29',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azizi Putera Aim Awang',r:'Mechanical',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-05-29',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azizi Putera Aim Awang',r:'Mechanical',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-05-29',m:17,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Azizi Putera Aim Awang',r:'Mechanical',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-05-29',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azman Bin Edris',r:'Machinist',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-05-29',m:17,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Azman Bin Edris',r:'Machinist',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-05-29',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suhaile Bin Sahibul',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-05-29',m:17,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Md Mardi Eddysyam',r:'Machinist',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-04',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Md Mardi Eddysyam',r:'Machinist',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-04',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Md Mardi Eddysyam',r:'Machinist',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-04',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Dayang Shariffah Syaqilah Binti Duraman',r:'Document Controller',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-06-04',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jamally Bin Jalib',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-06-05',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Jamally Bin Jalib',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-05',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jamally Bin Jalib',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-05',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jamally Bin Jalib',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-05',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faiz Bin Halim',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-05',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Azmin Bin Jaafar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-05',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Al Basri Bin Kungkoy',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-05',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faiz Bin Halim',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-05',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-07',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz Bin Jamil Haris',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roney Bin Datu Bara',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Borhan Bin Harocke',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Darwin Bin Hayan',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marvin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-06-07',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ratno Bin Binsuy',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-08',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Faizal Bin Omar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Faizal Bin Omar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Faizal Bin Omar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Faizal Bin Omar',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Aldin Bin Alibiti',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Sh Al Wazir Bin Hassim',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Sh Al Wazir Bin Hassim',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sh Al Wazir Bin Hassim',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sh Al Wazir Bin Hassim',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sh Al Wazir Bin Hassim',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Habibi Bin Prising',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Razlan Bin Silang',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Safari Bin Amih',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Safari Bin Amih',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Safari Bin Amih',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Safari Bin Amih',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Maurice Kimlin',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Maurice Kimlin',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Maurice Kimlin',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Maurice Kimlin',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jasmin Bin Ame',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Jasmin Bin Ame',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jasmin Bin Ame',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jasmin Bin Ame',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Ridzuan Bin Abdul Razak',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-10',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Ridzuan Bin Abdul Razak',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hairi Bin Jaiman',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Hairi Bin Jaiman',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Habibi Bin Prising',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Habibi Bin Prising',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md Awis Bin Lagut',r:'Welder',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Md Awis Bin Lagut',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Safri Bin Amih',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Safri Bin Amih',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Safri Bin Amih',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-10',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Supersonic II',s:'-',d:'2024-06-10',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Safri Bin Amih',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-11',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Farish Izwan Bin Mohd Faizal',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-12',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Farish Izwan Bin Mohd Faizal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-12',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Farish Izwan Bin Mohd Faizal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-12',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Faizal',r:'Site Supervisor',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-12',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faizal Bin Mustapa',r:'Supervisor',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-12',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-13',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Ismail Bin Jual',r:'Driver',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-13',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-14',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Badruzaman Bin Ismail @ Mohammad',r:'JIT Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-06-14',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Badruzaman Bin Ismail @ Mohammad',r:'JIT Inspector',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Badruzaman Bin Ismail @ Mohammad',r:'JIT Inspector',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-14',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Badruzaman Bin Ismail @ Mohammad',r:'JIT Inspector',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Badruzaman Bin Ismail @ Mohammad',r:'JIT Inspector',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-06-14',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-06-14',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-14',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sajid Bin Sueldi',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-14',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Alvin Bin Asih',r:'Supervisor',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-06-14',m:16,q:1,u:'Box',c:'Good',k:'1 Box = 50 Pcs'},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-06-14',m:16,q:1,u:'Box',c:'Good',k:''},
  {n:'Dwayne Marshall Labangka',r:'Project Manager',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-06-14',m:16,q:1,u:'Box',c:'Good',k:''},
  {n:'Zuhaimi Bin Mohamad',r:'JIT Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-15',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zuhaimi Bin Mohamad',r:'JIT Supervisor',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-06-15',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zuhaimi Bin Mohamad',r:'JIT Supervisor',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-15',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zuhaimi Bin Mohamad',r:'JIT Supervisor',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-06-15',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zuhaimi Bin Mohamad',r:'JIT Supervisor',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-15',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Saniboy Bin Madlasah',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-16',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Saniboy Bin Madlasah',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-16',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ejira Binti Esai',r:'Fire Watcher',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-17',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ejira Binti Esai',r:'Fire Watcher',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-17',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ejira Binti Esai',r:'Fire Watcher',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-17',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Haiqal Irfan Bin Asman',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-17',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Haiqal Irfan Bin Asman',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-17',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Haiqal Irfan Bin Asman',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-17',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Agnes Anak Syvester Aji',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-18',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Agnes Anak Syvester Aji',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-18',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Agnes Anak Syvester Aji',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-18',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Agnes Anak Syvester Aji',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-18',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Razlan Bin Silang',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-18',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Razlan Bin Silang',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-18',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Razlan Bin Silang',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-18',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Razlan Bin Silang',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-06-18',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zulfah Adlina Binti Ismet Zulkarnaen Mendahiling',r:'Digital Focal For MTCE Exec',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-18',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zulfah Adlina Binti Ismet Zulkarnaen Mendahiling',r:'Digital Focal For MTCE Exec',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-18',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Faizal Bin Omar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-19',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al-Kaf Bin Aidal',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-06-19',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al-Kaf Bin Aidal',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-19',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al-Kaf Bin Aidal',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-19',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-19',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nasir Bin Senong',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-20',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Ismail Bin Abdul Saleem',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-06-21',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Zul Hazmi Bin Mohd Rosdi',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-22',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Zul Hazmi Bin Mohd Rosdi',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-22',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Nazri Bin Md Sukor',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-24',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Nazri Bin Md Sukor',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-24',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zainuddin Bin Zainal',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-06-24',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Khairul Affendy Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-25',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Khairul Affendy Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-25',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Khairul Affendy Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-25',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Nazrul Johraaim bin Khairul Akmal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Supersonic',s:'8',d:'2024-06-25',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Paulven Bin Benestian',r:'Electrician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Paulven Bin Benestian',r:'Electrician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Paulven Bin Benestian',r:'Electrician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-26',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Paulven Bin Benestian',r:'Electrician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Molsidi Bin Suluh',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Molsidi Bin Suluh',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Molsidi Bin Suluh',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-26',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jaidih Bin Molsidi',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jaidih Bin Molsidi',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-26',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jaidih Bin Molsidi',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-26',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Popoy Bin Dumamang',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-26',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md Awis Bin Lagut',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-26',m:16,q:2,u:'Pcs',c:'Good',k:'Returned on 21/11/2024'},
  {n:'Tan Han Yeong',r:'General Manager',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-06-27',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-06-27',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Roni',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-28',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Roni',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-28',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Roni',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-28',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Nazrul Johraaim bin Khairul Akmal',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-28',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Dg Rafizzah Binti Mat Salleh',r:'Fiterwatch',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-29',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Dg Rafizzah Binti Mat Salleh',r:'Fiterwatch',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-29',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Dg Rafizzah Binti Mat Salleh',r:'Fiterwatch',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-06-29',m:16,q:1,u:'Pair',c:'Good',k:''},
  {n:'Dg Rafizzah Binti Mat Salleh',r:'Fiterwatch',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-29',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Dg Rafizzah Binti Mat Salleh',r:'Fiterwatch',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-06-29',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibrahim Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-29',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juvita @ Jovita Binti Samad',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-06-30',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juvita @ Jovita Binti Samad',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-06-30',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juvita @ Jovita Binti Samad',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-06-30',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juvita @ Jovita Binti Samad',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-06-30',m:16,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Zul Hazmi Bin Mohd Rosdi',r:'Project Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-01',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Zul Hazmi Bin Mohd Rosdi',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azim Bin Mohd Ali',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-01',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azim Bin Mohd Ali',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azim Bin Mohd Ali',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Azim Bin Mohd Ali',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Datu Mohamadsah',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Elwan Bin Madkauwasa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Elwan Bin Madkauwasa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Elwan Bin Madkauwasa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mhd Saiful Adik Bin Latif',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-07-01',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mhd Saiful Adik Bin Latif',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mhd Saiful Adik Bin Latif',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mhd Saiful Adik Bin Latif',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahman Bin Ismael',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-07-01',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahman Bin Ismael',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahman Bin Ismael',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Rahman Bin Ismael',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al-Adsmir Bin Indanan',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-01',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Al-Adsmir Bin Indanan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al-Adsmir Bin Indanan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al-Adsmir Bin Indanan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Fa\'iq Bin Jusnih',r:'Project Engineer',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Haiman Bin Hajad',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-01',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Zul Hazmi Bin Mohd Rosdi',r:'Project Engineer',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-07-01',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Insan Bin Akbal',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-02',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Insan Bin Akbal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-02',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Insan Bin Akbal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-02',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Insan Bin Akbal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-02',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammed Danial Imran Bin Mohammed Syawalendra',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-07-02',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nuryati Binti Jahari',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-02',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-02',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nuryati Binti Jahari',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-02',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Riduan Bin Salid',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-03',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Riduan Bin Salid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-03',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Riduan Bin Salid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-03',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Laing Njau',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-03',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alvin Laing Njau',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-03',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Elwan Bin Madkauwasa',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-07-04',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-07-05',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-05',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-05',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-05',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2024-07-05',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khairul Bin Jamal',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-04-08',m:18,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-07-05',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Catherine Besar',r:'Fire Watcher',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-09',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-07-09',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-07-09',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Suhailin Bin Siman',r:'Project Engineer',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-07-09',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Suhailin Bin Siman',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-07-09',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ibnu Hafiz Bin Mohd Kula',r:'Supervisor',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-07-09',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibnu Hafiz Bin Mohd Kula',r:'Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-07-09',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Firdaus Bin Roslan',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-11',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Firdaus Bin Roslan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-11',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Lew Wei Hong',r:'NDT Inspection',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-15',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Haydul Bin Jallam',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-15',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Roni',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-15',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Syahmi Bin Ali',r:'Admin HSE',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-16',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Syahmi Bin Ali',r:'Admin HSE',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-16',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Syahmi Bin Ali',r:'Admin HSE',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-16',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Syahmi Bin Ali',r:'Admin HSE',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-16',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-16',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-07-16',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamed Kliang Krai Yin Lai',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-07-18',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohamed Kliang Krai Yin Lai',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'-',d:'2024-07-18',m:15,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamed Kliang Krai Yin Lai',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-07-18',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamed Kliang Krai Yin Lai',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-07-18',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Nazren Bin Jhamar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-25',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nizal Bin Ibrahim',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-25',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Prome Bin Inulbin @ Inulbih',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-07-25',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Noorman Bin Othman',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXXL',d:'2024-07-26',m:15,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Noorman Bin Othman',r:'General Worker',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2024-07-26',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Norman Bin Mohd Azah',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-07-29',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sajid Bin Sueldi',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-07-30',m:15,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmin bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-08-01',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al Muzib Bin Mellicino',r:'Mechanical',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-08-01',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Popoy Bin Dumamang',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-08-02',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Syafiq',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-08-03',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Anit Ab B. Puyong',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-08-05',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Adam Asrasy Bin Noor Asyiddin',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-08-06',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Shafiee Bin Sanusi',r:'Machinist',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-08-06',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Junidin Bin Atir',r:'Fire watch',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-08-07',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Fadzli Bin Saiman @ Suhaini',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-08-07',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-08-08',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Herman bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-08-08',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zainuddin Bin Zainal',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-08-12',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Samad Bin Mohd Azah',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-08-12',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-08-12',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Borhan Bin Harocke',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-08-12',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azmal Bin Salam',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-08-13',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Bidiun bin Ayun',r:'Painter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-08-14',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Funta',s:'-',d:'2024-08-15',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Funta',s:'-',d:'2024-08-15',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Sharif bin Abdul',r:'Instrument Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-08-16',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hellydeh Johnny',r:'Storekeeper',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-08-19',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hellydeh Johnny',r:'Storekeeper',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-19',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Herwandior Bin Herman',r:'Storekeeper',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-08-19',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hellydeh Johnny',r:'Storekeeper',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2024-08-19',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Ferdaus Bin Kadil',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-08-20',m:14,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shafwan Bin Zulkiplee',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-08-20',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Instrument',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-08-22',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Reey Johney',r:'Storekeeper',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-08-22',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Work Leader',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-28',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-28',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-28',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'Fire Watcher',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-28',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-08-28',m:14,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nazrinsah Bin Saidid',r:'Storekeeper',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-08-30',m:14,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Bidiun bin Ayun',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'-',d:'2024-09-02',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khairul bin Jamal',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-09-02',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ivan Shahrunizral Akhmal Bin Harun',r:'Storekeeper',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-09-02',m:13,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Fadzli Bin Saiman @ Suhaini',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-09-04',m:13,q:2,u:'Pcs',c:'Good',k:''},
  {n:'M.Faiz Bin Halim',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-07',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sany boy Bin Madlasah',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-07',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul khamil',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-07',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zaidil Bin Halok',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-07',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Sarih Bin Mohd Azah',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-09-09',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Darwin Bin Sulta',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-09-09',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Roney Bin Datu Bara',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-09-09',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Darwin Bin Hayan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-09',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Darwin Bin Hayan',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-09-09',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Zaidil Bin Haidil',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-09',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Sharif Bin Abdul',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-09-09',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd. Erwin Bin Mohd Ussdek',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXXL',d:'2024-09-10',m:13,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd. Erwin Bin Mohd Ussdek',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-10',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd. Erwin Bin Mohd Ussdek',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-09-10',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd. Erwin Bin Mohd Ussdek',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-09-10',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Solehan bin Borhan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khairul bin Jamal',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-11',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Erwin Rawing',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Herman Bin Yusof',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Noorfarrahamy Ezzafaizzal Bin Mohammad',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Hafiz Anas Bin Azri',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nazarudin Bin Salliman',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-11',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nuryati Binti Jahari',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-09-19',m:13,q:2,u:'Box',c:'Good',k:'1 Box = 50 Pcs'},
  {n:'Haydul Bin Jallam',r:'Painter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-09-24',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-09-25',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hendry Damit',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2024-09-27',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ibrahin Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-09-29',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibrahin Bin Safar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-29',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Aiman Shah Bin Lisa',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-09-29',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Aiman Shah Bin Lisa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-29',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Aiman Shah Bin Lisa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-09-29',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Aiman Shah Bin Lisa',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2024-09-29',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rina bin Musthapa',r:'Work Leader',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-09-30',m:13,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Rina bin Musthapa',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-09-30',m:13,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rina bin Musthapa',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-09-30',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Azman Bin Taib',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-09-30',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2024-09-30',m:13,q:1,u:'Pair',c:'Good',k:''},
  {n:'Roger Bintang',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-10-02',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roger Bintang',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'7',d:'2024-10-02',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Reey Johney',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-02',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Fitter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-10-02',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Riche Roby @ Robin',r:'Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'10',d:'2024-10-03',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'7',d:'2024-10-07',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abidin bin Mubin',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marran bin Sahibul',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marran bin Sahibul',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Marran bin Sahibul',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'High Impact Glove',s:'-',d:'2024-10-07',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Marran bin Sahibul',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Al-Shahdie Bin Mohd Salleh',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-07',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Nazrul Johraaim bin Khairul Akmal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Houston',s:'M',d:'2024-06-28',m:16,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shah Faizal Jay Bin Randy',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-10-08',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Relian Bin Mohd Raney',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-08',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kalid Al Walid John',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'9',d:'2024-10-08',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Junidin atir',r:'Fire Watcher',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'-',d:'2024-10-11',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azman Bin Edris',r:'Machinist',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-10-12',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Razali Bin Binhaldun',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-10-14',m:12,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'6',d:'2024-10-14',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al Kaf Bin Aidal',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-14',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al Kaf Bin Aidal',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-10-14',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'3M',s:'-',d:'2024-10-14',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Saidin Bin Totoh',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2024-10-16',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Malsidin Bin Istiliman',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2024-10-16',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rozaiman Bin Hasar',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-10-17',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roger Bintang',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-10-18',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mukrabillah Bin Muktasil',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-10-18',m:12,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Haiqal Irfan Bin Asman',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-10-18',m:12,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-10-18',m:12,q:1,u:'Box',c:'Good',k:'1 Box = 50 Pcs'},
  {n:'Razali Bin Binhaldun',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2024-10-22',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-03-27',m:19,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-10-24',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Aziz Bin Alih',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-10-28',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'10',d:'2024-10-28',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Hanafi Bin Ummar',r:'Mechnical Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-10-29',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razdlan Bin Asid',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-10-29',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razdlan Bin Asid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-10-29',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razdlan Bin Asid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-10-29',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Razdlan Bin Asid',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-10-29',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Jasrin bin Khalil',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-10-30',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2024-10-30',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhamat suardi bin mat johar',r:'Inspector',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-10-30',m:12,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nathashia Dareus',r:'Document Controller',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'7',d:'2024-10-30',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bryan Lee',r:'Field Service Engineer',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'7',d:'2024-10-30',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2024-10-30',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Tan Han Yeong',r:'General Manager',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXXL',d:'2024-10-31',m:12,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shahrul Rizal Bin Cire',r:'Scaffolder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-11-04',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shahrul Rizal Bin Cire',r:'Scaffolder',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-11-04',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shahrul Rizal Bin Cire',r:'Scaffolder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-11-04',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Syasya Kamilia Zainuddin',r:'Electrical Engineer',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2024-11-04',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Herwandior Bin Herman',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-05',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Ruzilan Bin Roslan',r:'Mechanist',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-06',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-10-18',m:12,q:12,u:'Pcs',c:'Good',k:''},
  {n:'Nuryati Binti Jahari',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-11-06',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Clif Austin Daniel',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2024-11-08',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Solehan Bin Borhan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2024-11-08',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md awis bin lagut',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2024-11-11',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Mask',b:'M3 (Dosh Approved)',s:'-',d:'2024-11-11',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-11-11',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Khamil Bin Sangkulah',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-13',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahim Bin Ibrahim',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2024-11-14',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muktabillah Bin Muktasil',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muktabillah Bin Muktasil',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2024-11-18',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Khamil bin Sangkulah',r:'Welder',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2024-11-18',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ibnu Hafiz Bin Mohd Kula',r:'Supervisor',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Haimie Bin Mousarapa',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Poor',k:''},
  {n:'Suhaimi Amir',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-20',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suhaimi Amir',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2024-11-20',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md awis bin lagut',r:'Welder',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-11-21',m:11,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Kula Bin Mansoor',r:'Mechanical Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-11-25',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Al-Shahdie Bin Mohd Salleh',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Proguard',s:'-',d:'2024-11-25',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Borhan Bin Harockie',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Honeywell King\'s',s:'-',d:'2024-11-25',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suhaile Bin Sahibul',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2024-11-25',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Solehan Bin Borhan',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2024-11-25',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Alias Murhan Korohama',r:'Driver',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-11-27',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Zainudin Bin Yusof',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-11-27',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roger bintang',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Glotool',s:'9',d:'2024-11-28',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Richie Roby @ Robin',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'XL',d:'2024-11-29',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abu Bakar Bin Lemudin',r:'Civil Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2024-11-29',m:11,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Azman Bin Jaafar',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-11-29',m:11,q:1,u:'Pcs',c:'Poor',k:''},
  {n:'Nuryati Binti Jahari',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Disposable Coverall',b:'M-Safe',s:'XL',d:'2024-09-23',m:13,q:15,u:'Pcs',c:'Good',k:''},
  {n:'Stanley Ponimbang',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-12-02',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Stanley Ponimbang',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'XL',d:'2024-12-02',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Asri Bin Matarais',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-12-02',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Asri Bin Matarais',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'No Brand',s:'-',d:'2024-12-02',m:10,q:1,u:'Set',c:'Good',k:''},
  {n:'Mohd Faiz Bin Halim',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-12-03',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mad Salleh Bin Zulkiple',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-12-03',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Shafwan Bin Zulkiplee',r:'Instrument Fitter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-12-03',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Fa\'iq Bin Jusnih',r:'Project Engineer',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-12-03',m:10,q:6,u:'Pcs',c:'Good',k:''},
  {n:'Asmon Sumon',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azwan',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nadzmi Bin Junaidi',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XXL',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmon Sumon',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'XL',d:'2024-12-04',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nadzmi Bin Junaidi',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Honeywell King\'s',s:'-',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azwan',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'XL',d:'2024-12-04',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Disposable Coverall',b:'M-Safe',s:'XL',d:'2024-09-18',m:13,q:5,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Shafiee Bin Sanusi',r:'Senior machinist',l:'PCMSB Labuan',i:'Safety Glasses',b:'Glotool',s:'9',d:'2024-12-06',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Pion Bin Asuad',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Dupont',s:'XL',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Najib Bin Lagut',r:'Fitter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rexly Pony',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Honeywell King\'s',s:'-',d:'2024-12-10',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Suharto Bin Ratno',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2024-12-12',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2024-12-12',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'Nil',d:'2024-10-14',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Faizal Bin Mustapa',r:'Site Supervisor',l:'PCMSB Labuan',i:'Ear Protection',b:'Supersonic II',s:'-',d:'2024-12-12',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Borhan Bin Harockie',r:'Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'10',d:'2024-12-13',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azroy Bin Sitalu',r:'General Worker',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'10',d:'2024-12-16',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Welder',l:'PCMSB Labuan',i:'Safety Glasses',b:'3M',s:'-',d:'2024-12-16',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Reey Johney',r:'welder',l:'PCMSB Labuan',i:'Safety Glasses',b:'3M',s:'-',d:'2024-12-16',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Welder',l:'PCMSB Labuan',i:'Mask',b:'M3',s:'M',d:'2024-12-16',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azmi Bin Ummar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-12-17',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Painter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2024-12-18',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Noor Azmil Bin Awang',r:'workleader',l:'PCMSB Labuan',i:'Safety Gloves',b:'Honeywell King\'s',s:'-',d:'2024-12-20',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Imran bin Bining',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2024-12-23',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Amirulizam Bin Amil',r:'Welder',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-12-23',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al-Muzib Bin Mellincio',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-12-26',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Mohamadsah',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2024-12-26',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2024-12-30',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md Awis Bin Lagut',r:'Welder',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2024-12-30',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Shamsudin Bin Nasir',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2024-12-31',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Syahizuaf Hayqal Bin Fauzih',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-01-03',m:9,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Fadly bin Latif',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-01-03',m:9,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Bairujjaman Jul',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-01-03',m:9,q:2,u:'Pcs',c:'Good',k:'Used Coverall'},
  {n:'Mohd Sufri',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-01-03',m:9,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Sufri',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-01-03',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bairujjaman Jul',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-01-03',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Syahizuaf Hayqal Bin Fauzih',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-01-03',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rexly Pony',r:'Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-01-08',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Faizal Bin Jamil',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'XL',d:'2025-01-10',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-01-13',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Loudy Bin Mohammad',r:'Technician',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-01-13',m:9,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aizat Izzan Bin Abidin',r:'Rotating Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-01-13',m:9,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Darwin Bin Sulta',r:'Technician',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-01-20',m:9,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ramli Kasman',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-01-31',m:9,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Frincky Bin Baris',r:'Driver',l:'PCFSSB Sabah',i:'Coverall',b:'Houston',s:'S',d:'2025-02-03',m:8,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Frincky Bin Baris',r:'Driver',l:'PCFSSB Sabah',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-02-03',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Frincky Bin Baris',r:'Driver',l:'PCFSSB Sabah',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2025-02-03',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Frincky Bin Baris',r:'Driver',l:'PCFSSB Sabah',i:'Safety Shoes',b:'Hercules',s:'7',d:'2025-02-03',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Frincky Bin Baris',r:'Driver',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-02-03',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Alihanafia Bin Amil',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-02-10',m:8,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Alihanafia Bin Amil',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-02-10',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Reey Johney',r:'welder',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'Nil',d:'2024-12-16',m:10,q:1,u:'Pair',c:'Good',k:''},
  {n:'Yip Chee Yang',r:'Project Engineer (Vendor)',l:'Sepangar Bay Sabah',i:'Coverall',b:'Houston',s:'M',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Yip Chee Yang',r:'Project Engineer (Vendor)',l:'Sepangar Bay Sabah',i:'Ear Protection',b:'Progurard',s:'-',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Dwayne Marshall Labangka',r:'Project Manager',l:'PCMSB Labuan',i:'Ear Protection',b:'Proguard',s:'-',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Fadzli Bin Saiman @ Suhaini',r:'Work Leader',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-02-11',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bidiun bin Ayun',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Md Awis Bin Lagut',r:'Welder',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-02-12',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Syahizuaf Hayqal Bin Fauzih',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Proguard',s:'-',d:'2025-02-17',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Yusri Bin Yussof',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Glotool',s:'9',d:'2025-02-17',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azroy Sitalu',r:'Painter',l:'PCMSB Labuan',i:'Ear Protection',b:'Glotool',s:'9',d:'2025-02-17',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bidiun bin Ayun',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'9',d:'2025-02-21',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Alihanafia Bin Amil',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'9',d:'2025-02-21',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Huzaifah Low Bin Abdullah',r:'Site Safety Supervisor',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2025-02-24',m:8,q:1,u:'Box',c:'Good',k:'1 Box = 50 Pcs'},
  {n:'Izzuddin Bin Mohamad',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-02-25',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Sufri',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Honeywell',s:'-',d:'2025-02-26',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Khairul Bin Jamal',r:'Instrument',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jamally Bin Jalib',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'9',d:'2025-03-03',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bairujjaman Jul',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Abdul Mudin Bin Totoh',r:'Rotating Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Asri Bin Matarais',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Said Nursi Jul',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aizat Izzan Bin Abidin',r:'Rotating Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Norman Bin Mohd Azah',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Abdul Sahid Bin Khalid',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Shamsudin bin Nasir',r:'Technical Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Stanley Ponimbang',r:'Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'9',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Shamsudin Bin Nasir',r:'Technical Technician',l:'PCMSB Labuan',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-03',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azman Bin Jaafar',r:'Instrument',l:'PCMSB Labuan',i:'Ear Protection',b:'Worksafe',s:'9',d:'2025-03-03',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Shafiee Bin Sanusi',r:'Senior machinist',l:'PCMSB Labuan',i:'Ear Protection',b:'Honeywell',s:'-',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azman Bin Edris',r:'Machinist',l:'PCMSB Labuan',i:'Ear Protection',b:'Honeywell',s:'-',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'Honeywell',s:'-',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azmi Bin Ummar',r:'General Worker',l:'PCMSB Labuan',i:'Ear Protection',b:'Honeywell',s:'-',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azmi Bin Ummar',r:'General Worker',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-03-07',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hafiz',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Izam Bin Idris',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azlin Matnor',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hamzah AK Mabong',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ferizal Dollah',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Ear Protection',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'9',d:'2025-03-12',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Harun Bin Ibnu',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'Glotool',s:'9',d:'2025-03-20',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Ridzuan Bin Abdul Razak',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Samad Bin Mohd Azah',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Imran Bin Bining',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-03-25',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Fadzli Bin Saiman @ Suhaini',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-03-25',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azfiqrul Dexter',r:'Rotating Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-04-02',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Azfiqrul Dexter',r:'Rotating Engineer',l:'PCMSB Labuan',i:'Safety Helmet',b:'MSA',s:'-',d:'2025-04-02',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sulkiflin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-04',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Awis Bin Lagut',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Razali Bin Senama',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Hanafi Bin Ummar',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sharuddin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suhaimi',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Kamarudin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Kamarudin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-07',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Datu Mohamadsah',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-07',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sulkiflin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-07',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Sulkiflin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-07',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sulkiflin',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Asmin bin Mandja',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'9',d:'2025-04-07',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Isaac Bernard Funk',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-04-09',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Isaac Bernard Funk',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-09',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Isaac Bernard Funk',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-09',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Isaac Bernard Funk',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'9',d:'2025-04-09',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Seah Yong Zen Sabstine',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-10',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Yusri bin Yusof',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-04-11',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2025-04-11',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'Technician',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2025-04-11',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Suhaimi Amir',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-11',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ivan John Anthony Kissi',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-16',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ivan John Anthony Kissi',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-16',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Hanafi Bin Ummar',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Aziz Bin Alih',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Husney Bin Wa Maja',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Yusrizar Bin Asmijar',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Almindra Bin Sabri',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sani Bin Saleh',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Andu Bin Ibno',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Haimi Bin Murpie',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Juvita @ Jovita Binti Samadi',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-16',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md awis Bin Lagut',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-16',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Izzuddin Bin Mohd',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-04-16',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noofarrahamy Ezzafaizzal Bin Mohammad',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-04-16',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Fadzmie Bin Mamik',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-04-18',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Amin Bin Amri',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-04-18',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abd Gaffar Bin Abd Razi',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-04-18',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhamad Shah Fitri Roslan',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-04-21',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhamad Shah Fitri Roslan',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-21',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhamad Shah Fitri Roslan',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-21',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Zikriezal Bin Sapar',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Zikriezal Bin Sapar',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Zikriezal Bin Sapar',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-04-22',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Zikriezal Bin Sapar',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sukarni Binti Ahmat',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Sukarni Binti Ahmat',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sukarni Binti Ahmat',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-22',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norizzati Farlyn BInti Baharin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'2XL',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Nor Bin Baharuddin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Nor Bin Baharuddin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mhd Saplin Bin Naim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mhd Saplin Bin Naim',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azeem Danial Bin Salim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'3XL',d:'2025-04-22',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azeem Danial Bin Salim',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Azeem Danial Bin Salim',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sukarni Binti Ahmat',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Yasir Bin Jakil',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Yasir Bin Jakil',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Alphatec Solvex',s:'L',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Fa\'iq Bin Jusnih',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Alphatec Solvex',s:'L',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azmi Bin Ummar',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-22',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'helwan',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Alphatec Solvex',s:'L',d:'2025-04-23',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Rahim Bin Ibrahim',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sao Lip Zhou',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-23',m:6,q:1,u:'Box',c:'Good',k:'1 Box = 20 pcs'},
  {n:'Dwayne Marshall Labangka',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-23',m:6,q:1,u:'Pcs',c:'Good',k:'For project Manpower'},
  {n:'Norfazirah Binti Abd Rajak',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-04-23',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Norfazirah Binti Abd Rajak',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norfazirah Binti Abd Rajak',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-23',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Norfazirah Binti Abd Rajak',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norfazirah Binti Said',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-04-23',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Norfazirah Binti Said',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norfazirah Binti Said',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-23',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Norfazirah Binti Said',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Andy bin Ibno',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Andy bin Ibno',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-23',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Andy bin Ibno',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-23',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Dwayne Marshal Labangka',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-23',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faiz Bin Halim',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-24',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Hanafi Bin Ummar',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-24',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nurizati',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-24',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Faiz Halim',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-24',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Md awis Bin Lagut',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-04-24',m:6,q:1,u:'Box',c:'Good',k:'1 box ='},
  {n:'Fadzmie Bin Mamik',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-04-24',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Fadzmie Bin Mamik',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-24',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Fadzmie Bin Mamik',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-24',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Farish Izwan Bin Mohd Faizal',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-24',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Luqmanul Hakim Bin Mohammad Saipol',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-24',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Luqmanul Hakim Bin Mohammad Saipol',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safety Jogger',s:'-',d:'2025-04-24',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Luqmanul Hakim Bin Mohammad Saipol',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-24',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Luqmanul Hakim Bin Mohammad Saipol',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-24',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Khamil Bin Sangkulah',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-04-26',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aydeed Bin Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-04-26',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Aydeed Bin Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-04-26',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aydeed Bin Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-26',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aydeed Bin Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-26',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Aydeed Bin Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-04-26',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Stanley Ponimbang',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-26',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Raihan Bin Badul',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-26',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Raihan Bin Badul',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-26',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Samad Bin Mohd Azah',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-04-26',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Clif Austin danial',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-04-28',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Md awis Bin Lagut',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-04-29',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Firsaus Bin Roslan',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-04-29',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Firsaus Bin Roslan',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-29',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Firsaus Bin Roslan',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-29',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rizman Khuzaimie Bin Abdul Rahim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-04-29',m:6,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Rizman Khuzaimie Bin Abdul Rahim',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-04-29',m:6,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rizman Khuzaimie Bin Abdul Rahim',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-04-29',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin Lohaji',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-04-29',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Richie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-04-29',m:6,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sharif Mohammad Nassal Bin Sh Sabdan',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-01',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Al Samer Bin Aladin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-05-01',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Ridswan Bin Yasser',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-05-01',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Nazdwei bin Hairasam',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-01',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azlan bin  Musar',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-01',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Project Manpower',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-05-02',m:5,q:1,u:'Box',c:'Good',k:'1 Box = 25 pcs'},
  {n:'Sakur Bin Ismail Din',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-05-02',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sakur Bin Ismail Din',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-03',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sakur Bin Ismail Din',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-05-03',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Mohd Hamiddin Goldzain @ Datu Goldzain',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-05-03',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Datu Mohd Hamiddin Goldzain @ Datu Goldzain',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-03',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Datu Mohd Hamiddin Goldzain @ Datu Goldzain',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-03',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jamzari Akmal Bin Jammartin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-05-03',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jamzari Akmal Bin Jammartin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-03',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Jamzari Akmal Bin Jammartin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-03',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Husney Bin Wa Maja',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-10',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Haireywanddy Bin Taimah',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-10',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Fadzli Bin A.Zhari',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-10',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Plant 2',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-05-13',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Plant 2',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-05-13',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Asri Bin Matarais',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'7',d:'2025-05-16',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Fatmah Binti Madsana',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-05-16',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Fatmah Binti Madsana',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-05-16',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Fairus Bin Julbin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-16',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Ali',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-16',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mhd Saplin Bin Naim',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'8',d:'2025-05-16',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Aman Syah',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-17',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Izzuddin Bin Mohd',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-17',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Norman Bin Mohd Azah',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Al Rashid Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-19',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Al Rashid Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-19',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al Rashid Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-05-19',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Joseph Bin Abdul Basil',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-19',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Haziq Ikhwan Bin Roslee',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-19',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Haziq Ikhwan Bin Roslee',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-19',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Haziq Ikhwan Bin Roslee',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-05-19',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Plan 1',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-05-20',m:5,q:6,u:'Pair',c:'Good',k:'For Team Rota'},
  {n:'Plan 1',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-05-20',m:5,q:1,u:'Box',c:'Good',k:'1 box = 25 Pcs'},
  {n:'Rudie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-05-20',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Rudie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-05-20',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rudie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-05-20',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rudie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'9',d:'2025-05-20',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Rudie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-05-20',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Al Rashid Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-20',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bidiun bin Ayun',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-05-20',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Qayyum Hariz',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XS',d:'2025-05-20',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Plant 2',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-21',m:5,q:4,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Aizat Izzan Bin Abidin',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Naufirkhan Bin Abd Napih',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-05-22',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Naufirkhan Bin Abd Napih',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-22',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Naufirkhan Bin Abd Napih',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-05-22',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Naufirkhan Bin Abd Napih',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Hercules',s:'8',d:'2025-05-22',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Boniface Budon Anak Singga',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-24',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Al-Basri Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-24',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Syahizuaf Hayqal Bin Fauzih',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-02-17',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Abri Bin Mohd Salleh',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-24',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Sahid Bin Khalid',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Haziq Ikhwan Bin Roslee',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-24',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sharif Mohammad Sherkhan Bin Al Nasir',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-24',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sharip Rizuan Bin Mohammad',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mad Salleh Bin Zulkiplie',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Datu Abdul Hamid Bin Datu Abdulla',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Fairus Bin Julbin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd haiqal Irfan Bin Asman',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Andy Bin Ibno',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'7',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohamad Hafiz Bin Abdullah',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2025-05-29',m:5,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Hafiz Bin Abdullah',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-05-29',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jasman bin Ame',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-05-30',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Hayrul Syah Nizam',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-05-30',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jimar Bin Jul',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-05-31',m:5,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jimar Bin Jul',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-05-31',m:5,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Bairujjaman Bin Jul',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-06-02',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Khalid Al Walid John',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-06-02',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Sharif Md Rahmat Bin Wahid',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'M',d:'2025-06-02',m:4,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azwan Bin Jemmi',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'3XL',d:'2025-06-03',m:4,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Yaisr Bin Jakil',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-06-04',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Shahrizan Bin Idjan',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'3XL',d:'2025-06-04',m:4,q:1,u:'Pcs',c:'Good',k:''},
  {n:'hHerwanddy Bin Taimah',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-06-06',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Jaidah Bin Molsidi',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-06-06',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Rahim Bin Ibraim',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2025-06-10',m:4,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Fairus Bin Julbin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-06-17',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Saiful Bin Kasim',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-06-17',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Nor Haznyfadziella Binti Hasneh',r:'Procurement',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-06-18',m:4,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Plant 1',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-06-20',m:4,q:1,u:'Box',c:'Good',k:'1 Box = 50 Pcs'},
  {n:'Plant 1',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2025-06-20',m:4,q:30,u:'Pair',c:'Good',k:''},
  {n:'Plant 1',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'-',d:'2025-06-20',m:4,q:10,u:'Pair',c:'Good',k:''},
  {n:'Plant 2',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'BDS',s:'-',d:'2025-06-20',m:4,q:21,u:'Pair',c:'Good',k:''},
  {n:'Reey Johny',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-06-23',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Reey Johny',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-06-23',m:4,q:1,u:'Pair',c:'Good',k:''},
  {n:'Seah Yong Zen Sabastine',r:'Mechanical Engineer',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-06-26',m:4,q:2,u:'Pcs',c:'Good',k:''},
  {n:'SAMUR',r:'nan',l:'PCFSSB Sabah',i:'Ear Protection',b:'Proguard',s:'-',d:'2025-06-26',m:4,q:13,u:'Pcs',c:'Good',k:'Standby For SAMUR'},
  {n:'SAMUR',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Ironclad Kongs',s:'L',d:'2025-06-26',m:4,q:10,u:'Pair',c:'Good',k:'Standby For SAMUR'},
  {n:'SAMUR',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-06-26',m:4,q:60,u:'Pcs',c:'Good',k:'Standby For SAMUR'},
  {n:'SAMUR',r:'nan',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'-',d:'2025-06-26',m:4,q:3,u:'Box',c:'Good',k:'150 Pcs (Standby For SAMUR)'},
  {n:'Mohd Al Shahdie bin Mohd Salleh',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-07-01',m:3,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Aizat Izzan bin Abidin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-07-01',m:3,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Aizat Izzan bin Abidin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-07-01',m:3,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohammad Harun Bin Ibnu',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'L',d:'2025-07-11',m:3,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Shafwan Bin Zulkiplee',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'9',d:'2025-07-16',m:3,q:1,u:'Pair',c:'Good',k:''},
  {n:'Said Nursi Jul',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Riezlan Bin Hazis',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-07-29',m:3,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Riezlan Bin Hazis',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-07-29',m:3,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Riezlan Bin Hazis',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-07-29',m:3,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Riezlan Bin Hazis',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-07-29',m:3,q:1,u:'Pcs',c:'Good',k:'1 Box = 20 pcs'},
  {n:'Mohd Razlan Bin Silang',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'8',d:'2025-08-06',m:2,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd affin bin mohd salleh',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-08-18',m:2,q:1,u:'Pcs',c:'Good',k:'Used Coverall'},
  {n:'Mohd affin bin mohd salleh',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-08-18',m:2,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd abri bin mohd salleh',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-08-18',m:2,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Mohd abri bin mohd salleh',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-08-18',m:2,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Al Shahdie bin Mohd Salleh',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-08-18',m:2,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd khalid al walid',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-08-21',m:2,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd khalid al walid',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'7',d:'2025-08-21',m:2,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd haiqal Irfan Bin Asman',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-09-08',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Hafiz',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-09-08',m:1,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Mudin Bin Totoh',r:'Rotating Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Shamsudin Bin Nasir',r:'Technical Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-03',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azizan Bin Jino',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-09-08',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Raiyan Bin Yunus',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-09-09',m:1,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Raiyan Bin Yunus',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-09-09',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Raiyan Bin Yunus',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'M',d:'2025-09-09',m:1,q:1,u:'Pair',c:'Good',k:''},
  {n:'Raiyan Bin Yunus',r:'nan',l:'PCMSB Labuan',i:'Ear Protection',b:'3M',s:'-',d:'2025-09-09',m:1,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bairujjaman Bin Jul',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-09-22',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Julhasim Bin Jamali',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-09-22',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Herwandior bin Herman',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-09-25',m:1,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Plant 2',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2025-06-15',m:4,q:50,u:'Pcs',c:'Good',k:''},
  {n:'J. Nasir Bin Atir',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-10-01',m:0,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Kamran Bin Sabdullah',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-10-01',m:0,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Yusri Bin Yussof',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-10-01',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Said Nursi Jul',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Plant 1',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell King\'s',s:'-',d:'2025-06-15',m:4,q:50,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Shazwan Fikti B Abdul Karim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-10-13',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Shaofuddin Bin Asim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-10-13',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Donny Bin Kimhock',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-10-13',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Richie Roby @ Robin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-10-14',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Daniel Azeem Bin Salim',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-10-15',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Amirullizam Bin Amil',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-10-17',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Najwa Yassmin Bin Mohd Yassin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'S',d:'2025-10-21',m:0,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Syasya Karmila Binti Zainuddin',r:'nan',l:'PCMSB Labuan',i:'Safety Shoes',b:'Liger',s:'9',d:'2025-10-22',m:0,q:1,u:'Pair',c:'Good',k:''},
  {n:'Syasya Karmila Binti Zainuddin',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-10-22',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Maizatul Mazni Binti Suhaimi',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-10-22',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rashid Bin Kungkoy',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-10-24',m:0,q:1,u:'Pair',c:'Good',k:''},
  {n:'Kamaruddin Bin Lohaji',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-10-24',m:0,q:1,u:'Pair',c:'Good',k:''},
  {n:'Faisal Bin Masdin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-10-24',m:0,q:1,u:'Pair',c:'Good',k:''},
  {n:'Shahruddin',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Nietz',s:'-',d:'2025-10-24',m:0,q:1,u:'Pair',c:'Good',k:''},
  {n:'Bairujjaman Bin Jul',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-10-24',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Shamsudin Bin Nasir',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-10-24',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Mudin Bin Totoh',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Proguard',s:'-',d:'2025-10-24',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohammad Fairuz Bin Julbin',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'XL',d:'2025-11-04',m:0,q:2,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Raihan Bin Badul',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-11-05',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Raihan Bin Badul',r:'nan',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'-',d:'2025-11-05',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Harun Bin Ibnu',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-11-10',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Abdul Mudin Bin Totoh',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'L',d:'2025-11-14',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sandakan Bay',r:'nan',l:'PDB Sabah',i:'Safety Gloves',b:'Picasaf',s:'-',d:'2025-11-20',m:0,q:4,u:'Pair',c:'Good',k:''},
  {n:'Sandakan Bay',r:'nan',l:'PDB Sabah',i:'Mask',b:'3M',s:'S',d:'2025-11-20',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Sandakan Bay',r:'nan',l:'PDB Sabah',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2025-11-20',m:0,q:5,u:'Pcs',c:'Good',k:''},
  {n:'Sandakan Bay',r:'nan',l:'PDB Sabah',i:'Ear Protection',b:'3M',s:'-',d:'2025-11-20',m:0,q:1,u:'Box',c:'Good',k:'1 Box = 200 Pair'},
  {n:'Sharif Ridzuan Bin Mohammad',r:'nan',l:'PCMSB Labuan',i:'Coverall',b:'Houston',s:'M',d:'2025-11-20',m:0,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhammad Aizat Izzan Bin Abidin',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Samad Bin Mohd Azah',r:'nan',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-24',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Harun Bin Ibnu',r:'nan',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-03-20',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azroy Sitalu',r:'Painter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-02-17',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Stanley Ponimbang',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2025-03-13',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Suhailin Bin Siman',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Hafiz',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Izam Bin Idris',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Azlin Matnor',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Hamzah AK Mabong',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Ferizal Dollah',r:'Rotating Technician',l:'PCFSSB Sabah',i:'Safety Gloves',b:'Safe Ware',s:'L',d:'2025-03-10',m:7,q:1,u:'Pair',c:'Good',k:''},
  {n:'Abdul Sahid Bin Khalid',r:'General Worker',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Shamsudin bin Nasir',r:'Technical Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'8',d:'2025-03-03',m:7,q:3,u:'Pair',c:'Good',k:''},
  {n:'Bairujjaman Jul',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azman Bin Edris',r:'Machinist',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Azmi Bin Ummar',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-03-03',m:7,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Sufri',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2025-02-26',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Alihanafia Bin Amil',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Worksafe',s:'9',d:'2025-02-21',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Muhammad Syahizuaf Hayqal Bin Fauzih',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2025-02-17',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Yusri Bin Yussof',r:'Technician',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2025-02-17',m:8,q:1,u:'Pair',c:'Good',k:''},
  {n:'Yip Chee Yang',r:'Project Engineer (Vendor)',l:'Sepangar Bay Sabah',i:'Safety Helmet',b:'Progurard',s:'Nil',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Dwayne Marshall Labangka',r:'Project Manager',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2025-02-11',m:8,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohd Suhailin Bin Siman',r:'Project Engineer',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Noor Azmil Bin Awang',r:'workleader',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-12-20',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Rexly Pony',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-12-10',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Kamaruddin bin Lohaji',r:'Craftman',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razali Bin Binhaldun',r:'General Worker',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Pion Bin Asuad',r:'General Worker',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Insan Bin Akbal',r:'General Worker',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-12-09',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nadzmi Bin Junaidi',r:'Technician',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Nadzmi Bin Junaidi',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Azwan',r:'Technician',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2024-12-04',m:10,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Mohamad Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-11-29',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Roger bintang',r:'Pipe Fitter',l:'PCMSB Labuan',i:'Safety Gloves',b:'Glotool',s:'9',d:'2024-11-28',m:11,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Al-Shahdie Bin Mohd Salleh',r:'General Worker',l:'PCMSB Labuan',i:'Safety Helmet',b:'Proguard',s:'Nil',d:'2024-11-25',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Borhan Bin Harockie',r:'General Worker',l:'PCMSB Labuan',i:'Safety Glasses',b:'Honeywell',s:'Nil',d:'2024-11-25',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Ibnu Hafiz Bin Mohd Kula',r:'Supervisor',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Razman Bin Asid',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Asmin Bin Mandja',r:'Project Engineer',l:'PCMSB Labuan',i:'Disposable Coverall',b:'Dupont',s:'XL',d:'2024-11-18',m:11,q:1,u:'Pcs',c:'Good',k:''},
  {n:'Muhamad Yusri Bin Yussof',r:'Technician',l:'PCMSB Labuan',i:'Mask',b:'3M',s:'Nil',d:'2024-10-14',m:12,q:1,u:'Pair',c:'Good',k:''},
  {n:'Mohd Aziz Bin Hamza',r:'Painter',l:'PCMSB Labuan',i:'Disposable Coverall',b:'M-Safe',s:'XL',d:'2024-09-11',m:13,q:4,u:'Pcs',c:'Good',k:''},
];

// Duration helpers — months already precomputed in PPE_ISSUANCE_REAL as field 'm'
function durationLabel(months) {
  if (months < 1)  return "< 1 month";
  if (months === 1) return "1 month";
  if (months < 12) return `${months} months`;
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  return rem > 0 ? `${yrs}y ${rem}m` : `${yrs} year${yrs>1?"s":""}`;
}
function durationColor(months) {
  if (months < 6)  return T.emerald;
  if (months < 12) return T.amber;
  return T.red;
}
function durationStatus(months) {
  if (months < 6)  return "New";
  if (months < 12) return "In Use";
  return "Long Use";
}

// ─── MANPOWER / PLANT ENTRY DATA ─────────────────────────────
// s = "valid" | "expiring" | "expired"
const MANPOWER_DATA = [
  {name:'Syasya Kamilia',role:'Electrical Engineer',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-05-21'},ind:{s:'valid',exp:'2026-09-07'},pass:{s:'expiring',exp:'2026-07-16'},permit:{s:'valid',exp:'Jul 2027'},cidb:{s:'valid',exp:'2027-01-02'},comp:{s:'valid',exp:'2027-04-20'}},
  {name:'Jessly Joshua Jasni',role:'Inspector Insulation',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-09-14'},ind:{s:'valid',exp:'2028-04-08'},pass:{s:'expiring',exp:'2026-06-26'},permit:{s:'valid',exp:'Oct 2026'},cidb:{s:'valid',exp:'2027-03-24'},comp:{s:'valid',exp:'2026-09-12'}},
  {name:'Nul Ajen Bin Momoi',role:'Inspector Painting',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-02-22'},ind:{s:'expiring',exp:'2026-07-04'},pass:{s:'valid',exp:'2027-03-04'},permit:{s:'valid',exp:'Aug 2026'},cidb:{s:'valid',exp:'Aug 2027'},comp:{s:'valid',exp:'2027-10-16'}},
  {name:'Rolland Idi',role:'Scaffolding Inspector',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-10-19'},ind:{s:'expiring',exp:'2026-07-17'},pass:{s:'valid',exp:'2027-01-23'},permit:{s:'valid',exp:'Dec 2026'},cidb:{s:'valid',exp:'Dec 2026'},comp:{s:'valid',exp:'2027-07-27'}},
  {name:'Kamran Bin Sabdullah',role:'Mechanical Technician',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-11-20'},ind:{s:'valid',exp:'2026-11-15'},pass:{s:'expiring',exp:'2026-06-23'},permit:{s:'valid',exp:'Dec 2026'},cidb:{s:'valid',exp:'2028-04-22'},comp:{s:'valid',exp:'2027-08-15'}},
  {name:'J. Nasir Bin Atir',role:'Mechanical Technician',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-09-04'},ind:{s:'valid',exp:'2028-02-13'},pass:{s:'valid',exp:'2026-12-18'},permit:{s:'valid',exp:'Oct 2026'},cidb:{s:'valid',exp:'2027-06-09'},comp:{s:'valid',exp:'2026-11-01'}},
  {name:'Azman Bin Jaafar',role:'Skill Mechanic',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-04-03'},ind:{s:'valid',exp:'2026-10-23'},pass:{s:'valid',exp:'2026-09-28'},permit:{s:'valid',exp:'Aug 2027'},cidb:{s:'valid',exp:'2026-11-02'},comp:{s:'expiring',exp:'2026-07-18'}},
  {name:'Azman Bin Edris',role:'Sr Machinist',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-08-21'},ind:{s:'valid',exp:'2027-05-24'},pass:{s:'valid',exp:'2027-11-20'},permit:{s:'valid',exp:'Oct 2026'},cidb:{s:'valid',exp:'2027-08-11'},comp:{s:'valid',exp:'2027-01-26'}},
  {name:'Mohammad Shafiee Bin Sanusi',role:'Sr Machinist',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-02-04'},ind:{s:'valid',exp:'2028-04-27'},pass:{s:'expiring',exp:'2026-07-09'},permit:{s:'valid',exp:'Jul 2027'},cidb:{s:'valid',exp:'2027-01-27'},comp:{s:'valid',exp:'2028-02-10'}},
  {name:'Zulfah Adlina Binti Ismet Zulkarnain',role:'Digital Focal',loc:'PCMSB Labuan',emp:'Contract',med:{s:'expiring',exp:'2026-07-12'},ind:{s:'valid',exp:'2028-03-05'},pass:{s:'valid',exp:'2027-03-25'},permit:{s:'valid',exp:'2027-04-04'},cidb:{s:'valid',exp:'Aug 2027'},comp:{s:'valid',exp:'2027-07-11'}},
  {name:'Mohamad Fikri Hazim Bin Mohd Johan',role:'Civil Engineer',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-09-27'},ind:{s:'expiring',exp:'2026-07-20'},pass:{s:'valid',exp:'2027-07-02'},permit:{s:'valid',exp:'2027-07-01'},cidb:{s:'valid',exp:'2027-03-17'},comp:{s:'valid',exp:'2027-05-14'}},
  {name:'Eddie Salu Jr',role:'Site Safety Supervisor',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-11-25'},ind:{s:'valid',exp:'2028-01-06'},pass:{s:'valid',exp:'2027-09-22'},permit:{s:'valid',exp:'2028-03-09'},cidb:{s:'valid',exp:'2027-01-02'},comp:{s:'expiring',exp:'2026-06-08'}},
  {name:'Bryan Lee',role:'APM Engineer',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-04-01'},ind:{s:'valid',exp:'2028-04-02'},pass:{s:'valid',exp:'2027-10-25'},permit:{s:'valid',exp:'2027-01-01'},cidb:{s:'valid',exp:'2027-03-25'},comp:{s:'valid',exp:'2027-09-25'}},
  {name:'Zainuddin Zainal',role:'Skill Mechanic',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-12-03'},ind:{s:'valid',exp:'2026-11-14'},pass:{s:'valid',exp:'2026-09-30'},permit:{s:'valid',exp:'May 2027'},cidb:{s:'valid',exp:'2027-10-19'},comp:{s:'valid',exp:'2027-01-16'}},
  {name:'Rozaiman Bin Hasar',role:'Skill Mechanic',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-12-05'},ind:{s:'valid',exp:'2027-09-07'},pass:{s:'valid',exp:'2028-04-14'},permit:{s:'valid',exp:'Sep 2026'},cidb:{s:'valid',exp:'2028-03-01'},comp:{s:'valid',exp:'2028-02-05'}},
  {name:'Nazrinsah Bin Saidid',role:'Jr MATCO',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-05-13'},ind:{s:'valid',exp:'2026-12-08'},pass:{s:'valid',exp:'2028-02-13'},permit:{s:'expiring',exp:'2026-06-17'},cidb:{s:'valid',exp:'Jun 2027'},comp:{s:'valid',exp:'2027-07-27'}},
  {name:'Mohd Fazil Bin Wazly',role:'Jr Warehouse',loc:'PCMSB Labuan',emp:'Contract',med:{s:'expiring',exp:'2026-07-15'},ind:{s:'valid',exp:'2027-11-20'},pass:{s:'valid',exp:'2026-08-16'},permit:{s:'valid',exp:'2027-02-11'},cidb:{s:'valid',exp:'Mar 2027'},comp:{s:'valid',exp:'2027-05-09'}},
  {name:'Mohammad Azahari Bin Matzin',role:'Jr Warehouse',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-03-04'},ind:{s:'valid',exp:'2028-01-14'},pass:{s:'valid',exp:'2028-04-27'},permit:{s:'valid',exp:'2027-01-25'},cidb:{s:'valid',exp:'Aug 2026'},comp:{s:'valid',exp:'2027-01-16'}},
  {name:'Amirullizam Bin Amil',role:'Welder',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-12-26'},ind:{s:'expiring',exp:'2026-07-07'},pass:{s:'valid',exp:'2027-07-10'},permit:{s:'valid',exp:'Aug 2026'},cidb:{s:'valid',exp:'2027-08-19'},comp:{s:'valid',exp:'2026-09-01'}},
  {name:'Bidiun Bin Ayun',role:'Skill Mechanic',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-11-01'},ind:{s:'expiring',exp:'2026-06-14'},pass:{s:'valid',exp:'2028-03-15'},permit:{s:'valid',exp:'Sep 2026'},cidb:{s:'valid',exp:'2026-10-22'},comp:{s:'valid',exp:'2026-11-08'}},
  {name:'Fadzli Saiman',role:'Receiving Authority',loc:'PCMSB Labuan',emp:'Contract',med:{s:'expiring',exp:'2026-06-09'},ind:{s:'valid',exp:'2027-12-12'},pass:{s:'valid',exp:'2028-02-26'},permit:{s:'valid',exp:'2028-04-25'},cidb:{s:'valid',exp:'Dec 2026'},comp:{s:'valid',exp:'2027-05-11'}},
  {name:'Herwandior Bin Herman',role:'Helper',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-08-30'},ind:{s:'valid',exp:'2027-06-28'},pass:{s:'valid',exp:'2027-09-25'},permit:{s:'valid',exp:'Dec 2026'},cidb:{s:'valid',exp:'2027-11-18'},comp:{s:'expiring',exp:'2026-06-27'}},
  {name:'Reey Johney',role:'Welder',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-09-03'},ind:{s:'valid',exp:'2026-10-17'},pass:{s:'valid',exp:'2027-07-25'},permit:{s:'valid',exp:'Apr 2027'},cidb:{s:'valid',exp:'2027-04-05'},comp:{s:'expiring',exp:'2026-07-06'}},
  {name:'Mohd Haiqal Irfan Bin Asman',role:'Fire Watcher',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-04-04'},ind:{s:'expiring',exp:'2026-06-03'},pass:{s:'valid',exp:'2026-10-12'},permit:{s:'valid',exp:'Jun 2027'},cidb:{s:'valid',exp:'2027-07-17'},comp:{s:'valid',exp:'2026-10-21'}},
  {name:'Roger Bintang',role:'Pipe Fitter',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-03-20'},ind:{s:'valid',exp:'2027-05-25'},pass:{s:'valid',exp:'2027-12-23'},permit:{s:'valid',exp:'Aug 2026'},cidb:{s:'valid',exp:'2028-03-19'},comp:{s:'expiring',exp:'2026-07-03'}},
  {name:'Alihanafiah Amil',role:'Pipe Fitter',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-02-23'},ind:{s:'valid',exp:'2027-12-10'},pass:{s:'valid',exp:'2027-10-03'},permit:{s:'valid',exp:'May 2027'},cidb:{s:'valid',exp:'2027-10-28'},comp:{s:'expiring',exp:'2026-06-05'}},
  {name:'Asmadi Sarari',role:'Inspector Insulation',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-11-21'},ind:{s:'valid',exp:'2027-12-04'},pass:{s:'valid',exp:'2026-10-07'},permit:{s:'valid',exp:'Nov 2026'},cidb:{s:'valid',exp:'2027-07-26'},comp:{s:'valid',exp:'2026-10-14'}},
  {name:'Lawai Anak Mat',role:'Inspector Scaffolding',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-02-13'},ind:{s:'valid',exp:'2027-02-25'},pass:{s:'valid',exp:'2027-02-23'},permit:{s:'valid',exp:'Aug 2027'},cidb:{s:'valid',exp:'Jul 2027'},comp:{s:'expiring',exp:'2026-06-27'}},
  {name:'Muhammad Nazri Bin Salleh',role:'Inspector Painting',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-11-09'},ind:{s:'valid',exp:'2027-04-25'},pass:{s:'valid',exp:'2026-10-29'},permit:{s:'valid',exp:'Aug 2027'},cidb:{s:'valid',exp:'May 2027'},comp:{s:'valid',exp:'2028-02-27'}},
  {name:'Asroy Bin Asmara',role:'Instrument Technician',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-01-30'},ind:{s:'expiring',exp:'2026-06-04'},pass:{s:'valid',exp:'2027-04-12'},permit:{s:'valid',exp:'Mar 2027'},cidb:{s:'valid',exp:'2027-12-18'},comp:{s:'valid',exp:'2027-10-03'}},
  {name:'Alvin Bin Asih',role:'Workshop Supervisor',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-08-15'},ind:{s:'expiring',exp:'2026-06-09'},pass:{s:'valid',exp:'2027-09-05'},permit:{s:'valid',exp:'Dec 2026'},cidb:{s:'valid',exp:'2027-11-21'},comp:{s:'valid',exp:'2027-09-16'}},
  {name:'Azizan Bin Jino',role:'Fire Watcher',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-06-12'},ind:{s:'valid',exp:'2027-01-18'},pass:{s:'valid',exp:'2027-02-23'},permit:{s:'valid',exp:'Mar 2027'},cidb:{s:'valid',exp:'2028-03-28'},comp:{s:'valid',exp:'2027-03-23'}},
  {name:'Juary Bin Kitingon',role:'Welder',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-04-02'},ind:{s:'valid',exp:'2026-10-10'},pass:{s:'valid',exp:'2026-10-03'},permit:{s:'valid',exp:'Jun 2027'},cidb:{s:'expiring',exp:'2026-07-27'},comp:{s:'valid',exp:'2027-12-14'}},
  {name:'Mohd Faizal Bin Mustapa',role:'Site Coordinator',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-02-19'},ind:{s:'expiring',exp:'2026-07-01'},pass:{s:'valid',exp:'2026-11-03'},permit:{s:'valid',exp:'2027-04-10'},cidb:{s:'valid',exp:'2026-10-21'},comp:{s:'valid',exp:'2026-10-22'}},
  {name:'Mohd Harun Bin Ibnu',role:'Pipe Fitter',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-03-27'},ind:{s:'valid',exp:'2028-03-18'},pass:{s:'expiring',exp:'2026-06-14'},permit:{s:'valid',exp:'Jan 2027'},cidb:{s:'valid',exp:'2026-11-04'},comp:{s:'valid',exp:'2028-04-12'}},
  {name:'Mohd Kalid Al Walid John',role:'Technician',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-06-30'},ind:{s:'valid',exp:'2027-05-07'},pass:{s:'valid',exp:'2027-03-10'},permit:{s:'valid',exp:'Oct 2027'},cidb:{s:'expiring',exp:'2026-06-24'},comp:{s:'valid',exp:'2027-04-14'}},
  {name:'Muhamad Yusri Bin Yussof',role:'Work Leader',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-08-22'},ind:{s:'valid',exp:'2027-07-02'},pass:{s:'valid',exp:'2026-10-26'},permit:{s:'valid',exp:'2026-10-27'},cidb:{s:'valid',exp:'2026-11-23'},comp:{s:'valid',exp:'2027-11-25'}},
  {name:'Rudy Roby @ Robin',role:'Helper',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2026-12-26'},ind:{s:'valid',exp:'2028-01-13'},pass:{s:'valid',exp:'2027-05-11'},permit:{s:'valid',exp:'Nov 2027'},cidb:{s:'valid',exp:'2026-10-22'},comp:{s:'expiring',exp:'2026-07-28'}},
  {name:'Norman Bin Asun',role:'Site Safety Supervisor',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-02-20'},ind:{s:'valid',exp:'2027-01-21'},pass:{s:'valid',exp:'2027-11-04'},permit:{s:'valid',exp:'2028-03-02'},cidb:{s:'valid',exp:'2028-02-05'},comp:{s:'valid',exp:'2027-06-18'}},
  {name:'Loudy Bin Mohammad',role:'Jr Warehouse',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-05-10'},ind:{s:'valid',exp:'2026-11-27'},pass:{s:'valid',exp:'2026-12-28'},permit:{s:'valid',exp:'2026-11-30'},cidb:{s:'valid',exp:'Aug 2026'},comp:{s:'valid',exp:'2026-12-09'}},
  {name:'Riche Roby @ Robin',role:'Jr Warehouse',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-03-16'},ind:{s:'valid',exp:'2027-05-28'},pass:{s:'valid',exp:'2028-04-23'},permit:{s:'valid',exp:'2027-05-10'},cidb:{s:'valid',exp:'Sep 2027'},comp:{s:'valid',exp:'2027-07-30'}},
  {name:'Seah Yong Zen Sabastine',role:'Piping Engineer',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2027-10-20'},ind:{s:'valid',exp:'2026-10-04'},pass:{s:'valid',exp:'2026-11-15'},permit:{s:'valid',exp:'2026-12-24'},cidb:{s:'valid',exp:'2026-08-16'},comp:{s:'valid',exp:'2027-05-23'}},
  {name:'Musimar Bin Musin',role:'Pipe Fitter',loc:'PCMSB Labuan',emp:'Contract',med:{s:'valid',exp:'2028-02-28'},ind:{s:'valid',exp:'2027-01-25'},pass:{s:'valid',exp:'2027-11-08'},permit:{s:'valid',exp:'Sep 2027'},cidb:{s:'valid',exp:'2026-08-22'},comp:{s:'valid',exp:'2027-10-24'}},
];

// ─── UTILITIES ────────────────────────────────────────────────
const sum = (arr, k) => arr.reduce((a, r) => a + (r[k] || 0), 0);

function useMetrics(fYear, fLoc) {
  return useMemo(() => {
    const d = RAW.filter(r => (!fYear || r.y === fYear) && (!fLoc || r.loc === fLoc));
    const mh  = sum(d,"mh"),  lti = sum(d,"lti"), fac = sum(d,"fac"),  mtc = sum(d,"mtc");
    const fat = sum(d,"fat"), nm  = sum(d,"nm"),  fire= sum(d,"fire"), spill=sum(d,"spill");
    const asset=sum(d,"asset"),zeto=sum(d,"zeto"),nc=sum(d,"nc"),occ=sum(d,"occ"),infr=sum(d,"infr");
    const aud=sum(d,"aud"),cAud=sum(d,"cAud"),find=sum(d,"find"),ca=sum(d,"ca");
    const trcf    = mh>0 ? Math.round((fac+lti+mtc)/mh*200000*100)/100 : 0;
    const audCl   = aud>0 ? Math.round(cAud/aud*100) : 100;
    // Health score — 6 sub-criteria, 15–20 pts each, max 100
    let hs = 0;
    if (fat===0)               hs += 20;
    if (lti===0)               hs += 20;
    if (trcf===0)              hs += 15;
    if (audCl>=70)             hs += 15;
    if (zeto===0)              hs += 15;
    if (fire===0 && spill===0) hs += 15;
    const hLabel = hs>=90?"Excellent":hs>=75?"Good":hs>=60?"Fair":"Critical";
    const hCol   = hs>=90?T.emerald:hs>=75?T.teal:hs>=60?T.amber:T.red;
    const activeLocs = fLoc ? 1 : [...new Set(d.map(r=>r.loc))].length;
    const safeDays   = (!fYear&&!fLoc) ? 720 : d.length>0 ? Math.max(...d.map(r=>r.days)) : 0;
    // Cumulative company manhour (changes with filter for "Cumulative Manhour" card,
    // but COMPANY_MH is always shown for "Total Safe Hours")
    return {
      mh, lti, fac, mtc, fat, nm, fire, spill, asset, zeto, nc, occ, infr, trcf,
      uauc:sum(d,"sa")+sum(d,"ua")+sum(d,"uc"),
      sa:sum(d,"sa"), ua:sum(d,"ua"), uc:sum(d,"uc"),
      aud, cAud, find, ca, audCl, activeLocs, safeDays,
      hs, hLabel, hCol, raw:d,
    };
  }, [fYear, fLoc]);
}

// Deterministic synthetic monthly series from a total
function genMonthly(total, count=12, seed=1) {
  const ML=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const base = total / Math.max(count,1);
  return ML.slice(0,count).map((m,i)=>({
    m, v: Math.max(0, Math.round(base*(1+0.42*Math.sin((i+seed)*1.35))))
  }));
}

// ─── BASE COMPONENTS ─────────────────────────────────────────
const BM = {
  Completed  :{bg:"#F0FDF4",color:"#059669",bd:"#BBF7D0"},
  Ongoing    :{bg:"#EFF6FF",color:"#2563EB",bd:"#BFDBFE"},
  Pending    :{bg:"#FFFBEB",color:"#D97706",bd:"#FDE68A"},
  Open       :{bg:"#FEF2F2",color:"#DC2626",bd:"#FECACA"},
  Closed     :{bg:"#F8FAFC",color:"#64748B",bd:"#E2E8F0"},
  Investigating:{bg:"#F5F3FF",color:"#7C3AED",bd:"#DDD6FE"},
  Active     :{bg:"#FEF2F2",color:"#DC2626",bd:"#FECACA"},
  Clear      :{bg:"#F0FDF4",color:"#059669",bd:"#BBF7D0"},
  High       :{bg:"#FEF2F2",color:"#DC2626",bd:"#FECACA"},
  Medium     :{bg:"#FFFBEB",color:"#D97706",bd:"#FDE68A"},
  Low        :{bg:"#F0FDF4",color:"#059669",bd:"#BBF7D0"},
  valid      :{bg:"#F0FDF4",color:"#059669",bd:"#BBF7D0"},
  expiring   :{bg:"#FFFBEB",color:"#D97706",bd:"#FDE68A"},
  expired    :{bg:"#FEF2F2",color:"#DC2626",bd:"#FECACA"},
  Excellent  :{bg:"#F0FDF4",color:"#059669",bd:"#BBF7D0"},
  Good       :{bg:"#F0FDFA",color:"#0D9488",bd:"#99F6E4"},
  Fair       :{bg:"#FFFBEB",color:"#D97706",bd:"#FDE68A"},
  Critical   :{bg:"#FEF2F2",color:"#DC2626",bd:"#FECACA"},
};
function Bdg({s}) {
  const b = BM[s]||BM.Closed;
  return <span style={{background:b.bg,color:b.color,border:`1px solid ${b.bd}`,
    fontSize:10,fontWeight:600,padding:"2px 8px",borderRadius:999,whiteSpace:"nowrap"}}>{s}</span>;
}

function KCard({label,value,sub,col=T.teal,Icon}) {
  return (
    <div style={{background:T.card,border:`1px solid ${T.border}`,borderRadius:12,
      padding:"14px 16px",display:"flex",flexDirection:"column",gap:6,
      boxShadow:"0 1px 3px rgba(0,0,0,0.05)"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <span style={{fontSize:10,color:T.t3,textTransform:"uppercase",letterSpacing:"0.08em"}}>{label}</span>
        {Icon&&<div style={{width:28,height:28,borderRadius:8,background:`${col}18`,
          display:"flex",alignItems:"center",justifyContent:"center"}}><Icon size={13} color={col}/></div>}
      </div>
      <div style={{fontSize:22,fontWeight:700,color:col,fontFamily:"'IBM Plex Mono',monospace"}}>{value}</div>
      {sub&&<div style={{fontSize:10,color:T.t3}}>{sub}</div>}
    </div>
  );
}

function Box({title,children,style={}}) {
  return (
    <div style={{background:T.card,border:`1px solid ${T.border}`,borderRadius:12,
      padding:"14px 16px",boxShadow:"0 1px 3px rgba(0,0,0,0.05)",...style}}>
      {title&&<div style={{fontSize:10,fontWeight:600,color:T.t2,textTransform:"uppercase",
        letterSpacing:"0.1em",marginBottom:12}}>{title}</div>}
      {children}
    </div>
  );
}

function DataTable({cols,data,renderRow}) {
  return (
    <div style={{overflowX:"auto"}}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
        <thead>
          <tr style={{borderBottom:`2px solid ${T.border}`,background:T.bg}}>
            {cols.map(c=>(
              <th key={c} style={{textAlign:"left",padding:"8px 10px",color:T.t3,
                fontWeight:600,fontSize:9,textTransform:"uppercase",
                letterSpacing:"0.08em",whiteSpace:"nowrap"}}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.length===0
            ? <tr><td colSpan={cols.length} style={{padding:"20px 10px",
                textAlign:"center",color:T.t3,fontSize:11}}>
                No records match the current filter.</td></tr>
            : data.map((row,i)=>(
              <tr key={i} style={{borderBottom:`1px solid ${T.border}`}}
                onMouseEnter={e=>e.currentTarget.style.background=T.bg}
                onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                {renderRow(row)}
              </tr>
            ))
          }
        </tbody>
      </table>
    </div>
  );
}
const td = (c,x={}) => <td style={{padding:"7px 10px",color:T.t2,...x}}>{c}</td>;

// ─── INDICATOR CARD ──────────────────────────────────────────
// `trigger` is the numeric value used for the active/clear decision.
// `value`   is the display string (may differ, e.g. "0.00" vs 0).
// When trigger is omitted it falls back to value.
function ICard({label, value, trigger, Icon, alertCol=T.red}) {
  const raw    = trigger !== undefined ? trigger : value;
  const active = Number(raw) > 0;
  const col    = active ? alertCol : T.emerald;
  const iconBg = active ? (alertCol===T.amber ? T.amberBg : T.redBg) : T.emeraldBg;
  const bdr    = active ? `${alertCol}55` : T.border;
  return (
    <div style={{background:T.card,border:`1px solid ${bdr}`,borderRadius:12,
      padding:"14px",display:"flex",flexDirection:"column",gap:8,
      boxShadow:"0 1px 3px rgba(0,0,0,0.05)",transition:"border-color 0.2s"}}>
      <div style={{width:36,height:36,borderRadius:10,background:iconBg,
        display:"flex",alignItems:"center",justifyContent:"center"}}>
        <Icon size={17} color={col}/>
      </div>
      <div style={{fontSize:9,color:T.t3,textTransform:"uppercase",
        letterSpacing:"0.07em",lineHeight:1.4}}>{label}</div>
      <div style={{fontSize:28,fontWeight:700,color:col,
        fontFamily:"'IBM Plex Mono',monospace",lineHeight:1}}>{value}</div>
      <Bdg s={active?"Active":"Clear"}/>
    </div>
  );
}

// ─── FILTER DROPDOWN ─────────────────────────────────────────
function FDrop({label, value, options, onChange, disabled=false, placeholder="All"}) {
  const on = !!value;
  return (
    <div style={{display:"flex",alignItems:"center",gap:6}}>
      <span style={{fontSize:10,color:T.t3,whiteSpace:"nowrap"}}>{label}</span>
      <div style={{position:"relative",display:"inline-flex",alignItems:"center"}}>
        <select value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}
          style={{appearance:"none",WebkitAppearance:"none",
            background:on?T.tealBg:T.bg,
            border:`1px solid ${on?T.teal:T.border}`,
            borderRadius:8,padding:"5px 28px 5px 10px",
            color:on?T.tealDark:T.t2,fontSize:11,fontWeight:on?600:400,
            cursor:disabled?"default":"pointer",outline:"none",
            minWidth:140,opacity:disabled?0.45:1,transition:"all 0.15s"}}>
          <option value="">{placeholder}</option>
          {options.map(o=><option key={o} value={o}>{o}</option>)}
        </select>
        <ChevronDown size={12} color={on?T.teal:T.t3}
          style={{position:"absolute",right:8,pointerEvents:"none"}}/>
      </div>
    </div>
  );
}

// ─── SIDEBAR PERSISTENT METRICS ──────────────────────────────
function SideMetrics({m, open}) {
  if (!open) return null;
  const critera = [
    ["No Fatality",       m.fat===0],
    ["No LTI",            m.lti===0],
    ["Zero TRCF",         m.trcf===0],
    ["Audit Closure ≥70%",m.audCl>=70],
    ["No ZETO Violation", m.zeto===0],
    ["No Fire or Spill",  m.fire===0&&m.spill===0],
  ];
  return (
    <div style={{borderTop:`1px solid ${T.border}`,padding:"14px 16px",
      display:"flex",flexDirection:"column",gap:10,background:T.bg}}>
      <div style={{fontSize:9,fontWeight:600,color:T.t3,textTransform:"uppercase",
        letterSpacing:"0.1em",marginBottom:2}}>Live Overview</div>

      {/* 1. Total Safe Hours — always company cumulative */}
      <MetricRow Icon={Clock} col={T.teal}
        label="Total Safe Hours"
        value={COMPANY_MH.toLocaleString()+" hrs"}/>

      {/* 2. Cumulative Manhour — filter reactive */}
      <MetricRow Icon={Activity} col={T.sky}
        label="Cumulative Manhour"
        value={m.mh.toLocaleString()+" hrs"}/>

      {/* 3. Active Worksite / Location */}
      <MetricRow Icon={MapPin} col={T.violet}
        label="Active Worksite"
        value={`${m.activeLocs} site${m.activeLocs!==1?"s":""}`}/>

      {/* 4. HSE Management Health */}
      <div style={{background:m.hs>=75?T.emeraldBg:m.hs>=60?T.amberBg:T.redBg,
        border:`1px solid ${m.hCol}44`,borderRadius:10,padding:"10px 12px",marginTop:2}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
          <span style={{fontSize:9,color:T.t3,textTransform:"uppercase",letterSpacing:"0.06em"}}>
            HSE Health Index
          </span>
          <Bdg s={m.hLabel}/>
        </div>
        <div style={{fontSize:22,fontWeight:700,color:m.hCol,
          fontFamily:"'IBM Plex Mono',monospace",lineHeight:1,marginBottom:6}}>
          {m.hs}<span style={{fontSize:11,color:T.t3,fontWeight:400}}>/100</span>
        </div>
        <div style={{height:5,borderRadius:3,background:`${m.hCol}22`,overflow:"hidden"}}>
          <div style={{height:"100%",borderRadius:3,width:`${m.hs}%`,
            background:m.hCol,transition:"width 0.6s ease"}}/>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:4,marginTop:8}}>
          {critera.map(([lbl,pass])=>(
            <div key={lbl} style={{display:"flex",alignItems:"center",gap:6}}>
              {pass
                ? <CheckCircle size={10} color={T.emerald}/>
                : <XCircle    size={10} color={T.red}/>}
              <span style={{fontSize:9,color:pass?T.emerald:T.red}}>{lbl}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MetricRow({Icon, col, label, value}) {
  return (
    <div style={{display:"flex",alignItems:"center",gap:10}}>
      <div style={{width:30,height:30,borderRadius:8,background:`${col}18`,
        display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
        <Icon size={13} color={col}/>
      </div>
      <div>
        <div style={{fontSize:9,color:T.t3,textTransform:"uppercase",letterSpacing:"0.06em"}}>{label}</div>
        <div style={{fontSize:12,fontWeight:700,color:T.t1,fontFamily:"'IBM Plex Mono',monospace"}}>{value}</div>
      </div>
    </div>
  );
}

// ─── PAGE: OVERVIEW ──────────────────────────────────────────
function Overview({m, fYear}) {
  const months = fYear==="2025"?10:12;
  const mhTrend = genMonthly(m.mh, months, 2);
  const dKPI = [
    {name:"Compliance Audit",   done:m.cAud,           total:Math.max(m.aud,1)},
    {name:"Toolbox Talk",       done:Math.round(m.uauc*0.06),   total:Math.max(Math.round(m.uauc*0.065),1)},
    {name:"UAUC Observation",   done:m.uauc,           total:Math.max(m.uauc,1)},
    {name:"Site Inspection",    done:m.cAud,           total:Math.max(Math.round(m.aud*1.2),1)},
    {name:"Competency Program", done:Math.round(m.activeLocs*1.2), total:Math.max(Math.round(m.activeLocs*1.5),1)},
    {name:"Mgmt. Walkabout",    done:Math.round(m.activeLocs*0.8),total:Math.max(m.activeLocs,1)},
  ];
  const dUAUC = [
    {name:"Unsafe Act",  value:m.ua, fill:T.amber},
    {name:"Unsafe Cond.",value:m.uc, fill:T.red},
    {name:"Safe Act",    value:m.sa, fill:T.emerald},
  ];
  const safeIdx = [
    ["First Aid Case",  m.fac,             T.amber],
    ["LTI",             m.lti,             T.emerald],
    ["Fatality",        m.fat,             T.emerald],
    ["Near Miss",       m.nm,              T.amber],
    ["TRCF",            m.trcf.toFixed(2), T.emerald],
    ["LTIF",            "0.00",            T.emerald],
    ["Fire (Maj/Min)",  m.fire,            T.emerald],
    ["Spill (Maj/Min)", m.spill,           T.emerald],
  ];
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Safe Days"         value={m.safeDays}             sub="Since last recordable incident"  col={T.emerald} Icon={Shield}/>
        <KCard label="Total Safe Hours"  value={COMPANY_MH.toLocaleString()} sub="Cumulative since Dec 2022" col={T.teal}    Icon={Clock}/>
        <KCard label="Active Locations"  value={`${m.activeLocs}`}      sub="Operational worksites"          col={T.sky}     Icon={MapPin}/>
        <KCard label="UAUC Submissions"  value={m.uauc.toLocaleString()} sub="Observations logged"           col={T.violet}  Icon={ClipboardCheck}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
        <Box title="Manhour Trend">
          <ResponsiveContainer width="100%" height={195}>
            <AreaChart data={mhTrend} margin={{top:4,right:4,left:-28,bottom:0}}>
              <defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={T.teal} stopOpacity={0.25}/>
                <stop offset="95%" stopColor={T.teal} stopOpacity={0}/>
              </linearGradient></defs>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/>
              <YAxis {...AT} tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <Tooltip {...TT} formatter={v=>[`${v.toLocaleString()} hrs`,"Manhours"]}/>
              <Area type="monotone" dataKey="v" stroke={T.teal} fill="url(#mg)" strokeWidth={2}/>
            </AreaChart>
          </ResponsiveContainer>
        </Box>
        <Box title="HSE KPI Activities">
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {dKPI.map(item=>(
              <div key={item.name} style={{display:"flex",alignItems:"center",gap:8}}>
                <div style={{fontSize:9,color:T.t2,width:112,flexShrink:0,
                  overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.name}</div>
                <div style={{flex:1,height:6,borderRadius:3,background:T.t4,overflow:"hidden"}}>
                  <div style={{height:"100%",borderRadius:3,
                    width:`${Math.min(100,(item.done/item.total)*100)}%`,
                    background:item.done>=item.total?T.emerald:T.teal}}/>
                </div>
                <div style={{fontSize:9,color:T.t3,width:34,textAlign:"right",flexShrink:0}}>
                  {item.done}/{item.total}
                </div>
              </div>
            ))}
          </div>
        </Box>
        <Box title="UAUC Classification">
          <ResponsiveContainer width="100%" height={195}>
            <PieChart>
              <Pie data={dUAUC} cx="50%" cy="44%" innerRadius={52} outerRadius={78}
                dataKey="value" paddingAngle={3}>
                {dUAUC.map((e,i)=><Cell key={i} fill={e.fill}/>)}
              </Pie>
              <Tooltip {...TT}/>
              <Legend iconSize={8} iconType="circle"
                formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            </PieChart>
          </ResponsiveContainer>
        </Box>
      </div>
      <Box title="HSE Safety Index Indicator">
        <div style={{display:"grid",gridTemplateColumns:"repeat(8,1fr)",gap:10}}>
          {safeIdx.map(([lbl,val,col])=>(
            <div key={lbl} style={{background:T.bg,border:`1px solid ${T.border}`,
              borderRadius:8,padding:"10px 12px",display:"flex",flexDirection:"column",gap:6}}>
              <span style={{fontSize:9,color:T.t3,lineHeight:1.3}}>{lbl}</span>
              <span style={{fontSize:18,fontWeight:700,
                color:Number(val)>0?T.red:col,fontFamily:"'IBM Plex Mono',monospace"}}>{val}</span>
            </div>
          ))}
        </div>
      </Box>
    </div>
  );
}

// ─── PAGE: HSE GENERAL INDICATOR ─────────────────────────────
function HSEGeneral({m, fYear, fLoc}) {
  const incFilt = INCIDENT_REC.filter(r=>(!fYear||r.y===fYear)&&(!fLoc||r.loc===fLoc));

  const safetyCards = [
    {label:"First Aid Case",              value:m.fac,              Icon:Heart,         alertCol:T.amber},
    {label:"Medical Treatment Case",      value:m.mtc,              Icon:Activity,      alertCol:T.amber},
    {label:"Lost Time Injury",            value:m.lti,              Icon:Timer,         alertCol:T.red},
    // TRCF — any value above 0.00 is a negative lagging indicator, so alertCol is red
    {label:"Total Recordable Case Freq.", value:m.trcf.toFixed(2),  Icon:BarChart2,     alertCol:T.red,   trigger:m.trcf},
    // Fatal Accident Rate — display is a formatted string; trigger keeps numeric check clean
    {label:"Fatal Accident Rate",         value:m.fat>0?"Recorded":"0.00", Icon:AlertTriangle, alertCol:T.red, trigger:m.fat},
    {label:"Fatality",                    value:m.fat,              Icon:AlertCircle,   alertCol:T.red},
  ];
  const processCards = [
    {label:"Fire / Explosion",     value:m.fire,  Icon:Flame,    alertCol:T.red},
    {label:"Loss of Containment",  value:m.spill, Icon:Droplets, alertCol:T.red},
    {label:"Spill (Major/Minor)",  value:m.spill, Icon:Droplets, alertCol:T.red},
    {label:"Asset Damage",         value:m.asset, Icon:Zap,      alertCol:T.amber},
  ];
  const compCards = [
    {label:"ZETO Rules Violation",          value:m.zeto, Icon:Ban,         alertCol:T.red},
    {label:"HSE Regulatory Non-Compliance", value:m.nc,   Icon:FileText,    alertCol:T.red},
    {label:"Occupational Disease",          value:m.occ,  Icon:Thermometer, alertCol:T.red},
    {label:"Safety / Security Infringement",value:m.infr, Icon:Lock,        alertCol:T.amber},
    {label:"Near Misses (NMR)",             value:m.nm,   Icon:Eye,         alertCol:T.amber},
  ];
  const SecHead = ({title}) => (
    <div style={{fontSize:10,fontWeight:600,color:T.t2,textTransform:"uppercase",
      letterSpacing:"0.1em",paddingTop:4,marginBottom:10}}>{title}</div>
  );
  return (
    <div style={{display:"flex",flexDirection:"column",gap:6}}>
      <SecHead title="Safety and Incident Cases"/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(6,1fr)",gap:12,marginBottom:8}}>
        {safetyCards.map(c=><ICard key={c.label} {...c}/>)}
      </div>
      <SecHead title="Process and Asset Incidents"/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12,marginBottom:8}}>
        {processCards.map(c=><ICard key={c.label} {...c}/>)}
      </div>
      <SecHead title="Compliance and Behavioural"/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:12,marginBottom:16}}>
        {compCards.map(c=><ICard key={c.label} {...c}/>)}
      </div>
      <Box title={`Recorded Cases — ${fYear||"All Years"}${fLoc?" | "+fLoc:""}`}>
        <DataTable
          cols={["Incident ID","Year","Date","Location","Type","Severity","Status","Description","Investigator"]}
          data={incFilt}
          renderRow={r=>[
            td(r.id,{color:T.teal,fontFamily:"'IBM Plex Mono',monospace",fontSize:10,whiteSpace:"nowrap"}),
            td(r.y,{color:T.t3}),
            td(r.date,{whiteSpace:"nowrap"}),
            td(r.loc,{color:T.t1,whiteSpace:"nowrap"}),
            td(r.type,{whiteSpace:"nowrap"}),
            <td key="sev" style={{padding:"7px 10px"}}><Bdg s={r.sev}/></td>,
            <td key="st"  style={{padding:"7px 10px"}}><Bdg s={r.status}/></td>,
            td(r.desc,{maxWidth:220,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}),
            td(r.inv,{color:T.t1,whiteSpace:"nowrap"}),
          ]}
        />
      </Box>
    </div>
  );
}

// ─── PAGE: SAFE MANHOUR ──────────────────────────────────────
function SafeManhour({m, fYear}) {
  const is2026 = fYear === "2026";
  const months  = fYear==="2025"?10 : is2026?4 : 12;

  // Real monthly distribution — 2026 uses actual data from Book1.xlsx
  const mhBar = is2026
    ? MH_2026_MONTHLY
    : genMonthly(m.mh, months, 1);

  const cumul = mhBar.reduce((acc,r,i)=>{
    const prev = acc[i-1]?.v||0; acc.push({m:r.m,v:prev+r.v}); return acc;
  },[]);

  // 2026 workforce split — actual contract mix from Book1.xlsx
  // PCMSB (CTR-00017475 Contract + Freelance), HQ (FTE + Contract), etc.
  const byType = is2026
    ? [
        {name:"Contract",  value:18137+7680+720, fill:T.teal},
        {name:"Freelance", value:17168+759+7200, fill:T.sky},
        {name:"Full Time", value:3360,            fill:T.violet},
      ]
    : [
        {name:"Contract",  value:Math.round(m.mh*0.434), fill:T.teal},
        {name:"Freelance", value:Math.round(m.mh*0.419), fill:T.sky},
        {name:"Full Time", value:Math.round(m.mh*0.147), fill:T.violet},
      ];

  // By location — 2026 uses real breakdown
  const byLoc = is2026
    ? MH_2026_BY_LOC.map(r=>({
        loc: r.loc.replace("Sepangar Bay Sabah","Sep. Bay"),
        v:   r.Jan + r.Feb + r.Mar + r.Apr,
      })).filter(r=>r.v>0).sort((a,b)=>b.v-a.v)
    : RAW
        .filter(r=>(!fYear||r.y===fYear))
        .reduce((acc,r)=>{
          const ex=acc.find(x=>x.loc===r.loc);
          if(ex) ex.v+=r.mh; else acc.push({loc:r.loc.replace("Sepangar Bay Sabah","Sep. Bay"),v:r.mh});
          return acc;
        },[]).sort((a,b)=>b.v-a.v).slice(0,6);

  const periodTotal = is2026
    ? MH_2026_MONTHLY.reduce((s,r)=>s+r.v,0)
    : m.mh;

  const total2026 = MH_2026_MONTHLY.reduce((s,r)=>s+r.v,0);

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>

      {/* ── 2026 summary banner ─────────────────────────────── */}
      {is2026 && (
        <div style={{padding:"10px 16px",background:`${T.teal}12`,border:`1px solid ${T.teal}33`,
          borderRadius:10,display:"flex",alignItems:"center",gap:12}}>
          <Info size={14} color={T.teal}/>
          <span style={{fontSize:11,color:T.tealDark}}>
            <strong>2026 data sourced from Book1.xlsx (Jan–Apr).</strong> April manhours not yet recorded in source file at time of extraction. Data covers PCMSB Labuan, Labuan HQ, Sepangar Bay Sabah, PCFSSB Sabah, and PDB Sabah contracts.
          </span>
        </div>
      )}

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Period Manhours"     value={periodTotal.toLocaleString()}                 sub={is2026?"Jan – Apr 2026 (actual)":`${fYear||"All years"} total`}  col={T.teal}   Icon={Clock}/>
        <KCard label="Contract Workforce"  value={byType[0].value.toLocaleString()}             sub={is2026?"Contract workers":"43.4% of period total"}               col={T.teal}   Icon={Users}/>
        <KCard label="Freelance Workforce" value={byType[1].value.toLocaleString()}             sub={is2026?"Freelance workers":"41.9% of period total"}              col={T.sky}    Icon={Users}/>
        <KCard label="Full Time Workforce" value={byType[2].value.toLocaleString()}             sub={is2026?"FTE employees":"14.7% of period total"}                  col={T.violet} Icon={Users}/>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:16}}>
        <Box title={is2026?"Monthly Manhour Distribution — 2026 (Jan–Apr Actual)":"Monthly Manhour Distribution"}>
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={mhBar} margin={{top:4,right:4,left:-20,bottom:0}}>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/>
              <YAxis {...AT} tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <Tooltip {...TT} formatter={v=>[`${v.toLocaleString()} hrs`]}/>
              <Bar dataKey="v" radius={[4,4,0,0]} name="Manhours">
                {mhBar.map((r,i)=>(
                  <Cell key={i} fill={r.v===0?T.border:T.teal}/>
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {is2026&&(
            <div style={{display:"flex",gap:16,marginTop:8,padding:"6px 4px"}}>
              {MH_2026_MONTHLY.map(r=>(
                <div key={r.m} style={{flex:1,textAlign:"center"}}>
                  <div style={{fontSize:11,fontWeight:700,color:r.v===0?T.t3:T.teal,
                    fontFamily:"'IBM Plex Mono',monospace"}}>
                    {r.v===0?"—":r.v.toLocaleString()}
                  </div>
                  <div style={{fontSize:9,color:T.t3}}>{r.m}</div>
                  {r.v===0&&<div style={{fontSize:8,color:T.amber}}>Pending</div>}
                </div>
              ))}
            </div>
          )}
        </Box>
        <Box title="Manhour by Contract Type">
          <ResponsiveContainer width="100%" height={210}>
            <PieChart>
              <Pie data={byType} cx="50%" cy="44%" innerRadius={52} outerRadius={78}
                dataKey="value" paddingAngle={3}>
                {byType.map((e,i)=><Cell key={i} fill={e.fill}/>)}
              </Pie>
              <Tooltip {...TT} formatter={v=>[`${v.toLocaleString()} hrs`]}/>
              <Legend iconSize={8} iconType="circle"
                formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            </PieChart>
          </ResponsiveContainer>
        </Box>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <Box title={is2026?"Cumulative Manhour Build-up (2026)":"Cumulative Safe Manhour Trend"}>
          <ResponsiveContainer width="100%" height={170}>
            <AreaChart data={cumul} margin={{top:4,right:4,left:-10,bottom:0}}>
              <defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={T.emerald} stopOpacity={0.2}/>
                <stop offset="95%" stopColor={T.emerald} stopOpacity={0}/>
              </linearGradient></defs>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/>
              <YAxis {...AT} tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <Tooltip {...TT} formatter={v=>[`${v.toLocaleString()} hrs`]}/>
              <Area type="monotone" dataKey="v" stroke={T.emerald}
                fill="url(#cg)" strokeWidth={2} name="Cumulative Hrs"/>
            </AreaChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Manhour by Location">
          <ResponsiveContainer width="100%" height={170}>
            <BarChart data={byLoc} layout="vertical" margin={{top:0,right:20,left:80,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis type="number" {...AT} tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
              <YAxis type="category" dataKey="loc" {...AT}/>
              <Tooltip {...TT} formatter={v=>[`${v.toLocaleString()} hrs`]}/>
              <Bar dataKey="v" fill={T.teal} radius={[0,4,4,0]} name="Manhours"/>
            </BarChart>
          </ResponsiveContainer>
        </Box>
      </div>
    </div>
  );
}

// ─── PAGE: UAUC SUMMARY ──────────────────────────────────────
function UAUCSummary({m, fYear, fLoc}) {
  const dUC = [
    {name:"Unsafe Act (UA)",   value:m.ua, fill:T.amber},
    {name:"Unsafe Cond. (UC)", value:m.uc, fill:T.red},
    {name:"Safe Act (SA)",     value:m.sa, fill:T.emerald},
  ];
  const locD = RAW
    .filter(r=>(!fYear||r.y===fYear)&&(!fLoc||r.loc===fLoc))
    .map(r=>({name:r.loc.replace("Sepangar Bay Sabah","Sep. Bay").replace(" Sabah",""),
              total:r.sa+r.ua+r.uc}))
    .filter(r=>r.total>0).sort((a,b)=>b.total-a.total).slice(0,6);
  const checks = [
    {name:"PPE",               cnt:314},{name:"Workplace / Layout",  cnt:206},
    {name:"Good Observation",  cnt:78}, {name:"Good Attitude",       cnt:74},
    {name:"Unsafe Behaviour",  cnt:55}, {name:"Attitude",            cnt:37},
    {name:"Ergonomics",        cnt:32}, {name:"Housekeeping",        cnt:23},
    {name:"Equipment & Tool",  cnt:18}, {name:"Chemical Management", cnt:17},
  ].map(c=>({...c,cnt:Math.max(1,Math.round(c.cnt*(m.uauc/953||1)))}));
  const trend = [
    {p:"2023 Q1",sa:18,ua:32,uc:44},{p:"2023 Q3",sa:22,ua:38,uc:58},
    {p:"2024 Q1",sa:26,ua:44,uc:65},{p:"2024 Q3",sa:38,ua:70,uc:95},
    {p:"2025 Q1",sa:20,ua:38,uc:52},{p:"2025 Q3",sa:14,ua:28,uc:38},
  ].map(d=>({...d,
    sa:Math.round(d.sa*(m.sa/118||1)),
    ua:Math.round(d.ua*(m.ua/250||1)),
    uc:Math.round(d.uc*(m.uc/390||1)),
  }));
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Total Submissions"    value={m.uauc.toLocaleString()}                             sub="All observations logged"               col={T.teal}   Icon={ClipboardCheck}/>
        <KCard label="Unsafe Act (UA)"      value={m.ua.toLocaleString()}                              sub={`${m.uauc>0?Math.round(m.ua/m.uauc*100):0}% of total`} col={T.amber} Icon={AlertTriangle}/>
        <KCard label="Unsafe Condition (UC)"value={m.uc.toLocaleString()}                              sub={`${m.uauc>0?Math.round(m.uc/m.uauc*100):0}% of total`} col={T.red}   Icon={AlertCircle}/>
        <KCard label="Safe Act (SA)"        value={m.sa.toLocaleString()}                              sub={`${m.uauc>0?Math.round(m.sa/m.uauc*100):0}% of total`} col={T.emerald}Icon={CheckCircle}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
        <Box title="Classification Breakdown">
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={dUC} cx="50%" cy="44%" innerRadius={52} outerRadius={78}
                dataKey="value" paddingAngle={3}>
                {dUC.map((e,i)=><Cell key={i} fill={e.fill}/>)}
              </Pie>
              <Tooltip {...TT}/>
              <Legend iconSize={8} iconType="circle"
                formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            </PieChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Volume by Location">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={locD} layout="vertical" margin={{top:0,right:20,left:80,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis type="number" {...AT}/><YAxis type="category" dataKey="name" {...AT}/>
              <Tooltip {...TT}/>
              <Bar dataKey="total" fill={T.teal} radius={[0,4,4,0]} name="Observations"/>
            </BarChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Top Checklist Categories">
          <div style={{display:"flex",flexDirection:"column",gap:8,maxHeight:200,overflowY:"auto"}}>
            {checks.map(item=>(
              <div key={item.name} style={{display:"flex",alignItems:"center",gap:8}}>
                <div style={{fontSize:9,color:T.t2,width:120,flexShrink:0,
                  overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.name}</div>
                <div style={{flex:1,height:5,borderRadius:3,background:T.t4}}>
                  <div style={{height:"100%",borderRadius:3,
                    width:`${(item.cnt/checks[0].cnt)*100}%`,background:T.teal}}/>
                </div>
                <div style={{fontSize:9,color:T.t3,width:24,textAlign:"right",flexShrink:0}}>{item.cnt}</div>
              </div>
            ))}
          </div>
        </Box>
      </div>
      <Box title="UAUC Observation Trend — Quarterly">
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={trend} margin={{top:4,right:4,left:-20,bottom:0}}>
            <defs>
              {[["eg",T.emerald],["ug",T.amber],["rg",T.red]].map(([id,c])=>(
                <linearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={c} stopOpacity={0.18}/>
                  <stop offset="95%" stopColor={c} stopOpacity={0}/>
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid {...GR}/><XAxis dataKey="p" {...AT}/><YAxis {...AT}/>
            <Tooltip {...TT}/>
            <Legend iconSize={8} formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            <Area type="monotone" dataKey="sa" stroke={T.emerald} fill="url(#eg)" strokeWidth={2} name="Safe Act"/>
            <Area type="monotone" dataKey="ua" stroke={T.amber}   fill="url(#ug)" strokeWidth={2} name="Unsafe Act"/>
            <Area type="monotone" dataKey="uc" stroke={T.red}     fill="url(#rg)" strokeWidth={2} name="Unsafe Condition"/>
          </AreaChart>
        </ResponsiveContainer>
      </Box>
    </div>
  );
}

// ─── PAGE: AUDIT & INSPECTION ────────────────────────────────
function AuditInspection({m, fYear, fLoc}) {
  const auditFilt = AUDIT_REC.filter(r=>(!fYear||r.y===fYear)&&(!fLoc||r.loc===fLoc));
  const locBar = RAW
    .filter(r=>(!fYear||r.y===fYear)&&(!fLoc||r.loc===fLoc))
    .map(r=>({
      loc:r.loc.replace("Sepangar Bay Sabah","Sep. Bay")
               .replace(" Terengganu","").replace(" Kedah","").replace(" Sabah",""),
      n:r.aud
    })).filter(r=>r.n>0).sort((a,b)=>b.n-a.n).slice(0,6);
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:16}}>
        <KCard label="Total Inspections"       value={m.aud}              sub="Period total"             col={T.teal}                      Icon={ClipboardCheck}/>
        <KCard label="Cases Closed"            value={m.cAud}             sub={`${m.audCl}% closure rate`} col={T.emerald}                 Icon={CheckCircle}/>
        <KCard label="Total Findings"          value={m.find}             sub="All locations"            col={T.amber}                     Icon={AlertCircle}/>
        <KCard label="Corrective Actions"      value={m.ca}               sub="Raised and tracked"       col={T.sky}                       Icon={Target}/>
        <KCard label="Audit Plan Completion"   value={`${m.audCl}%`}      sub="YTD progress"             col={m.audCl>=70?T.emerald:T.amber} Icon={BarChart2}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
        <Box title="Audit Count by Location">
          <ResponsiveContainer width="100%" height={185}>
            <BarChart data={locBar} layout="vertical" margin={{top:0,right:20,left:72,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis type="number" {...AT}/>
              <YAxis type="category" dataKey="loc" {...AT}/>
              <Tooltip {...TT}/><Bar dataKey="n" fill={T.teal} radius={[0,4,4,0]} name="Audits"/>
            </BarChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Corrective Action Status">
          <ResponsiveContainer width="100%" height={185}>
            <PieChart>
              <Pie data={[
                {name:"Open",   value:Math.max(0,m.find-m.ca), fill:T.red},
                {name:"Closed", value:m.ca,                    fill:T.emerald},
              ]} cx="50%" cy="45%" innerRadius={50} outerRadius={75} dataKey="value" paddingAngle={3}>
                {[T.red,T.emerald].map((f,i)=><Cell key={i} fill={f}/>)}
              </Pie>
              <Tooltip {...TT}/>
              <Legend iconSize={8} iconType="circle"
                formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            </PieChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Audit Closure Progress">
          <div style={{display:"flex",flexDirection:"column",gap:16,paddingTop:8}}>
            {[
              ["Inspections Closed",  m.cAud,                              Math.max(m.aud,1),  T.teal],
              ["Findings Resolved",   m.ca,                                Math.max(m.find,1), T.emerald],
              ["Audit Plan Progress", Math.round(m.aud*m.audCl/100),       Math.max(m.aud,1),  T.sky],
            ].map(([lbl,done,total,col])=>(
              <div key={lbl}>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:5}}>
                  <span style={{fontSize:11,color:T.t2}}>{lbl}</span>
                  <span style={{fontSize:11,fontWeight:600,color:col,fontFamily:"'IBM Plex Mono',monospace"}}>
                    {Math.round(done/total*100)}%
                  </span>
                </div>
                <div style={{height:8,borderRadius:4,background:T.t4,overflow:"hidden"}}>
                  <div style={{height:"100%",borderRadius:4,
                    width:`${Math.min(100,done/total*100)}%`,
                    background:col,transition:"width 0.5s"}}/>
                </div>
              </div>
            ))}
          </div>
        </Box>
      </div>
      <Box title="Audit Report Details">
        <DataTable
          cols={["No","Year","Date","Location","Area","Type","PIC","Finding","Inspection","Report"]}
          data={auditFilt}
          renderRow={r=>[
            td(r.no,{color:T.teal,fontFamily:"'IBM Plex Mono',monospace"}),
            td(r.y,{color:T.t3}),td(r.date,{whiteSpace:"nowrap"}),
            td(r.loc,{color:T.t1,whiteSpace:"nowrap"}),td(r.area),td(r.type),
            td(r.pic,{whiteSpace:"nowrap"}),
            td(r.finding,{maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}),
            <td key="i"  style={{padding:"7px 10px"}}><Bdg s={r.insp}/></td>,
            <td key="re" style={{padding:"7px 10px"}}><Bdg s={r.rep}/></td>,
          ]}
        />
      </Box>
    </div>
  );
}

// ─── PAGE: INCIDENT REPORTING (view-only) ────────────────────
function IncidentReporting({m, fYear, fLoc}) {
  const incFilt = INCIDENT_REC.filter(r=>(!fYear||r.y===fYear)&&(!fLoc||r.loc===fLoc));
  const byType  = ["First Aid Case","Medical Treatment Case","Near Miss","Lost Time Injury"]
    .map(t=>({type:t,count:incFilt.filter(r=>r.type===t).length}));
  const tl = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct"]
    .map(mo=>({m:mo,n:incFilt.filter(r=>r.date.includes(mo.slice(0,3))).length}));
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Total Incidents" value={incFilt.length}  sub="Recorded in period"      col={T.amber}   Icon={AlertTriangle}/>
        <KCard label="First Aid Cases" value={m.fac}           sub="Low severity"             col={T.amber}   Icon={Heart}/>
        <KCard label="Near Misses"     value={m.nm}            sub="Reported observations"    col={T.amber}   Icon={Eye}/>
        <KCard label="Safe Days"       value={m.safeDays}      sub="Without LTI"              col={T.emerald} Icon={Shield}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <Box title="Incident Type Breakdown">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={byType} layout="vertical" margin={{top:0,right:20,left:135,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis type="number" {...AT} allowDecimals={false}/>
              <YAxis type="category" dataKey="type" {...AT}/>
              <Tooltip {...TT}/><Bar dataKey="count" fill={T.amber} radius={[0,4,4,0]} name="Incidents"/>
            </BarChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Incident Timeline — Monthly">
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={tl} margin={{top:4,right:4,left:-30,bottom:0}}>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/>
              <YAxis {...AT} allowDecimals={false}/>
              <Tooltip {...TT}/>
              <Line type="monotone" dataKey="n" stroke={T.amber} strokeWidth={2}
                dot={{fill:T.amber,r:4}} name="Incidents"/>
            </LineChart>
          </ResponsiveContainer>
        </Box>
      </div>
      <Box title="Incident Register">
        <DataTable
          cols={["Incident ID","Year","Date","Location","Type","Severity","Status","Description","Investigator"]}
          data={incFilt}
          renderRow={r=>[
            td(r.id,{color:T.teal,fontFamily:"'IBM Plex Mono',monospace",fontSize:10,whiteSpace:"nowrap"}),
            td(r.y,{color:T.t3}),td(r.date,{whiteSpace:"nowrap"}),
            td(r.loc,{color:T.t1,whiteSpace:"nowrap"}),td(r.type,{whiteSpace:"nowrap"}),
            <td key="sev" style={{padding:"7px 10px"}}><Bdg s={r.sev}/></td>,
            <td key="st"  style={{padding:"7px 10px"}}><Bdg s={r.status}/></td>,
            td(r.desc,{maxWidth:220,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}),
            td(r.inv,{color:T.t1,whiteSpace:"nowrap"}),
          ]}
        />
      </Box>
    </div>
  );
}

// ─── PAGE: TRAINING & COMPETENCY ─────────────────────────────

// ── TRAINING MATRIX — Lenog Engineering ──────────────────────
// Source: Training_Matrix_v3_revised_compulsory_optional.xlsx
// C = Compulsory  |  O = Optional  |  '' = Not Required

const MATRIX_ROLES = ["Project Engineer", "Project Civil Engineer", "Project Supervisor", "Mechanical Supervisor", "Mechanical Technician", "Instrument Technician", "Piping Inspector", "Painting Supervisor", "Painting Inspector", "Scaffolding Supervisor", "Scaffolding Inspector", "Insulation Inspector", "Site Safety Supervisor", "Fire Watch", "Warehouse Supervisor"];

const MATRIX_MODULES = [
  {k:'Inhouse Safety Induction',s:'Site Induction',g:'SITE ACCESS & INDUCTION'},
  {k:'Oil & Gas Safety Passport (OGSP)',s:'OGSP',g:'SITE ACCESS & INDUCTION'},
  {k:'CIDB Green Card',s:'CIDB Green Card',g:'SITE ACCESS & INDUCTION'},
  {k:'General Medical Examination',s:'Medical Exam',g:'MEDICAL FITNESS'},
  {k:'Permit To Work (PTW) – Applicant / AWL',s:'PTW (Applicant)',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Job Safety Analysis (JSA / HIRARC)',s:'JSA / HIRARC',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Basic Fire Fighting (BFF)',s:'Basic Fire Fighting',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Basic Life Support / CPR-AED',s:'CPR-AED',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Process Safety Management (PSM)',s:'PSM',g:'TECHNICAL & INTEGRITY'},
  {k:'HAZID / HAZOP Awareness',s:'HAZID / HAZOP',g:'TECHNICAL & INTEGRITY'},
  {k:'Pressure Equipment Integrity Awareness',s:'Pressure Equip Integrity',g:'TECHNICAL & INTEGRITY'},
  {k:'SAP / CMMS System User',s:'SAP / CMMS User',g:'SYSTEMS & PLANNING'},
  {k:'Incident Investigation & Root Cause Analysis',s:'Incident Investigation',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Behaviour Based Safety (BBS)',s:'BBS',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Medical – Working At Height',s:'Medical: WAH',g:'MEDICAL FITNESS'},
  {k:'Working At Height (WAH)',s:'WAH Certification',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding – Level 1 (DOSH)',s:'Scaffolding L1',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'High Pressure Water Jetting Safety',s:'HP Water Jetting',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Welding & Fabrication Safety',s:'Welding Safety',g:'TECHNICAL & INTEGRITY'},
  {k:'Permit To Work (PTW) – Receiving Authority (RA)',s:'PTW (RA)',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Emergency Response Plan (ERP) Awareness',s:'ERP Awareness',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'H2S Awareness & Escape',s:'H2S Awareness',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Quality Management System (ISO 9001)',s:'QMS (ISO 9001)',g:'SYSTEMS & PLANNING'},
  {k:'HSE Leadership & Supervision',s:'HSE Leadership',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Medical – Confined Space',s:'Medical: CS',g:'MEDICAL FITNESS'},
  {k:'Fit Test – Respiratory (RPE)',s:'Fit Test (RPE)',g:'MEDICAL FITNESS'},
  {k:'Authorised Entry & Standby Person (AESP)',s:'AESP',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Rigging and Slinging',s:'Rigging & Slinging',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Confined Space Entry – Authorized Entrant',s:'CS Entry (Entrant)',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Hazardous Chemical Handling (CLASS 2013)',s:'HAZMAT (CLASS)',g:'CONFINED SPACE & CHEMICAL'},
  {k:'COSHH / Chemical Safety',s:'COSHH / Chem Safety',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Mechanical Integrity & Inspection',s:'Mechanical Integrity',g:'TECHNICAL & INTEGRITY'},
  {k:'Audiometric / Hearing Test',s:'Audiometric Test',g:'MEDICAL FITNESS'},
  {k:'Instrumentation & Control Awareness',s:'Instrument & Control',g:'TECHNICAL & INTEGRITY'},
  {k:'Corrosion Management Awareness',s:'Corrosion Mgmt',g:'TECHNICAL & INTEGRITY'},
  {k:'Non-Destructive Testing (NDT) Awareness',s:'NDT Awareness',g:'TECHNICAL & INTEGRITY'},
  {k:'Medical – Colour Perception',s:'Medical: Colour',g:'MEDICAL FITNESS'},
  {k:'Surface Preparation & Blasting Safety',s:'Surface Prep & Blasting',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Coating / Paint Application Safety',s:'Coating/Paint Safety',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Abrasive Blasting Competency',s:'Abrasive Blasting',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Chemical Health Risk Assessment (CHRA)',s:'CHRA',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'},
  {k:'Coating Inspection – NACE CIP Level 1',s:'NACE CIP Level 1',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Scaffolding – Level 2 (DOSH)',s:'Scaffolding L2',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding – Level 3 (DOSH)',s:'Scaffolding L3',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding Erection & Dismantling – Basic',s:'Scaffolding Basic',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffolding Competency – Work Leader (L2/L3)',s:'Scaffolding Work Leader',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffold Tag / Colour Coding System',s:'Scaffold Tag System',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffolding Inspector Certification (DOSH)',s:'Scaffolding Inspector (DOSH)',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Thermal Insulation Fundamentals',s:'Insulation Fundamentals',g:'INSULATION DISCIPLINE'},
  {k:'Cold Insulation Application Safety',s:'Cold Insulation Safety',g:'INSULATION DISCIPLINE'},
  {k:'Insulation Material Handling (Rockwool/CaSi)',s:'Insulation Material Handling',g:'INSULATION DISCIPLINE'},
  {k:'Insulation Inspector Certification',s:'Insulation Inspector Cert',g:'INSULATION DISCIPLINE'},
  {k:'Hot Work / Insulation Removal Safety',s:'Hot Work / Insulation',g:'INSULATION DISCIPLINE'},
  {k:'Authorised Gas Tester (AGT)',s:'AGT',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Industrial Hygiene Awareness',s:'Industrial Hygiene',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'},
  {k:'Waste Management & Environmental Compliance',s:'Waste Mgmt / Env.',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'}
];

const MATRIX_DATA = [
  {role:'Project Engineer',cReq:9,oReq:5,row:["C","C","C","C","C","C","O","O","C","C","C","O","O","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Project Civil Engineer',cReq:11,oReq:7,row:["C","C","C","C","C","C","O","O","C","C","","O","O","O","C","C","O","O","C","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Project Supervisor',cReq:10,oReq:6,row:["C","C","C","C","C","C","O","O","","O","","","C","O","","","","","","C","O","C","O","C","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Mechanical Supervisor',cReq:13,oReq:6,row:["C","C","C","C","C","C","","","","","","","C","","C","C","","","","C","","","","C","C","O","O","O","C","O","O","O","","","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Mechanical Technician',cReq:10,oReq:6,row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","O","O","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Instrument Technician',cReq:10,oReq:6,row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","O","","","C","O","O","","C","O","O","","C","O","","","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Piping Inspector',cReq:8,oReq:7,row:["C","C","C","C","","C","O","","","","O","","","","","","","","O","","","C","","","C","","O","","C","","","O","","","O","O","","","","","","","","","","","","","","","","","","","",""]},
  {role:'Painting Supervisor',cReq:13,oReq:7,row:["C","C","C","C","C","C","","","","","","","C","","C","C","","","","C","","","","C","","O","","","","O","O","","","","O","","O","C","C","O","O","","","","","","","","","","","","","","",""]},
  {role:'Painting Inspector',cReq:10,oReq:7,row:["C","C","O","C","","C","","","","","","","","","C","C","","","","","","","","","C","","","","C","O","","","","","O","","O","C","C","O","O","O","","","","","","","","","","","","","",""]},
  {role:'Scaffolding Supervisor',cReq:13,oReq:6,row:["C","C","C","C","C","C","","","","","","","C","O","C","C","C","","","C","","","","C","","","","","","","","","","","","","","","","","","","O","O","C","O","O","O","","","","","","","",""]},
  {role:'Scaffolding Inspector',cReq:10,oReq:6,row:["C","C","O","C","","C","","","","","","","","","C","C","C","","","","","","","","C","","","","C","","","","O","","","","","","","","","","O","O","C","","O","O","","","","","","","",""]},
  {role:'Insulation Inspector',cReq:10,oReq:6,row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","O","","","C","","","","C","","","","","","O","","","","","","","","","","","","","","C","O","O","O","O","","",""]},
  {role:'Site Safety Supervisor',cReq:12,oReq:6,row:["C","C","C","C","C","C","","","O","O","","","","","","","","","","C","","","","","C","O","C","","C","C","","","","","","","","","","","O","","","","","","","","","","","","","C","O","O"]},
  {role:'Fire Watch',cReq:9,oReq:5,row:["C","C","C","C","O","C","","","","","","","","","","","","","","","","","","","C","","C","","C","O","O","","","","","","","","","","","","","","","","","","","","","","","C","O","O"]},
  {role:'Warehouse Supervisor',cReq:6,oReq:4,row:["C","C","","C","C","C","O","","","","","O","","","","","","","","C","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"]},
];


// ── PER-PERSON TRAINING MATRIX ───────────────────────────────
// 43 personnel × 56 modules. Status: '' = not required,
// 'C' = completed (compulsory), 'O' = completed (optional),
// 'E' = expiring (compulsory), 'P' = expiring (optional),
// 'X' = expired (compulsory), 'Q' = expired (optional)

const PM_MODULES = [
  {k:'Inhouse Safety Induction',s:'Site Induction',g:'SITE ACCESS & INDUCTION'},
  {k:'Oil & Gas Safety Passport (OGSP)',s:'OGSP',g:'SITE ACCESS & INDUCTION'},
  {k:'CIDB Green Card',s:'CIDB Green Card',g:'SITE ACCESS & INDUCTION'},
  {k:'General Medical Examination',s:'Medical Exam',g:'MEDICAL FITNESS'},
  {k:'Permit To Work (PTW) – Applicant / AWL',s:'PTW (Applicant)',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Job Safety Analysis (JSA / HIRARC)',s:'JSA / HIRARC',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Basic Fire Fighting (BFF)',s:'Basic Fire Fighting',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Basic Life Support / CPR-AED',s:'CPR-AED',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Process Safety Management (PSM)',s:'PSM',g:'TECHNICAL & INTEGRITY'},
  {k:'HAZID / HAZOP Awareness',s:'HAZID / HAZOP',g:'TECHNICAL & INTEGRITY'},
  {k:'Pressure Equipment Integrity Awareness',s:'Pressure Equip.',g:'TECHNICAL & INTEGRITY'},
  {k:'SAP / CMMS System User',s:'SAP / CMMS',g:'SYSTEMS & PLANNING'},
  {k:'Incident Investigation & Root Cause Analysis',s:'Incident Inv.',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Behaviour Based Safety (BBS)',s:'BBS',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Medical – Working At Height',s:'Medical: WAH',g:'MEDICAL FITNESS'},
  {k:'Working At Height (WAH)',s:'WAH Cert.',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding – Level 1 (DOSH)',s:'Scaffolding L1',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'High Pressure Water Jetting Safety',s:'HP Water Jetting',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Welding & Fabrication Safety',s:'Welding Safety',g:'TECHNICAL & INTEGRITY'},
  {k:'Permit To Work (PTW) – Receiving Authority (RA)',s:'PTW (RA)',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Emergency Response Plan (ERP) Awareness',s:'ERP Awareness',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'H2S Awareness & Escape',s:'H2S Awareness',g:'EMERGENCY RESPONSE & FIRE'},
  {k:'Quality Management System (ISO 9001)',s:'QMS (ISO 9001)',g:'SYSTEMS & PLANNING'},
  {k:'HSE Leadership & Supervision',s:'HSE Leadership',g:'SUPERVISORY & LEADERSHIP'},
  {k:'Medical – Confined Space',s:'Medical: CS',g:'MEDICAL FITNESS'},
  {k:'Fit Test – Respiratory (RPE)',s:'Fit Test (RPE)',g:'MEDICAL FITNESS'},
  {k:'Authorised Entry & Standby Person (AESP)',s:'AESP',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Rigging and Slinging',s:'Rigging & Slinging',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Confined Space Entry – Authorized Entrant',s:'CS Entry',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Hazardous Chemical Handling (CLASS 2013)',s:'HAZMAT (CLASS)',g:'CONFINED SPACE & CHEMICAL'},
  {k:'COSHH / Chemical Safety',s:'COSHH / Chem',g:'CONFINED SPACE & CHEMICAL'},
  {k:'Mechanical Integrity & Inspection',s:'Mech. Integrity',g:'TECHNICAL & INTEGRITY'},
  {k:'Audiometric / Hearing Test',s:'Audiometric Test',g:'MEDICAL FITNESS'},
  {k:'Instrumentation & Control Awareness',s:'Instrument & Ctrl',g:'TECHNICAL & INTEGRITY'},
  {k:'Corrosion Management Awareness',s:'Corrosion Mgmt',g:'TECHNICAL & INTEGRITY'},
  {k:'Non-Destructive Testing (NDT) Awareness',s:'NDT Awareness',g:'TECHNICAL & INTEGRITY'},
  {k:'Medical – Colour Perception',s:'Medical: Colour',g:'MEDICAL FITNESS'},
  {k:'Surface Preparation & Blasting Safety',s:'Surface Prep',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Coating / Paint Application Safety',s:'Coating/Paint',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Abrasive Blasting Competency',s:'Abrasive Blasting',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Chemical Health Risk Assessment (CHRA)',s:'CHRA',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'},
  {k:'Coating Inspection – NACE CIP Level 1',s:'NACE CIP L1',g:'PAINTING & SURFACE PROTECTION'},
  {k:'Scaffolding – Level 2 (DOSH)',s:'Scaffolding L2',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding – Level 3 (DOSH)',s:'Scaffolding L3',g:'WORKING AT HEIGHT & LIFTING'},
  {k:'Scaffolding Erection & Dismantling – Basic',s:'Scaffolding Basic',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffolding Competency – Work Leader (L2/L3)',s:'Scaffold WL',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffold Tag / Colour Coding System',s:'Scaffold Tag',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Scaffolding Inspector Certification (DOSH)',s:'Scaffold Insp. (DOSH)',g:'SCAFFOLDING DISCIPLINE'},
  {k:'Thermal Insulation Fundamentals',s:'Insulation Fund.',g:'INSULATION DISCIPLINE'},
  {k:'Cold Insulation Application Safety',s:'Cold Insulation',g:'INSULATION DISCIPLINE'},
  {k:'Insulation Material Handling (Rockwool/CaSi)',s:'Insulation Mat.',g:'INSULATION DISCIPLINE'},
  {k:'Insulation Inspector Certification',s:'Insulation Insp.',g:'INSULATION DISCIPLINE'},
  {k:'Hot Work / Insulation Removal Safety',s:'Hot Work / Insul.',g:'INSULATION DISCIPLINE'},
  {k:'Authorised Gas Tester (AGT)',s:'AGT',g:'PERMIT TO WORK & SAFETY SYSTEM'},
  {k:'Industrial Hygiene Awareness',s:'Industrial Hygiene',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'},
  {k:'Waste Management & Environmental Compliance',s:'Waste Mgmt/Env.',g:'ENVIRONMENTAL & OCCUPATIONAL HEALTH'}
];

const PM_DATA = [
  {n:'Syasya Kamilia',r:'Electrical Engineer',l:'PCMSB Labuan',row:["C","C","C","E","C","C","O","O","C","C","C","O","O","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-03-13",1:"2025-05-17",2:"2025-03-26",3:"2026-06-06",4:"2025-07-03",5:"2023-09-30",6:"2025-08-20",7:"2025-03-04",8:"2023-11-01",9:"2024-10-20",10:"2024-05-22",11:"2023-12-17",12:"2023-11-30",13:"2024-05-14"}},
  {n:'Jessly Joshua Jasni',r:'Inspector Insulation',l:'PCMSB Labuan',row:["C","C","C","E","","C","","","","","","","","","C","X","","","","","","O","","","C","","","","C","","","","","","O","","","","","","","","","","","","","","C","O","O","O","P","","",""],dates:{0:"2023-11-08",1:"2024-02-28",2:"2024-03-24",3:"2026-06-04",5:"2023-08-28",14:"2023-09-01",15:"2026-02-08",21:"2023-07-28",24:"2024-10-15",28:"2023-06-18",34:"2023-12-19",48:"2025-04-13",49:"2025-06-14",50:"2024-08-01",51:"2024-01-10",52:"2026-06-02"}},
  {n:'Nul Ajen Bin Momoi',r:'Inspector Painting',l:'PCMSB Labuan',row:["C","C","P","C","","C","","","","","","","","","C","C","","","","","","","","","C","","","","C","O","","","","","P","","O","C","C","O","O","O","","","","","","","","","","","","","",""],dates:{0:"2023-11-14",1:"2024-05-24",2:"2026-07-04",3:"2023-09-15",5:"2025-08-19",14:"2024-07-24",15:"2024-12-28",24:"2024-09-30",28:"2025-10-04",29:"2025-02-14",34:"2026-06-26",36:"2025-11-09",37:"2024-09-07",38:"2025-04-22",39:"2024-11-10",40:"2024-05-18",41:"2025-08-26"}},
  {n:'Rolland Idi',r:'Scaffolding Inspector',l:'PCMSB Labuan',row:["C","C","O","C","","C","","","","","","","","","C","E","C","","","","","","","","C","","","","E","","","","O","","","","","","","","","","O","O","C","","O","O","","","","","","","",""],dates:{0:"2024-07-31",1:"2025-09-25",2:"2024-11-15",3:"2025-07-07",5:"2025-04-09",14:"2023-11-15",15:"2026-06-01",16:"2023-10-13",24:"2023-08-29",28:"2026-06-19",32:"2024-03-17",42:"2025-05-19",43:"2024-06-19",44:"2024-01-10",46:"2025-05-20",47:"2025-10-10"}},
  {n:'Kamran Bin Sabdullah',r:'Mechanical Technician',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","E","C","","","","","","","","","E","O","O","Q","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-07-31",1:"2024-09-13",2:"2025-08-25",3:"2024-09-07",5:"2024-02-08",14:"2026-05-27",15:"2025-06-23",24:"2026-06-10",25:"2024-02-23",26:"2025-11-11",27:"2026-02-06",28:"2024-12-14",29:"2025-06-30",30:"2024-05-30",31:"2024-09-27",32:"2025-04-25"}},
  {n:'J. Nasir Bin Atir',r:'Mechanical Technician',l:'PCMSB Labuan',row:["C","E","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","O","O","P","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-04-14",1:"2026-06-19",2:"2025-02-26",3:"2024-05-07",5:"2024-09-29",14:"2023-07-26",15:"2023-09-26",24:"2025-07-10",25:"2024-11-19",26:"2023-12-06",27:"2026-06-21",28:"2025-09-20",29:"2025-07-05",30:"2023-10-22",31:"2023-06-16",32:"2023-11-12"}},
  {n:'Azman Bin Jaafar',r:'Skill Mechanic',l:'PCMSB Labuan',row:["C","C","C","C","","E","","","","","","","","","C","C","","","","","","","","","C","O","P","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-09-24",1:"2025-07-12",2:"2025-08-10",3:"2025-07-18",5:"2026-05-31",14:"2025-01-17",15:"2025-05-22",24:"2025-05-19",25:"2024-09-23",26:"2026-05-31",27:"2025-04-18",28:"2024-04-21",29:"2024-12-25",30:"2023-09-19",31:"2024-06-23",32:"2023-08-22"}},
  {n:'Azman Bin Edris',r:'Sr Machinist',l:'PCMSB Labuan',row:["C","E","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","P","O","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-06-22",1:"2026-06-14",2:"2025-05-10",3:"2023-12-23",5:"2025-09-03",14:"2024-06-21",15:"2025-01-26",24:"2025-11-05",25:"2026-06-28",26:"2023-07-18",27:"2025-09-29",28:"2024-12-06",29:"2025-04-09",30:"2024-10-26",31:"2024-10-04",32:"2024-12-07"}},
  {n:'Mohammad Shafiee Bin Sanusi',r:'Sr Machinist',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","E","","","","","","","","","C","O","O","O","C","P","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-09-18",1:"2023-08-06",2:"2024-11-02",3:"2024-05-18",5:"2025-08-14",14:"2025-05-15",15:"2026-05-24",24:"2024-10-31",25:"2023-11-09",26:"2023-06-23",27:"2024-10-04",28:"2023-09-19",29:"2026-06-19",30:"2025-03-26",31:"2025-01-02",32:"2023-06-26"}},
  {n:'Zulfah Adlina Binti Ismet Zulkarnain',r:'Digital Focal',l:'PCMSB Labuan',row:["C","C","C","C","C","C","O","O","C","C","E","O","O","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-11-10",1:"2025-01-02",2:"2025-07-31",3:"2023-06-05",4:"2023-12-13",5:"2023-11-09",6:"2024-12-30",7:"2025-04-07",8:"2023-09-26",9:"2023-08-11",10:"2026-07-06",11:"2023-12-27",12:"2023-11-19",13:"2025-03-06"}},
  {n:'Mohamad Fikri Hazim Bin Mohd Johan',r:'Civil Engineer',l:'PCMSB Labuan',row:["C","C","E","C","C","C","O","O","C","C","","O","O","O","C","E","O","O","C","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-08-25",1:"2024-09-11",2:"2026-06-07",3:"2025-09-06",4:"2024-06-19",5:"2025-01-20",6:"2023-12-16",7:"2023-06-05",8:"2024-12-23",9:"2023-09-01",11:"2024-07-16",12:"2024-05-19",13:"2025-07-09",14:"2025-02-27",15:"2026-06-18",16:"2025-01-23",17:"2024-09-23",18:"2024-01-12"}},
  {n:'Eddie Salu Jr',r:'Site Safety Supervisor',l:'PCMSB Labuan',row:["C","C","C","C","C","E","","","O","O","","","","","","","","","","C","","","","","E","O","C","","C","C","","","","","","","","","","","O","","","","","","","","","","","","","C","O","O"],dates:{0:"2024-10-24",1:"2023-12-23",2:"2023-12-23",3:"2024-03-08",4:"2023-06-17",5:"2026-06-30",8:"2024-01-04",9:"2023-11-16",19:"2024-08-23",24:"2026-06-03",25:"2024-10-24",26:"2024-12-07",28:"2025-04-28",29:"2024-11-28",40:"2025-11-12",53:"2024-01-03",54:"2024-11-18",55:"2023-12-06"}},
  {n:'Bryan Lee',r:'APM Engineer',l:'PCMSB Labuan',row:["C","C","C","C","C","C","O","O","C","C","C","O","O","P","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-05-03",1:"2024-01-06",2:"2024-01-03",3:"2025-05-25",4:"2023-08-31",5:"2024-01-31",6:"2025-02-22",7:"2024-01-14",8:"2024-09-16",9:"2023-10-18",10:"2023-10-08",11:"2023-06-13",12:"2023-11-24",13:"2026-06-05"}},
  {n:'Zainuddin Zainal',r:'Skill Mechanic',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","O","O","P","E","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-10-03",1:"2025-11-13",2:"2025-07-24",3:"2024-06-21",5:"2024-05-21",14:"2025-04-23",15:"2025-11-15",24:"2024-05-31",25:"2025-01-03",26:"2023-12-29",27:"2026-07-08",28:"2026-06-01",29:"2024-06-11",30:"2023-09-05",31:"2023-08-14",32:"2024-08-19"}},
  {n:'Rozaiman Bin Hasar',r:'Skill Mechanic',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","P","O","O","E","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-06-29",1:"2023-10-22",2:"2024-09-16",3:"2024-07-25",5:"2024-04-22",14:"2024-05-22",15:"2024-02-14",24:"2024-02-21",25:"2026-07-10",26:"2024-02-09",27:"2023-07-20",28:"2026-07-09",29:"2024-03-06",30:"2023-09-21",31:"2025-01-26",32:"2025-04-25"}},
  {n:'Nazrinsah Bin Saidid',r:'Jr MATCO',l:'PCMSB Labuan',row:["C","E","","C","C","C","O","","","","","O","","","","","","","","C","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"],dates:{0:"2023-08-14",1:"2026-06-10",3:"2025-08-31",4:"2024-04-01",5:"2025-10-15",6:"2025-09-18",11:"2024-09-16",19:"2025-01-14",20:"2024-11-03",55:"2024-04-25"}},
  {n:'Mohd Fazil Bin Wazly',r:'Jr Warehouse',l:'PCMSB Labuan',row:["C","C","","C","C","C","O","","","","","O","","","","","","","","C","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","P"],dates:{0:"2024-04-07",1:"2025-01-18",3:"2025-05-02",4:"2023-10-04",5:"2025-08-06",6:"2023-06-16",11:"2023-08-27",19:"2024-10-08",20:"2024-10-04",55:"2026-07-11"}},
  {n:'Mohammad Azahari Bin Matzin',r:'Jr Warehouse',l:'PCMSB Labuan',row:["C","C","","C","C","C","Q","","","","","O","","","","","","","","E","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"],dates:{0:"2025-07-08",1:"2023-06-02",3:"2025-07-06",4:"2024-08-16",5:"2023-06-12",6:"2025-11-18",11:"2023-11-29",19:"2026-06-15",20:"2024-09-14",55:"2024-04-20"}},
  {n:'Amirullizam Bin Amil',r:'Welder',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","E","C","","","","","","","","","C","O","O","O","C","O","O","O","E","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-03-05",1:"2025-04-18",2:"2025-02-09",3:"2024-07-30",5:"2024-04-09",14:"2026-07-05",15:"2024-10-21",24:"2025-05-12",25:"2023-07-24",26:"2024-07-14",27:"2024-04-09",28:"2024-02-15",29:"2024-07-17",30:"2024-01-06",31:"2025-05-27",32:"2026-05-26"}},
  {n:'Bidiun Bin Ayun',r:'Skill Mechanic',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","P","O","O","C","O","O","P","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-11-01",1:"2025-07-22",2:"2024-12-14",3:"2023-08-24",5:"2024-06-29",14:"2025-09-04",15:"2024-12-08",24:"2024-01-16",25:"2026-07-07",26:"2025-11-12",27:"2024-04-12",28:"2023-12-21",29:"2024-05-20",30:"2025-02-08",31:"2026-07-01",32:"2025-11-04"}},
  {n:'Fadzli Saiman',r:'Receiving Authority',l:'PCMSB Labuan',row:["C","C","","C","C","C","O","","","","","P","","","","","","","","C","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"],dates:{0:"2025-02-22",1:"2025-05-31",3:"2025-06-30",4:"2024-03-24",5:"2025-09-29",6:"2024-10-06",11:"2026-05-24",19:"2025-09-29",20:"2024-12-01",55:"2024-06-11"}},
  {n:'Herwandior Bin Herman',r:'Helper',l:'PCMSB Labuan',row:["C","C","E","C","","C","","","","","","","","","C","C","","","","","","","","","C","O","P","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-07-13",1:"2024-08-24",2:"2026-05-25",3:"2023-12-05",5:"2023-09-15",14:"2024-09-15",15:"2025-03-26",24:"2023-08-15",25:"2025-05-07",26:"2026-05-29",27:"2024-07-08",28:"2025-05-25",29:"2025-02-10",30:"2025-02-07",31:"2024-01-14",32:"2024-11-08"}},
  {n:'Reey Johney',r:'Welder',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","E","","","","","","","","","C","Q","O","O","C","P","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-05-23",1:"2023-11-29",2:"2024-11-19",3:"2024-01-18",5:"2023-08-05",14:"2024-05-18",15:"2026-05-27",24:"2023-10-17",25:"2025-11-22",26:"2025-07-23",27:"2023-11-05",28:"2025-07-11",29:"2026-05-30",30:"2025-06-16",31:"2024-05-07",32:"2025-08-20"}},
  {n:'Mohd Haiqal Irfan Bin Asman',r:'Fire Watcher',l:'PCMSB Labuan',row:["C","C","C","C","O","C","","","","","","","","","","","","","","","","","","","C","","C","","E","O","Q","","","","","","","","","","","","","","","","","","","","","","","C","O","O"],dates:{0:"2024-10-24",1:"2025-05-30",2:"2024-11-19",3:"2023-06-09",4:"2023-09-07",5:"2023-11-13",24:"2025-03-24",26:"2024-02-26",28:"2026-06-29",29:"2023-09-30",30:"2025-12-09",53:"2025-06-05",54:"2024-12-03",55:"2023-09-17"}},
  {n:'Roger Bintang',r:'Pipe Fitter',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","C","O","O","P","C","P","O","O","X","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-08-27",1:"2025-05-08",2:"2025-01-06",3:"2025-05-17",5:"2023-10-22",14:"2025-07-26",15:"2025-06-19",24:"2024-06-26",25:"2024-01-28",26:"2024-06-01",27:"2026-07-07",28:"2025-11-04",29:"2026-06-05",30:"2024-10-27",31:"2023-12-19",32:"2026-04-20"}},
  {n:'Alihanafiah Amil',r:'Pipe Fitter',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","E","O","P","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-08-19",1:"2023-10-28",2:"2023-08-28",3:"2024-03-10",5:"2023-06-05",14:"2025-08-26",15:"2023-06-03",24:"2026-06-01",25:"2023-06-04",26:"2026-06-01",27:"2023-09-16",28:"2024-08-19",29:"2024-10-30",30:"2025-03-02",31:"2024-12-31",32:"2024-03-23"}},
  {n:'Asmadi Sarari',r:'Inspector Insulation',l:'PCMSB Labuan',row:["E","C","C","C","","X","","","","","","","","","C","C","","","","","","O","","","C","","","","C","","","","","","O","","","","","","","","","","","","","","C","P","O","O","O","","",""],dates:{0:"2026-06-01",1:"2025-07-04",2:"2025-11-05",3:"2025-01-28",5:"2025-12-23",14:"2025-01-18",15:"2025-01-23",21:"2025-07-13",24:"2024-06-30",28:"2024-09-05",34:"2023-08-19",48:"2025-09-03",49:"2026-05-24",50:"2024-11-19",51:"2025-06-02",52:"2024-03-05"}},
  {n:'Lawai Anak Mat',r:'Inspector Scaffolding',l:'PCMSB Labuan',row:["C","C","O","C","","C","","","","","","","","","C","C","C","","","","","","","","C","","","","C","","","","P","","","","","","","","","","O","O","C","","O","P","","","","","","","",""],dates:{0:"2024-12-17",1:"2023-08-15",2:"2023-07-22",3:"2025-10-12",5:"2024-10-27",14:"2023-08-06",15:"2025-02-12",16:"2024-03-02",24:"2025-03-29",28:"2024-05-04",32:"2026-05-31",42:"2023-12-07",43:"2023-12-27",44:"2025-10-29",46:"2023-09-26",47:"2026-06-09"}},
  {n:'Muhammad Nazri Bin Salleh',r:'Inspector Painting',l:'PCMSB Labuan',row:["C","C","O","C","","C","","","","","","","","","C","C","","","","","","","","","E","","","","C","O","","","","","O","","O","C","E","O","O","O","","","","","","","","","","","","","",""],dates:{0:"2025-05-22",1:"2024-05-29",2:"2024-09-26",3:"2025-09-22",5:"2025-04-13",14:"2025-03-14",15:"2024-01-23",24:"2026-06-07",28:"2025-06-02",29:"2023-07-07",34:"2024-04-15",36:"2025-08-12",37:"2024-08-28",38:"2026-05-22",39:"2024-04-16",40:"2025-10-18",41:"2023-07-13"}},
  {n:'Asroy Bin Asmara',r:'Instrument Technician',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","E","C","","","","","","O","","","C","O","P","","C","O","O","","C","O","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-01-13",1:"2025-09-15",2:"2025-03-01",3:"2025-05-13",5:"2024-04-02",14:"2026-07-09",15:"2024-09-02",21:"2025-06-17",24:"2025-11-13",25:"2024-01-27",26:"2026-05-24",28:"2024-06-19",29:"2024-10-07",30:"2024-08-17",32:"2025-09-02",33:"2025-05-31"}},
  {n:'Alvin Bin Asih',r:'Workshop Supervisor',l:'PCMSB Labuan',row:["C","C","C","C","C","C","","","","","","","C","","C","C","","","","C","","","","E","C","O","P","O","C","O","O","O","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-07-04",1:"2024-07-15",2:"2024-02-29",3:"2025-08-15",4:"2024-11-03",5:"2024-06-20",12:"2025-06-06",14:"2025-03-23",15:"2023-10-27",19:"2024-04-09",23:"2026-06-22",24:"2025-04-17",25:"2023-11-15",26:"2026-05-28",27:"2024-08-27",28:"2024-02-29",29:"2025-04-24",30:"2023-08-20",31:"2025-05-23"}},
  {n:'Azizan Bin Jino',r:'Fire Watcher',l:'PCMSB Labuan',row:["C","C","C","X","O","C","","","","","","","","","","","","","","","","","","","C","","C","","C","O","O","","","","","","","","","","","","","","","","","","","","","","","E","O","O"],dates:{0:"2025-05-24",1:"2023-07-09",2:"2023-12-15",3:"2026-03-10",4:"2025-05-29",5:"2024-01-19",24:"2024-06-06",26:"2023-12-29",28:"2023-08-20",29:"2024-06-18",30:"2023-06-09",53:"2026-06-25",54:"2025-08-29",55:"2025-03-21"}},
  {n:'Juary Bin Kitingon',r:'Welder',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","C","","","","","","","","","E","O","O","P","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2023-11-26",1:"2024-09-11",2:"2024-10-08",3:"2024-05-29",5:"2024-04-21",14:"2025-09-03",15:"2025-03-14",24:"2026-06-07",25:"2024-12-20",26:"2023-09-23",27:"2026-06-27",28:"2024-12-09",29:"2024-06-27",30:"2025-05-07",31:"2025-08-09",32:"2023-08-27"}},
  {n:'Mohd Faizal Bin Mustapa',r:'Site Coordinator',l:'PCMSB Labuan',row:["C","E","C","C","C","C","P","O","","O","","","C","O","","","","","","C","O","C","O","C","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-09-14",1:"2026-06-11",2:"2025-05-06",3:"2025-09-26",4:"2024-01-08",5:"2025-01-21",6:"2026-06-02",7:"2025-02-15",9:"2023-12-30",12:"2025-02-28",13:"2025-11-06",19:"2024-04-04",20:"2024-05-22",21:"2025-01-18",22:"2025-04-30",23:"2023-11-04"}},
  {n:'Mohd Harun Bin Ibnu',r:'Pipe Fitter',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","E","C","","","","","","","","","C","O","O","O","C","O","O","O","E","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-10-14",1:"2025-06-24",2:"2023-12-04",3:"2025-01-08",5:"2024-05-22",14:"2026-06-07",15:"2025-04-28",24:"2024-08-10",25:"2025-09-20",26:"2025-10-20",27:"2024-11-18",28:"2025-03-24",29:"2025-06-25",30:"2024-03-04",31:"2025-08-28",32:"2026-06-15"}},
  {n:'Mohd Kalid Al Walid John',r:'Technician',l:'PCMSB Labuan',row:["C","C","C","C","","C","","","","","","","","","C","X","","","","","","","","","C","O","O","P","C","O","O","P","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-03-11",1:"2024-05-14",2:"2025-06-12",3:"2023-09-10",5:"2025-09-02",14:"2025-10-25",15:"2026-05-07",24:"2025-05-20",25:"2025-04-14",26:"2025-04-03",27:"2026-06-12",28:"2024-02-20",29:"2025-02-27",30:"2023-09-30",31:"2026-05-26",32:"2024-01-26"}},
  {n:'Muhamad Yusri Bin Yussof',r:'Work Leader',l:'PCMSB Labuan',row:["C","C","C","E","C","C","Q","O","","O","","","C","P","","","","","","C","O","C","O","C","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-08-26",1:"2023-12-09",2:"2023-07-06",3:"2026-07-07",4:"2024-11-03",5:"2024-06-25",6:"2026-01-26",7:"2024-04-24",9:"2023-06-03",12:"2024-10-28",13:"2026-07-10",19:"2024-04-23",20:"2024-01-26",21:"2025-02-20",22:"2024-12-17",23:"2023-11-18"}},
  {n:'Rudy Roby @ Robin',r:'Helper',l:'PCMSB Labuan',row:["C","C","C","E","","E","","","","","","","","","C","C","","","","","","","","","C","O","O","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2024-05-22",1:"2025-03-12",2:"2025-09-12",3:"2026-05-24",5:"2026-06-05",14:"2025-02-16",15:"2024-12-18",24:"2024-02-20",25:"2025-08-04",26:"2025-02-12",27:"2023-06-03",28:"2025-01-06",29:"2024-02-19",30:"2024-02-16",31:"2025-03-13",32:"2025-04-13"}},
  {n:'Norman Bin Asun',r:'Site Safety Supervisor',l:'PCMSB Labuan',row:["C","C","C","C","C","C","","","O","O","","","","","","","","","","C","","","","","C","O","C","","C","C","","","","","","","","","","","P","","","","","","","","","","","","","C","P","O"],dates:{0:"2025-10-30",1:"2024-03-10",2:"2023-10-17",3:"2025-02-21",4:"2025-08-29",5:"2023-09-13",8:"2024-10-20",9:"2025-07-15",19:"2023-10-23",24:"2025-10-29",25:"2025-01-31",26:"2024-06-28",28:"2023-09-26",29:"2023-08-13",40:"2026-07-06",53:"2024-08-21",54:"2026-06-18",55:"2023-08-26"}},
  {n:'Loudy Bin Mohammad',r:'Jr Warehouse',l:'PCMSB Labuan',row:["C","C","","C","C","C","P","","","","","O","","","","","","","","C","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"],dates:{0:"2024-06-13",1:"2025-03-21",3:"2024-03-07",4:"2023-12-07",5:"2024-05-18",6:"2026-05-28",11:"2025-01-27",19:"2024-10-05",20:"2023-09-15",55:"2025-04-17"}},
  {n:'Riche Roby @ Robin',r:'Jr Warehouse',l:'PCMSB Labuan',row:["C","C","","C","C","E","O","","","","","O","","","","","","","","X","O","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","","O"],dates:{0:"2023-10-18",1:"2024-07-03",3:"2024-12-05",4:"2024-03-17",5:"2026-05-27",6:"2023-12-04",11:"2025-10-27",19:"2026-05-02",20:"2024-04-19",55:"2025-08-23"}},
  {n:'Seah Yong Zen Sabastine',r:'Piping Engineer',l:'PCMSB Labuan',row:["C","C","C","C","","C","O","","","","P","","","","","","","","O","","","C","","","C","","O","","C","","","O","","","P","O","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2025-05-04",1:"2024-09-09",2:"2024-01-08",3:"2024-01-13",5:"2024-03-26",6:"2024-04-03",10:"2026-05-23",18:"2025-10-27",21:"2025-07-15",24:"2023-08-21",26:"2024-12-23",28:"2025-04-07",31:"2025-04-22",34:"2026-07-03",35:"2024-01-31"}},
  {n:'Musimar Bin Musin',r:'Pipe Fitter',l:'PCMSB Labuan',row:["E","C","C","C","","C","","","","","","","","","C","E","","","","","","","","","C","O","O","O","C","O","O","O","C","","","","","","","","","","","","","","","","","","","","","","",""],dates:{0:"2026-06-09",1:"2025-05-13",2:"2023-07-12",3:"2025-07-01",5:"2023-08-01",14:"2023-09-16",15:"2026-07-05",24:"2025-01-27",25:"2025-05-19",26:"2023-11-25",27:"2024-09-17",28:"2025-08-01",29:"2025-01-03",30:"2023-07-08",31:"2025-05-11",32:"2023-10-09"}},
];

function TrainingCompetency() {
  const [tab,          setTab]          = React.useState('byName'); // byName | byRole
  const [activeGroup,  setActiveGroup]  = React.useState('ALL');
  const [activeStatus, setActiveStatus] = React.useState('ALL');   // ALL|C|E|X
  const [searchTerm,   setSearchTerm]   = React.useState('');
  const [hoveredMod,   setHoveredMod]   = React.useState(null);
  const [activeRoleG,  setActiveRoleG]  = React.useState('ALL');
  const [activeRoleT,  setActiveRoleT]  = React.useState('ALL');
  const [searchRole,   setSearchRole]   = React.useState('');

  // ── Status encoding helpers ────────────────────────────────
  // C=comp-done, O=opt-done, E=comp-expiring, P=opt-expiring, X=comp-expired, Q=opt-expired
  const IS_COMP   = v => v==='C'||v==='E'||v==='X';
  const IS_OPT    = v => v==='O'||v==='P'||v==='Q';
  const IS_DONE   = v => v==='C'||v==='O';
  const IS_EXP    = v => v==='E'||v==='P';
  const IS_DEAD   = v => v==='X'||v==='Q';
  const IS_REQ    = v => v !== '';

  const ST_COLOR  = {C:T.emerald,O:T.emerald,E:T.amber,P:T.amber,X:T.red,Q:T.red,'':T.t3};
  const ST_BG     = {C:'#05966918',O:'#05966912',E:'#D9770618',P:'#D9770610',X:'#DC262618',Q:'#DC262610','':'transparent'};
  const ST_LABEL  = {C:'Done',O:'Done (Opt)',E:'Expiring',P:'Expiring',X:'Expired',Q:'Expired','':''};
  const ST_BORDER = {C:`1px solid ${T.emerald}55`,O:`1px solid ${T.emerald}33`,E:'1px solid #D9770655',P:'1px solid #D9770633',X:'1px solid #DC262655',Q:'1px solid #DC262633','':'none'};

  const GROUP_COLORS = {
    'SITE ACCESS & INDUCTION':        {bg:'#0D948820',bd:'#0D9488'},
    'MEDICAL FITNESS':                {bg:'#0EA5E920',bd:'#0EA5E9'},
    'PERMIT TO WORK & SAFETY SYSTEM': {bg:'#8B5CF620',bd:'#8B5CF6'},
    'EMERGENCY RESPONSE & FIRE':      {bg:'#EF444420',bd:'#EF4444'},
    'WORKING AT HEIGHT & LIFTING':    {bg:'#F59E0B20',bd:'#F59E0B'},
    'CONFINED SPACE & CHEMICAL':      {bg:'#10B98120',bd:'#10B981'},
    'TECHNICAL & INTEGRITY':          {bg:'#64748B20',bd:'#64748B'},
    'PAINTING & SURFACE PROTECTION':  {bg:'#EC489920',bd:'#EC4899'},
    'SCAFFOLDING DISCIPLINE':         {bg:'#F9731620',bd:'#F97316'},
    'INSULATION DISCIPLINE':          {bg:'#06B6D420',bd:'#06B6D4'},
    'JOINT INTEGRITY':                {bg:'#84CC1620',bd:'#84CC16'},
    'SYSTEMS & PLANNING':             {bg:'#6366F120',bd:'#6366F1'},
    'SUPERVISORY & LEADERSHIP':       {bg:'#A8559B20',bd:'#A8559B'},
    'ENVIRONMENTAL & OCCUPATIONAL HEALTH':{bg:'#22C55E20',bd:'#22C55E'},
  };
  const gc = g => GROUP_COLORS[g] || {bg:'#94A3B820',bd:'#94A3B8'};

  // ── KPI counts ─────────────────────────────────────────────
  const allVals = PM_DATA.flatMap(p=>p.row.filter(v=>v!==''));
  const totalDone    = allVals.filter(IS_DONE).length;
  const totalExpiring= allVals.filter(IS_EXP).length;
  const totalExpired = allVals.filter(IS_DEAD).length;
  const pctComplete  = ((totalDone/(totalDone+totalExpiring+totalExpired))*100).toFixed(0);

  // ── BY-NAME: filtered mods & people ───────────────────────
  const allGroups = ['ALL',...Array.from(new Set(PM_MODULES.map(m=>m.g)))];
  const filtMods  = PM_MODULES.filter(m=>{
    if (activeGroup!=='ALL' && m.g!==activeGroup) return false;
    if (activeStatus!=='ALL') {
      const hasStatus = PM_DATA.some(p=>{
        const v = p.row[PM_MODULES.indexOf(m)];
        if (activeStatus==='C') return IS_DONE(v);
        if (activeStatus==='E') return IS_EXP(v);
        if (activeStatus==='X') return IS_DEAD(v);
        return true;
      });
      if (!hasStatus) return false;
    }
    return true;
  });
  const filtPeople = PM_DATA.filter(p=>
    !searchTerm || p.n.toLowerCase().includes(searchTerm.toLowerCase())
               || p.r.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // ── BY-ROLE: filtered mods & roles ────────────────────────
  const allRoleGroups = ['ALL',...Array.from(new Set(MATRIX_MODULES.map(m=>m.g)))];
  const filtRoleMods  = MATRIX_MODULES.filter(m=>{
    if (activeRoleG!=='ALL' && m.g!==activeRoleG) return false;
    if (activeRoleT!=='ALL') {
      const has = MATRIX_DATA.some(rd=>rd.row[MATRIX_MODULES.indexOf(m)]===activeRoleT);
      if (!has) return false;
    }
    return true;
  });
  const filtRoles = MATRIX_DATA.filter(rd=>
    !searchRole || rd.role.toLowerCase().includes(searchRole.toLowerCase())
  );

  const MatrixHeader = ({mods, groupColFn}) => (
    <thead style={{position:"sticky",top:0,zIndex:10}}>
      <tr>
        <th rowSpan={2} style={{background:T.surface,borderBottom:`2px solid ${T.border}`,
          borderRight:`1px solid ${T.border}`,padding:"8px 12px",textAlign:"left",
          verticalAlign:"bottom",fontSize:10,fontWeight:700,color:T.t2,
          position:"sticky",left:0,zIndex:11,minWidth:160}}>
          {tab==='byName'?'Name / Position':'Position / Role'}
        </th>
        {tab==='byName'&&<th rowSpan={2} style={{background:T.surface,borderBottom:`2px solid ${T.border}`,
          borderRight:`2px solid ${T.border}`,padding:"6px 8px",textAlign:"left",
          verticalAlign:"bottom",fontSize:9,fontWeight:700,color:T.t3,
          whiteSpace:"nowrap",minWidth:120}}>Role</th>}
        {tab==='byRole'&&<>
          <th rowSpan={2} style={{background:T.surface,borderBottom:`2px solid ${T.border}`,
            borderRight:`1px solid ${T.border}`,padding:"6px 4px",textAlign:"center",
            verticalAlign:"bottom",fontSize:9,fontWeight:700,color:T.teal,minWidth:44}}>Comp.</th>
          <th rowSpan={2} style={{background:T.surface,borderBottom:`2px solid ${T.border}`,
            borderRight:`2px solid ${T.border}`,padding:"6px 4px",textAlign:"center",
            verticalAlign:"bottom",fontSize:9,fontWeight:700,color:'#D97706',minWidth:36}}>Opt.</th>
        </>}
        {(()=>{
          const spans=[]; let i=0;
          while(i<mods.length){
            const grp=mods[i].g; let cnt=0;
            while(i+cnt<mods.length && mods[i+cnt].g===grp) cnt++;
            const s=groupColFn(grp);
            spans.push(<th key={grp+i} colSpan={cnt}
              style={{background:s.bg,borderBottom:`2px solid ${s.bd}`,
                borderLeft:`2px solid ${s.bd}`,borderRight:`2px solid ${s.bd}`,
                padding:"5px 4px",textAlign:"center",fontSize:8,fontWeight:700,
                color:s.bd,letterSpacing:"0.05em",textTransform:"uppercase",
                whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>
              {grp}
            </th>);
            i+=cnt;
          }
          return spans;
        })()}
      </tr>
      <tr>
        {mods.map((m,i)=>{
          const s=groupColFn(m.g);
          return <th key={i} title={m.k}
            onMouseEnter={()=>setHoveredMod(m.k)}
            onMouseLeave={()=>setHoveredMod(null)}
            style={{background:hoveredMod===m.k?`${s.bd}28`:s.bg,
              borderBottom:`2px solid ${s.bd}`,
              borderLeft:`1px solid ${s.bd}33`,borderRight:`1px solid ${s.bd}33`,
              padding:"2px 1px",textAlign:"center",verticalAlign:"bottom",
              fontSize:9,fontWeight:600,color:s.bd,cursor:"default",
              maxWidth:34,overflow:"hidden"}}>
            <div style={{writingMode:"vertical-rl",transform:"rotate(180deg)",
              height:100,display:"flex",alignItems:"center",justifyContent:"flex-end",
              paddingBottom:4,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",maxHeight:100}}>
              {m.s}
            </div>
          </th>;
        })}
      </tr>
    </thead>
  );

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>

      {/* ── KPI Row ─────────────────────────────────────────── */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Overall Completion"  value={`${pctComplete}%`}    sub={`${totalDone} modules completed`}     col={T.teal}   Icon={BadgeCheck}/>
        <KCard label="Expiring Soon"        value={totalExpiring}        sub="Renewal required within 60 days"      col={T.amber}  Icon={AlertCircle}/>
        <KCard label="Expired"              value={totalExpired}         sub="Immediate renewal needed"              col={T.red}    Icon={XCircle}/>
        <KCard label="Personnel Tracked"    value={PM_DATA.length}       sub={`Across ${PM_MODULES.length} modules`} col={T.sky}   Icon={Users}/>
      </div>

      {/* ── Tab bar ─────────────────────────────────────────── */}
      <div style={{display:"flex",gap:0,borderBottom:`2px solid ${T.border}`}}>
        {[['byName','By Manpower Name'],['byRole','By Position / Role']].map(([id,lbl])=>(
          <button key={id} onClick={()=>setTab(id)}
            style={{padding:"10px 24px",fontSize:12,fontWeight:tab===id?700:400,
              color:tab===id?T.teal:T.t3,background:"none",border:"none",cursor:"pointer",
              borderBottom:tab===id?`2px solid ${T.teal}`:"2px solid transparent",
              marginBottom:-2,transition:"all 0.15s"}}>
            {lbl}
          </button>
        ))}
      </div>

      {/* ── Legend ──────────────────────────────────────────── */}
      <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap",
        padding:"9px 14px",background:T.bg,borderRadius:10,border:`1px solid ${T.border}`}}>
        <span style={{fontSize:10,fontWeight:700,color:T.t3,textTransform:"uppercase",letterSpacing:"0.08em"}}>Legend</span>
        {tab==='byName'
          ? [['C','Completed (Comp.)',T.emerald],['O','Completed (Opt.)',T.emerald],
             ['E','Expiring (Comp.)','#D97706'],['P','Expiring (Opt.)','#D97706'],
             ['X','Expired (Comp.)',T.red],    ['Q','Expired (Opt.)',T.red],
             ['\u2013','Not Required',T.t3]].map(([sym,lbl,col])=>(
            <div key={sym} style={{display:"flex",alignItems:"center",gap:6}}>
              <span style={{width:22,height:20,borderRadius:4,fontSize:10,fontWeight:700,color:col,
                background:ST_BG[sym]||'transparent',border:ST_BORDER[sym]||'none',
                display:"flex",alignItems:"center",justifyContent:"center"}}>{sym}</span>
              <span style={{fontSize:10,color:T.t2}}>{lbl}</span>
            </div>
          ))
          : [['C','Compulsory',T.teal,'#0D948818'],['O','Optional','#D97706','#FEF3C720'],[' ','Not Required',T.t3,'transparent']].map(([sym,lbl,col,bg])=>(
            <div key={sym} style={{display:"flex",alignItems:"center",gap:6}}>
              <span style={{width:22,height:20,borderRadius:4,fontSize:10,fontWeight:700,color:col,
                background:bg,border:`1px solid ${col}44`,
                display:"flex",alignItems:"center",justifyContent:"center"}}>{sym}</span>
              <span style={{fontSize:10,color:T.t2}}>{lbl}</span>
            </div>
          ))
        }
      </div>

      {/* ── Filters ─────────────────────────────────────────── */}
      {tab==='byName' && (
        <Box title="Training Competency Matrix — By Manpower Name" noPad>
          <div style={{padding:"11px 14px",borderBottom:`1px solid ${T.border}`,
            display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
            <select value={activeGroup} onChange={e=>setActiveGroup(e.target.value)}
              style={{fontSize:11,padding:"5px 8px",border:`1px solid ${T.border}`,
                borderRadius:6,background:T.surface,color:T.t1,maxWidth:220}}>
              {allGroups.map(g=><option key={g} value={g}>{g==='ALL'?'All Groups':g}</option>)}
            </select>
            <div style={{display:"flex",gap:4}}>
              {[['ALL','All'],['C','Completed'],['E','Expiring'],['X','Expired']].map(([val,lbl])=>(
                <button key={val} onClick={()=>setActiveStatus(val)}
                  style={{fontSize:10,padding:"4px 11px",borderRadius:6,cursor:"pointer",
                    border:`1px solid ${activeStatus===val?T.teal:T.border}`,
                    background:activeStatus===val?`${T.teal}18`:T.surface,
                    color:activeStatus===val?T.teal:T.t2,fontWeight:activeStatus===val?700:400}}>
                  {lbl}
                </button>
              ))}
            </div>
            <div style={{display:"flex",alignItems:"center",gap:6,marginLeft:"auto"}}>
              <Search size={12} color={T.t3}/>
              <input placeholder="Search name or role..." value={searchTerm}
                onChange={e=>setSearchTerm(e.target.value)}
                style={{fontSize:11,padding:"5px 10px",border:`1px solid ${T.border}`,
                  borderRadius:6,background:T.surface,color:T.t1,width:190}}/>
            </div>
          </div>
          <div style={{overflowX:"auto",overflowY:"auto",maxHeight:600}}>
            <table style={{borderCollapse:"collapse",fontSize:10,minWidth:"100%",tableLayout:"fixed"}}>
              <colgroup>
                <col style={{width:160,minWidth:160}}/>
                <col style={{width:130,minWidth:130}}/>
                {filtMods.map((_,i)=><col key={i} style={{width:32,minWidth:32}}/>)}
              </colgroup>
              <MatrixHeader mods={filtMods} groupColFn={gc}/>
              <tbody>
                {filtPeople.map((p,ri)=>{
                  const hasBad = p.row.some(v=>IS_DEAD(v));
                  const hasWarn= p.row.some(v=>IS_EXP(v));
                  const rowBg  = hasBad?`${T.red}05`:hasWarn?`${T.amber}05`:T.surface;
                  return (
                    <tr key={ri} style={{borderBottom:`1px solid ${T.border}`,background:ri%2===0?rowBg:T.bg}}
                      onMouseEnter={e=>e.currentTarget.style.background=`${T.teal}08`}
                      onMouseLeave={e=>e.currentTarget.style.background=ri%2===0?rowBg:T.bg}>
                      <td style={{padding:"7px 10px",fontWeight:600,color:T.t1,whiteSpace:"nowrap",
                        borderRight:`1px solid ${T.border}`,position:"sticky",left:0,
                        background:ri%2===0?rowBg:T.bg,zIndex:2,fontSize:11}}>
                        {p.n}
                      </td>
                      <td style={{padding:"6px 8px",color:T.t2,whiteSpace:"nowrap",
                        borderRight:`2px solid ${T.border}`,fontSize:10}}>
                        {p.r}
                      </td>
                      {filtMods.map((m,ci)=>{
                        const mi  = PM_MODULES.indexOf(m);
                        const val = p.row[mi]||'';
                        const dt  = val ? (p.dates[mi]||'') : '';
                        const s   = gc(m.g);
                        const isHov = hoveredMod===m.k;
                        return (
                          <td key={ci}
                            title={val?`${p.n} — ${m.k}\nStatus: ${ST_LABEL[val]||val}\nDate: ${dt}`:''}
                            onMouseEnter={()=>setHoveredMod(m.k)}
                            onMouseLeave={()=>setHoveredMod(null)}
                            style={{padding:"3px 1px",textAlign:"center",
                              borderLeft:`1px solid ${s.bd}22`,
                              background:isHov?(val?ST_BG[val]:`${s.bd}12`):(val?ST_BG[val]:'transparent')}}>
                            {val?(
                              <span style={{display:"inline-flex",alignItems:"center",justifyContent:"center",
                                width:22,height:18,borderRadius:4,background:ST_BG[val],
                                border:ST_BORDER[val],color:ST_COLOR[val],fontSize:10,fontWeight:700}}>
                                {val}
                              </span>
                            ):(
                              <span style={{display:"inline-block",width:8,height:1,
                                background:T.border,borderRadius:1}}/>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{padding:"9px 14px",borderTop:`1px solid ${T.border}`,
            display:"flex",gap:20,alignItems:"center",background:T.bg,
            borderBottomLeftRadius:10,borderBottomRightRadius:10}}>
            <span style={{fontSize:10,color:T.t3}}>
              Showing <strong style={{color:T.t1}}>{filtPeople.length}</strong> personnel
              × <strong style={{color:T.t1}}>{filtMods.length}</strong> modules
            </span>
            <span style={{fontSize:10,color:T.t3,marginLeft:"auto"}}>
              Hover a cell for status details and date.
            </span>
          </div>
        </Box>
      )}

      {tab==='byRole' && (
        <Box title="Training Competency Matrix — By Position / Role" noPad>
          <div style={{padding:"11px 14px",borderBottom:`1px solid ${T.border}`,
            display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
            <select value={activeRoleG} onChange={e=>setActiveRoleG(e.target.value)}
              style={{fontSize:11,padding:"5px 8px",border:`1px solid ${T.border}`,
                borderRadius:6,background:T.surface,color:T.t1,maxWidth:220}}>
              {allRoleGroups.map(g=><option key={g} value={g}>{g==='ALL'?'All Groups':g}</option>)}
            </select>
            <div style={{display:"flex",gap:4}}>
              {[['ALL','All'],['C','Compulsory Only'],['O','Optional Only']].map(([val,lbl])=>(
                <button key={val} onClick={()=>setActiveRoleT(val)}
                  style={{fontSize:10,padding:"4px 11px",borderRadius:6,cursor:"pointer",
                    border:`1px solid ${activeRoleT===val?T.teal:T.border}`,
                    background:activeRoleT===val?`${T.teal}18`:T.surface,
                    color:activeRoleT===val?T.teal:T.t2,fontWeight:activeRoleT===val?700:400}}>
                  {lbl}
                </button>
              ))}
            </div>
            <div style={{display:"flex",alignItems:"center",gap:6,marginLeft:"auto"}}>
              <Search size={12} color={T.t3}/>
              <input placeholder="Search role..." value={searchRole}
                onChange={e=>setSearchRole(e.target.value)}
                style={{fontSize:11,padding:"5px 10px",border:`1px solid ${T.border}`,
                  borderRadius:6,background:T.surface,color:T.t1,width:170}}/>
            </div>
          </div>
          <div style={{overflowX:"auto",overflowY:"auto",maxHeight:600}}>
            <table style={{borderCollapse:"collapse",fontSize:10,minWidth:"100%",tableLayout:"fixed"}}>
              <colgroup>
                <col style={{width:175,minWidth:175}}/>
                <col style={{width:46}}/>
                <col style={{width:36}}/>
                {filtRoleMods.map((_,i)=><col key={i} style={{width:32,minWidth:32}}/>)}
              </colgroup>
              <MatrixHeader mods={filtRoleMods} groupColFn={gc}/>
              <tbody>
                {filtRoles.map((rd,ri)=>{
                  const cC = rd.row.filter(v=>v==='C').length;
                  const oC = rd.row.filter(v=>v==='O').length;
                  return (
                    <tr key={ri}
                      style={{borderBottom:`1px solid ${T.border}`,background:ri%2===0?T.surface:T.bg}}
                      onMouseEnter={e=>e.currentTarget.style.background=`${T.teal}08`}
                      onMouseLeave={e=>e.currentTarget.style.background=ri%2===0?T.surface:T.bg}>
                      <td style={{padding:"7px 12px",fontWeight:600,color:T.t1,whiteSpace:"nowrap",
                        borderRight:`1px solid ${T.border}`,position:"sticky",left:0,
                        background:ri%2===0?T.surface:T.bg,zIndex:2,fontSize:11}}>
                        {rd.role}
                      </td>
                      <td style={{padding:"5px 3px",textAlign:"center",borderRight:`1px solid ${T.border}`}}>
                        <span style={{fontSize:11,fontWeight:700,color:T.teal,
                          background:`${T.teal}15`,padding:"2px 6px",borderRadius:999}}>{cC}</span>
                      </td>
                      <td style={{padding:"5px 3px",textAlign:"center",borderRight:`2px solid ${T.border}`}}>
                        <span style={{fontSize:11,fontWeight:600,color:'#D97706',
                          background:'#FEF3C722',padding:"2px 5px",borderRadius:999}}>{oC}</span>
                      </td>
                      {filtRoleMods.map((m,ci)=>{
                        const mi  = MATRIX_MODULES.indexOf(m);
                        const val = rd.row[mi]||'';
                        const s   = gc(m.g);
                        const isHov = hoveredMod===m.k;
                        const cellBg = val==='C'?'#0D948818':val==='O'?'#F59E0B12':'transparent';
                        const cellCol= val==='C'?T.teal:val==='O'?'#D97706':T.t3;
                        const cellBd = val==='C'?`1px solid ${T.teal}55`:val==='O'?'1px solid #F59E0B55':'none';
                        return (
                          <td key={ci}
                            title={val?`${rd.role} — ${m.k} (${val==='C'?'Compulsory':'Optional'})`:''}
                            onMouseEnter={()=>setHoveredMod(m.k)}
                            onMouseLeave={()=>setHoveredMod(null)}
                            style={{padding:"3px 1px",textAlign:"center",
                              borderLeft:`1px solid ${s.bd}22`,
                              background:isHov?(val?cellBg:`${s.bd}12`):(val?cellBg:'transparent')}}>
                            {val&&<span style={{display:"inline-flex",alignItems:"center",
                              justifyContent:"center",width:22,height:18,borderRadius:4,
                              background:cellBg,border:cellBd,color:cellCol,
                              fontSize:10,fontWeight:700}}>{val}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{padding:"9px 14px",borderTop:`1px solid ${T.border}`,
            display:"flex",gap:20,background:T.bg,borderBottomLeftRadius:10,borderBottomRightRadius:10}}>
            <span style={{fontSize:10,color:T.t3}}>
              <strong>{filtRoles.length}</strong> positions × <strong>{filtRoleMods.length}</strong> modules
            </span>
          </div>
        </Box>
      )}

      {/* ── Expiry action list ─────────────────────────────────── */}
      {tab==='byName' && (()=>{
        const urgent = PM_DATA.flatMap(p=>
          PM_MODULES.map((m,mi)=>{
            const v=p.row[mi];
            if (!IS_EXP(v) && !IS_DEAD(v)) return null;
            return {name:p.n,role:p.r,module:m.s,status:IS_DEAD(v)?'expired':'expiring',date:p.dates[mi]||''};
          }).filter(Boolean)
        ).sort((a,b)=>a.status==='expired'?-1:1);
        if (!urgent.length) return null;
        return (
          <Box title={`Action Required — ${urgent.length} entries need attention`}>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(320px,1fr))",gap:8,maxHeight:280,overflowY:"auto"}}>
              {urgent.map((u,i)=>(
                <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                  padding:"8px 12px",borderRadius:8,
                  background:u.status==='expired'?T.redBg:T.amberBg,
                  border:`1px solid ${u.status==='expired'?T.red:T.amber}33`}}>
                  <div>
                    <div style={{fontSize:11,fontWeight:700,color:T.t1}}>{u.name}</div>
                    <div style={{fontSize:9,color:T.t3,marginTop:2}}>{u.module} · {u.role}</div>
                  </div>
                  <div style={{textAlign:"right",flexShrink:0}}>
                    <Bdg s={u.status==='expired'?'Expired':'Expiring'}/>
                    <div style={{fontSize:9,color:T.t3,marginTop:2}}>{u.date}</div>
                  </div>
                </div>
              ))}
            </div>
          </Box>
        );
      })()}
    </div>
  );
}

// ─── PAGE: RISK REGISTER ─────────────────────────────────────
function RiskRegister() {
  const matrix = Array.from({length:5},(_,si)=>
    Array.from({length:5},(_,li)=>({l:li+1,s:5-si,score:(li+1)*(5-si)}))
  );
  const rCol = s => s>=15?T.red:s>=8?T.amber:T.emerald;
  const rBg  = s => s>=15?T.redBg:s>=8?T.amberBg:T.emeraldBg;
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:16}}>
        <KCard label="Total Hazards"    value={RISK_DATA.length}                          sub="Active HIRARC register"       col={T.teal} Icon={Shield}/>
        <KCard label="High Risk Items"  value={RISK_DATA.filter(r=>r.level==="High").length}   sub="Require immediate controls"   col={T.red}  Icon={AlertTriangle}/>
        <KCard label="Medium Risk Items"value={RISK_DATA.filter(r=>r.level==="Medium").length} sub="Monitor and review regularly"  col={T.amber}Icon={AlertCircle}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"auto 1fr",gap:16}}>
        <Box title="Risk Matrix 5 x 5">
          <div style={{fontSize:9,color:T.t3,textAlign:"center",marginBottom:6}}>Likelihood</div>
          <div style={{display:"grid",gridTemplateColumns:"auto repeat(5,38px)",gap:3}}>
            <div/>
            {[1,2,3,4,5].map(n=>(
              <div key={n} style={{textAlign:"center",fontSize:9,color:T.t3,padding:"2px 0"}}>{n}</div>
            ))}
            {matrix.map((row,si)=>(
              <Fragment key={si}>
                <div style={{display:"flex",alignItems:"center",justifyContent:"flex-end",
                  paddingRight:8,fontSize:9,color:T.t3}}>{5-si}</div>
                {row.map((cell,li)=>{
                  const hit = RISK_DATA.some(r=>r.l===cell.l&&r.s===cell.s);
                  return (
                    <div key={li} style={{width:38,height:38,borderRadius:6,
                      display:"flex",alignItems:"center",justifyContent:"center",
                      fontSize:10,fontWeight:700,
                      background:hit?rBg(cell.score):T.bg,
                      color:hit?rCol(cell.score):T.t4,
                      border:`1px solid ${hit?`${rCol(cell.score)}55`:T.border}`,
                      transition:"all 0.2s"}}>
                      {cell.score}
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
          <div style={{fontSize:9,color:T.t3,textAlign:"center",marginTop:4}}>Severity</div>
          <div style={{display:"flex",flexDirection:"column",gap:4,marginTop:10}}>
            {[[T.red,"15 and above — High"],[T.amber,"8 to 14 — Medium"],[T.emerald,"Below 8 — Low"]].map(([c,lbl])=>(
              <div key={lbl} style={{display:"flex",alignItems:"center",gap:6}}>
                <span style={{width:8,height:8,borderRadius:2,background:c,display:"inline-block"}}/>
                <span style={{fontSize:9,color:T.t3}}>{lbl}</span>
              </div>
            ))}
          </div>
        </Box>
        <Box title="HIRARC Register">
          <DataTable
            cols={["ID","Activity","Hazard","L","S","Score","Risk Level","Status"]}
            data={RISK_DATA}
            renderRow={r=>{
              const sc=r.l*r.s;
              return [
                td(r.id,{color:T.teal,fontFamily:"'IBM Plex Mono',monospace",whiteSpace:"nowrap"}),
                td(r.act,{color:T.t1,whiteSpace:"nowrap"}),td(r.haz),
                td(r.l,{textAlign:"center",color:T.t1}),
                td(r.s,{textAlign:"center",color:T.t1}),
                <td key="sc" style={{padding:"7px 10px",textAlign:"center",fontWeight:700,
                  color:rCol(sc),fontFamily:"'IBM Plex Mono',monospace"}}>{sc}</td>,
                <td key="lev" style={{padding:"7px 10px"}}><Bdg s={r.level}/></td>,
                <td key="st"  style={{padding:"7px 10px"}}><Bdg s={r.status}/></td>,
              ];
            }}
          />
        </Box>
      </div>
    </div>
  );
}

// ─── PAGE: LEADING & LAGGING KPI ─────────────────────────────
function LeadingLaggingKPI({m, fYear}) {
  const months   = fYear==="2025"?10:12;
  const leadTrend = genMonthly(m.uauc, months, 3).map(r=>({
    m:r.m,
    tb:Math.round(r.v*0.06),
    insp:Math.round(r.v*0.016),
    tr:Math.round(r.v*0.004),
  }));
  const laggTrend = Array.from({length:months},(_,i)=>({
    m:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][i],
    fac:i===2?1:i===4?1:0,
    lti:0,
    trcf:i===2?0.14:i===4?0.12:0,
  }));
  const kpiTarget = [
    {name:"Toolbox Talk Compliance",  actual:92,  target:95, col:T.teal},
    {name:"UAUC Submission Rate",     actual:88,  target:80, col:T.emerald},
    {name:"Audit Plan Completion",    actual:m.audCl, target:90, col:m.audCl>=90?T.emerald:T.amber},
    {name:"Training Compliance",      actual:76,  target:95, col:T.red},
    {name:"Management Walkabout",     actual:85,  target:80, col:T.emerald},
    {name:"Incident Reporting",       actual:100, target:100,col:T.emerald},
  ];
  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Toolbox Talks YTD"    value={Math.round(m.uauc*0.06*months)}  sub="Across all worksites"      col={T.teal}   Icon={HardHat}/>
        <KCard label="Site Inspections YTD" value={m.aud}                            sub="Planned vs actual"         col={T.sky}    Icon={ClipboardCheck}/>
        <KCard label="UAUC Submissions"     value={m.uauc.toLocaleString()}           sub="Total observations"        col={T.violet} Icon={Eye}/>
        <KCard label="Safe Days"            value={m.safeDays}                        sub="Without LTI"               col={T.emerald}Icon={Shield}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <Box title="Leading KPI Trend">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={leadTrend} margin={{top:4,right:4,left:-20,bottom:0}}>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/><YAxis {...AT}/>
              <Tooltip {...TT}/>
              <Legend iconSize={8} formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
              <Bar dataKey="tb"   fill={T.teal}   name="Toolbox Talks" stackId="a"/>
              <Bar dataKey="insp" fill={T.sky}    name="Inspections"   stackId="a"/>
              <Bar dataKey="tr"   fill={T.violet} name="Training"      stackId="a" radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </Box>
        <Box title="Lagging KPI — Incident Rates">
          <ResponsiveContainer width="100%" height={210}>
            <ComposedChart data={laggTrend} margin={{top:4,right:4,left:-30,bottom:0}}>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/><YAxis {...AT}/>
              <Tooltip {...TT}/>
              <Legend iconSize={8} formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
              <Bar  dataKey="fac"  fill={T.amber}    name="First Aid Case"  radius={[4,4,0,0]}/>
              <Line dataKey="lti"  stroke={T.red}    strokeWidth={2} name="LTI"  dot={{r:4,fill:T.red}}/>
              <Line dataKey="trcf" stroke={T.sky}    strokeWidth={2} strokeDasharray="4 3"
                name="TRCF" dot={{r:3,fill:T.sky}}/>
            </ComposedChart>
          </ResponsiveContainer>
        </Box>
      </div>
      <Box title="KPI Target vs Actual">
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
          {kpiTarget.map(item=>(
            <div key={item.name} style={{background:T.bg,border:`1px solid ${T.border}`,
              borderRadius:10,padding:"12px 14px"}}>
              <div style={{fontSize:10,color:T.t2,marginBottom:8}}>{item.name}</div>
              <div style={{display:"flex",alignItems:"baseline",justifyContent:"space-between",marginBottom:6}}>
                <span style={{fontSize:20,fontWeight:700,color:item.col,
                  fontFamily:"'IBM Plex Mono',monospace"}}>{item.actual}%</span>
                <span style={{fontSize:9,color:T.t3}}>Target: {item.target}%</span>
              </div>
              <div style={{height:5,borderRadius:3,background:T.t4,overflow:"hidden"}}>
                <div style={{height:"100%",borderRadius:3,
                  width:`${Math.min(item.actual,100)}%`,
                  background:item.col,transition:"width 0.5s"}}/>
              </div>
            </div>
          ))}
        </div>
      </Box>
    </div>
  );
}

// ─── PAGE: PPE MANAGEMENT ────────────────────────────────────
function PPEManagement({fLoc}) {
  const [selItem,    setSelItem]    = useState("Safety Helmet");
  const [filterItem, setFilterItem] = useState("");
  const [filterStat, setFilterStat] = useState("");
  const [filterCond, setFilterCond] = useState("");
  const [search,     setSearch]     = useState("");

  const factor = fLoc ? (LOC_PPE_FACTOR[fLoc]||0.12) : 1;
  const ML     = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct"];

  // ── Derived stock metrics ─────────────────────────────────────
  const ppe = PPE_STOCK_BASE.map(r => {
    const stock    = Math.round(r.stock   * factor);
    const min      = Math.round(r.min     * factor);
    const reorder  = Math.round(r.reorder * factor);
    const usage    = r.usage.map(u => Math.max(1, Math.round(u * factor)));
    const avgUsage = Math.round(usage.reduce((a,b)=>a+b,0)/usage.length);
    const daysOut  = avgUsage > 0 ? Math.floor((stock / avgUsage) * 30) : 999;
    const status   = stock <= min ? "Critical" : stock <= reorder ? "Reorder" : "Adequate";
    const forecast = [
      {m:"Nov 2025", projected:Math.max(0, stock - avgUsage),   threshold:min},
      {m:"Dec 2025", projected:Math.max(0, stock - avgUsage*2), threshold:min},
      {m:"Jan 2026", projected:Math.max(0, stock - avgUsage*3), threshold:min},
    ];
    return {...r, stock, min, reorder, usage, avgUsage, daysOut, status, forecast};
  });

  const critical    = ppe.filter(r=>r.status==="Critical").length;
  const reorderN    = ppe.filter(r=>r.status==="Reorder").length;
  const totalIssued = ppe.reduce((a,r)=>a+r.usage.reduce((x,y)=>x+y,0),0);

  // ── Filtered stock register ───────────────────────────────────
  const stockFiltered = ppe
    .filter(r=>(!filterItem||r.item===filterItem)&&(!filterStat||r.status===filterStat));

  // ── Issuance register with filters + search ───────────────────
  const baseIso = fLoc
    ? PPE_ISSUANCE_REAL.filter(r => r.l === fLoc || r.l.includes(fLoc.split(' ')[0]))
    : PPE_ISSUANCE_REAL;

  const issuanceFiltered = baseIso.filter(r => {
    if (filterItem && r.i !== filterItem) return false;
    if (filterCond && r.c !== filterCond) return false;
    const q = search.toLowerCase();
    if (q && !r.n.toLowerCase().includes(q) &&
             !r.r.toLowerCase().includes(q) &&
             !r.l.toLowerCase().includes(q)  &&
             !r.i.toLowerCase().includes(q)) return false;
    return true;
  });

  const hasFilter = filterItem||filterStat||filterCond||search;

  // ── Real totals ─────────────────────────────────────────────
  const totalHolding = baseIso.length;
  const longUseCount = baseIso.filter(r => r.m >= 12).length;
  const poorCondCount= baseIso.filter(r => r.c === 'Poor' || r.c === 'Fair').length;

  // ── Monthly cost chart ───────────────────────────────────────
  const monthlyCostData = PPE_MONTHLY_LABELS.map((m,i)=>({m, cost: PPE_MONTHLY_COSTS[i]}));

  // ── Chart data ────────────────────────────────────────────────
  const stockChartData = ppe.map(r=>({
    name:r.item.replace("Ear Plug / Ear Muff","Ear Prot.")
               .replace("Full Face Respirator","FF Resp.")
               .replace("Chemical Suit","Chem. Suit")
               .replace("Safety Harness","Harness")
               .replace("Safety Goggles","Goggles")
               .replace("Safety Boots","Boots")
               .replace("Safety Helmet","Helmet")
               .replace("Safety Vest","Vest"),
    stock:r.stock, min:r.min, reorder:r.reorder,
  }));

  const selData    = ppe.find(r=>r.item===selItem)||ppe[0];
  const usageTrend = ML.map((m,i)=>({m, usage:selData.usage[i]||0}));
  const fcData     = [
    ...usageTrend.slice(-3).map(r=>({m:r.m,usage:r.usage,projected:null,threshold:null})),
    ...selData.forecast.map(r=>({m:r.m,usage:null,projected:r.projected,threshold:r.threshold})),
  ];

  const statusCol = {Critical:T.red, Reorder:T.amber, Adequate:T.emerald};
  const statusBg  = {Critical:T.redBg,Reorder:T.amberBg,Adequate:T.emeraldBg};
  const condCol   = {Good:T.emerald, Worn:T.amber, Replace:T.red};
  const condBg    = {Good:T.emeraldBg,Worn:T.amberBg,Replace:T.redBg};

  // ── Internal filter row component ─────────────────────────────
  const PFilter = ({label,value,options,onChange,placeholder}) => (
    <div style={{display:"flex",alignItems:"center",gap:6}}>
      <span style={{fontSize:10,color:T.t3,whiteSpace:"nowrap"}}>{label}</span>
      <div style={{position:"relative",display:"inline-flex",alignItems:"center"}}>
        <select value={value} onChange={e=>onChange(e.target.value)}
          style={{appearance:"none",WebkitAppearance:"none",
            background:value?T.tealBg:T.bg,border:`1px solid ${value?T.teal:T.border}`,
            borderRadius:8,padding:"4px 24px 4px 9px",color:value?T.tealDark:T.t2,
            fontSize:11,fontWeight:value?600:400,cursor:"pointer",outline:"none",
            minWidth:130,transition:"all 0.15s"}}>
          <option value="">{placeholder}</option>
          {options.map(o=><option key={o} value={o}>{o}</option>)}
        </select>
        <ChevronDown size={11} color={value?T.teal:T.t3}
          style={{position:"absolute",right:7,pointerEvents:"none"}}/>
      </div>
    </div>
  );

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>

      {/* ── KPI Row ──────────────────────────────────────────── */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Total SKUs Tracked"  value={ppe.length}                              sub="PPE item categories"               col={T.teal}   Icon={Package}/>
        <KCard label="Critical Stock"      value={critical}                                sub="Below minimum threshold"           col={T.red}    Icon={AlertTriangle}/>
        <KCard label="Currently Issued"    value={totalHolding.toLocaleString()}           sub={`${longUseCount} held 12+ months`} col={T.sky}    Icon={Users}/>
        <KCard label="Attention Needed"    value={poorCondCount}                           sub="Poor or Fair condition"            col={T.amber}  Icon={RefreshCw}/>
      </div>

      {/* ── Internal PPE Filter Bar ───────────────────────────── */}
      <div style={{display:"flex",alignItems:"center",gap:14,padding:"10px 14px",
        background:T.surface,border:`1px solid ${T.border}`,borderRadius:10,flexWrap:"wrap",
        boxShadow:"0 1px 3px rgba(0,0,0,0.04)"}}>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <Layers size={13} color={T.teal}/>
          <span style={{fontSize:10,fontWeight:600,color:T.t2,textTransform:"uppercase",
            letterSpacing:"0.08em"}}>PPE Filter</span>
        </div>
        <PFilter label="Item"      value={filterItem} onChange={setFilterItem}
          options={PPE_ITEMS_LIST} placeholder="All Items"/>
        <PFilter label="Stock Status" value={filterStat} onChange={setFilterStat}
          options={["Adequate","Reorder","Critical"]} placeholder="All Status"/>
        <PFilter label="Condition" value={filterCond} onChange={setFilterCond}
          options={["Good","Worn","Replace"]} placeholder="All Conditions"/>
        {/* Search box */}
        <div style={{display:"flex",alignItems:"center",gap:6,
          background:search?T.tealBg:T.bg,border:`1px solid ${search?T.teal:T.border}`,
          borderRadius:8,padding:"4px 10px",transition:"all 0.15s",flex:1,minWidth:180}}>
          <Search size={12} color={search?T.teal:T.t3}/>
          <input value={search} onChange={e=>setSearch(e.target.value)}
            placeholder="Search name, role, location, item..."
            style={{border:"none",outline:"none",background:"transparent",
              fontSize:11,color:T.t1,width:"100%","::placeholder":{color:T.t3}}}/>
          {search&&<button onClick={()=>setSearch("")}
            style={{background:"none",border:"none",cursor:"pointer",color:T.t3,
              display:"flex",alignItems:"center",padding:0}}>
            <XCircle size={12} color={T.t3}/>
          </button>}
        </div>
        {hasFilter&&(
          <button onClick={()=>{setFilterItem("");setFilterStat("");setFilterCond("");setSearch("");}}
            style={{display:"flex",alignItems:"center",gap:5,padding:"4px 12px",
              borderRadius:8,background:T.redBg,border:`1px solid ${T.red}44`,
              color:T.red,fontSize:10,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap"}}>
            <XCircle size={11}/> Reset
          </button>
        )}
      </div>

      {/* ── Stock Level Overview ──────────────────────────────── */}
      <Box title="Stock Level Overview — Current vs Thresholds">
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={stockChartData} margin={{top:4,right:4,left:-15,bottom:0}}>
            <CartesianGrid {...GR}/><XAxis dataKey="name" {...AT}/><YAxis {...AT}/>
            <Tooltip {...TT}/>
            <Legend iconSize={8} formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
            <Bar dataKey="stock"   fill={T.teal}  radius={[4,4,0,0]} name="Current Stock"/>
            <Bar dataKey="min"     fill={T.red}   radius={[4,4,0,0]} name="Min Threshold" fillOpacity={0.55}/>
            <Bar dataKey="reorder" fill={T.amber} radius={[4,4,0,0]} name="Reorder Point" fillOpacity={0.45}/>
          </BarChart>
        </ResponsiveContainer>
      </Box>

      {/* ── Usage Trend + Forecast ────────────────────────────── */}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <Box title="Monthly Usage Trend">
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
            <span style={{fontSize:10,color:T.t3}}>Item</span>
            <div style={{position:"relative",display:"inline-flex",alignItems:"center"}}>
              <select value={selItem} onChange={e=>setSelItem(e.target.value)}
                style={{appearance:"none",WebkitAppearance:"none",background:T.tealBg,
                  border:`1px solid ${T.teal}`,borderRadius:8,
                  padding:"4px 26px 4px 10px",color:T.tealDark,
                  fontSize:11,fontWeight:600,cursor:"pointer",outline:"none"}}>
                {PPE_ITEMS_LIST.map(i=><option key={i} value={i}>{i}</option>)}
              </select>
              <ChevronDown size={11} color={T.teal} style={{position:"absolute",right:8,pointerEvents:"none"}}/>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={168}>
            <AreaChart data={usageTrend} margin={{top:4,right:4,left:-25,bottom:0}}>
              <defs><linearGradient id="ug2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor={T.sky} stopOpacity={0.25}/>
                <stop offset="95%" stopColor={T.sky} stopOpacity={0}/>
              </linearGradient></defs>
              <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/><YAxis {...AT}/>
              <Tooltip {...TT} formatter={v=>[`${v} ${selData.unit}`,"Usage"]}/>
              <Area type="monotone" dataKey="usage" stroke={T.sky} fill="url(#ug2)"
                strokeWidth={2} name="Monthly Usage" dot={{r:3,fill:T.sky}}/>
            </AreaChart>
          </ResponsiveContainer>
        </Box>
        <Box title={`3-Month Stock Forecast — ${selItem}`}>
          <div style={{display:"flex",gap:12,marginBottom:10}}>
            {[
              ["Avg Monthly Usage", `${selData.avgUsage} ${selData.unit}`, T.sky],
              ["Est. Days to Stockout", selData.daysOut>300?"Stable":`${selData.daysOut} days`,
                selData.daysOut>300?T.emerald:selData.daysOut<30?T.red:T.amber],
            ].map(([lbl,val,col])=>(
              <div key={lbl} style={{flex:1,background:T.bg,border:`1px solid ${T.border}`,
                borderRadius:8,padding:"8px 12px"}}>
                <div style={{fontSize:9,color:T.t3,textTransform:"uppercase",letterSpacing:"0.07em"}}>{lbl}</div>
                <div style={{fontSize:14,fontWeight:700,color:col,
                  fontFamily:"'IBM Plex Mono',monospace"}}>{val}</div>
              </div>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={140}>
            <ComposedChart data={fcData} margin={{top:4,right:4,left:-25,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis dataKey="m" {...AT}/><YAxis {...AT}/>
              <Tooltip {...TT} formatter={(v,name)=>[`${v} ${selData.unit}`,name]}/>
              <Bar  dataKey="usage"     fill={T.sky}   name="Actual Usage"      radius={[3,3,0,0]}/>
              <Line dataKey="projected" stroke={T.amber} strokeWidth={2}
                strokeDasharray="5 4" name="Projected Stock" dot={{r:4,fill:T.amber}}/>
              <Line dataKey="threshold" stroke={T.red} strokeWidth={1.5}
                strokeDasharray="3 3" name="Min Threshold" dot={false}/>
            </ComposedChart>
          </ResponsiveContainer>
        </Box>
      </div>

      {/* ── Stock Register Table ──────────────────────────────── */}
      <Box title={`PPE Stock Register${filterItem?" — "+filterItem:""}${filterStat?" | "+filterStat:""}`}>
        <DataTable
          cols={["PPE Item","Unit","Current Stock","Min Threshold","Reorder Point","Avg Monthly Usage","Est. Days to Stockout","Status"]}
          data={stockFiltered}
          renderRow={r=>[
            td(r.item,{color:T.t1,fontWeight:500,whiteSpace:"nowrap"}),
            td(r.unit,{color:T.t3}),
            <td key="stk" style={{padding:"7px 10px",fontWeight:700,
              color:statusCol[r.status],fontFamily:"'IBM Plex Mono',monospace"}}>{r.stock}</td>,
            td(r.min,   {textAlign:"center",color:T.t2}),
            td(r.reorder,{textAlign:"center",color:T.t2}),
            td(`${r.avgUsage} / mo`,{textAlign:"center",color:T.t2}),
            <td key="days" style={{padding:"7px 10px",textAlign:"center",fontWeight:600,
              color:r.daysOut>300?T.emerald:r.daysOut<30?T.red:T.amber,
              fontFamily:"'IBM Plex Mono',monospace"}}>
              {r.daysOut>300?"Stable":`${r.daysOut}d`}
            </td>,
            <td key="stat" style={{padding:"7px 10px"}}>
              <span style={{background:statusBg[r.status],color:statusCol[r.status],
                border:`1px solid ${statusCol[r.status]}44`,fontSize:10,fontWeight:600,
                padding:"2px 10px",borderRadius:999}}>{r.status}</span>
            </td>,
          ]}
        />
      </Box>

      {/* ── Monthly PPE Expenditure (2025 YTD) ───────────────── */}
      <Box title="Monthly PPE Expenditure — 2025 YTD (MYR)">
        <ResponsiveContainer width="100%" height={175}>
          <BarChart data={monthlyCostData} margin={{top:4,right:4,left:-10,bottom:0}}>
            <CartesianGrid {...GR}/><XAxis dataKey="m" {...AT}/>
            <YAxis {...AT} tickFormatter={v=>`${(v/1000).toFixed(0)}K`}/>
            <Tooltip {...TT} formatter={v=>[`MYR ${v.toLocaleString()}`,"Expenditure"]}/>
            <Bar dataKey="cost" fill={T.teal} radius={[4,4,0,0]} name="Cost (MYR)"/>
          </BarChart>
        </ResponsiveContainer>
      </Box>

      {/* ── Manpower PPE Issuance Register ───────────────────── */}
      <Box title={`Manpower PPE Issuance Register — ${issuanceFiltered.length.toLocaleString()} records${fLoc?' | '+fLoc:''}`}>
        {/* Duration legend */}
        <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:12,
          padding:"7px 12px",background:T.bg,borderRadius:8,border:`1px solid ${T.border}`}}>
          <span style={{fontSize:10,fontWeight:600,color:T.t3,textTransform:"uppercase",
            letterSpacing:"0.07em"}}>Duration</span>
          {[["New","< 6 months",T.emerald],["In Use","6 to 11 months",T.amber],
            ["Long Use","12 months or more",T.red]].map(([lbl,desc,col])=>(
            <div key={lbl} style={{display:"flex",alignItems:"center",gap:5}}>
              <span style={{width:8,height:8,borderRadius:"50%",background:col,
                display:"inline-block"}}/>
              <span style={{fontSize:10,color:T.t2}}>
                <strong style={{color:col}}>{lbl}</strong> — {desc}
              </span>
            </div>
          ))}
          <span style={{marginLeft:"auto",fontSize:10,color:T.t3}}>
            Long Use: <strong style={{color:T.red}}>{baseIso.filter(r=>r.m>=12).length}</strong> &nbsp;
            Attention: <strong style={{color:T.amber}}>{poorCondCount}</strong>
          </span>
        </div>

        <DataTable
          cols={["Name","Role","Location","PPE Item","Brand","Size","Qty","Issued","Duration","Condition","Remarks"]}
          data={issuanceFiltered.slice(0, 200)}
          renderRow={r=>{
            const durCol  = durationColor(r.m);
            const durStat = durationStatus(r.m);
            const issuedStr = r.d ? r.d.slice(0,7) : '—';
            return [
              td(r.n,{color:T.t1,fontWeight:500,whiteSpace:"nowrap"}),
              td(r.r,{color:T.t2,whiteSpace:"nowrap",fontSize:10}),
              td(r.l,{color:T.t3,fontSize:10,whiteSpace:"nowrap"}),
              td(r.i,{color:T.t1,whiteSpace:"nowrap"}),
              td(r.b||'—',{color:T.t3,fontSize:10}),
              td(r.s||'—',{textAlign:"center",color:T.t3,fontSize:10}),
              td(r.q,{textAlign:"center",color:T.t2}),
              td(issuedStr,{whiteSpace:"nowrap",color:T.t2,fontSize:10}),
              <td key="dur" style={{padding:"7px 10px",whiteSpace:"nowrap"}}>
                <div style={{display:"flex",flexDirection:"column",gap:3,alignItems:"flex-start"}}>
                  <span style={{fontSize:11,fontWeight:700,color:durCol,
                    fontFamily:"'IBM Plex Mono',monospace"}}>{durationLabel(r.m)}</span>
                  <span style={{fontSize:9,background:`${durCol}18`,color:durCol,
                    border:`1px solid ${durCol}44`,padding:"1px 7px",borderRadius:999,
                    fontWeight:600}}>{durStat}</span>
                </div>
              </td>,
              <td key="cond" style={{padding:"7px 10px"}}>
                <span style={{background:condBg[r.c]||T.bg,color:condCol[r.c]||T.t2,
                  border:`1px solid ${condCol[r.c]||T.border}44`,fontSize:10,
                  fontWeight:600,padding:"2px 10px",borderRadius:999}}>
                  {r.c}
                </span>
              </td>,
              td(r.k||"—",{color:T.t3,fontSize:10,maxWidth:180,
                overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}),
            ];
          }}
        />
        {issuanceFiltered.length > 200 && (
          <div style={{padding:"8px 10px",textAlign:"center",color:T.t3,fontSize:11,
            borderTop:`1px solid ${T.border}`,background:T.bg,borderBottomLeftRadius:8,borderBottomRightRadius:8}}>
            Showing 200 of {issuanceFiltered.length.toLocaleString()} records. Use the filters or search above to narrow down.
          </div>
        )}
        {issuanceFiltered.length===0&&(
          <div style={{padding:"20px 0",textAlign:"center",color:T.t3,fontSize:11}}>
            No issuance records match the current filter or search.
          </div>
        )}
      </Box>
    </div>
  );
}

// ─── PAGE: PLANT ENTRY VALIDITY ──────────────────────────────
function PlantEntryValidity({fLoc}) {
  const DOC_KEYS  = ["med","ind","pass","permit","cidb","comp"];
  const DOC_LABELS= ["Medical / OGSP","Safety Induction","HSE Passport","Work Permit","CIDB / Green Card","Competency Card"];
  const DC = {valid:T.emerald, expiring:T.amber, expired:T.red};
  const DB = {valid:T.emeraldBg, expiring:T.amberBg, expired:T.redBg};

  const roster = fLoc ? MANPOWER_DATA.filter(r=>r.loc===fLoc) : MANPOWER_DATA;

  const allDocs   = roster.flatMap(r=>DOC_KEYS.map(k=>r[k].s));
  const valid     = allDocs.filter(s=>s==="valid").length;
  const expiring  = allDocs.filter(s=>s==="expiring").length;
  const expired   = allDocs.filter(s=>s==="expired").length;
  const allClear  = roster.filter(r=>DOC_KEYS.every(k=>r[k].s==="valid")).length;

  const docChart = DOC_LABELS.map((lbl,i)=>({
    doc: lbl.replace("Medical / OGSP","Medical").replace("Safety Induction","Induction")
            .replace("Work Permit","W. Permit").replace("CIDB / Green Card","CIDB")
            .replace("Competency Card","Competency"),
    valid:    roster.filter(r=>r[DOC_KEYS[i]].s==="valid").length,
    expiring: roster.filter(r=>r[DOC_KEYS[i]].s==="expiring").length,
    expired:  roster.filter(r=>r[DOC_KEYS[i]].s==="expired").length,
  }));

  const urgentExpiry = roster.flatMap(r=>
    DOC_KEYS.map((k,i)=>({
      name:r.name, loc:r.loc, doc:DOC_LABELS[i],
      status:r[k].s, exp:r[k].exp
    }))
  ).filter(r=>r.status!=="valid").sort((a,b)=>a.status==="expired"?-1:1);

  return (
    <div style={{display:"flex",flexDirection:"column",gap:18}}>

      {/* ── KPI Row ─────────────────────────────────────────── */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16}}>
        <KCard label="Total Personnel"     value={roster.length}  sub="In selected scope"              col={T.teal}   Icon={Users}/>
        <KCard label="All Documents Clear" value={allClear}       sub="All 6 documents valid"          col={T.emerald}Icon={UserCheck}/>
        <KCard label="Expiring Soon"       value={expiring}       sub="Action required within 60 days" col={T.amber}  Icon={Calendar}/>
        <KCard label="Expired Documents"   value={expired}        sub="Immediate renewal required"     col={T.red}    Icon={AlertTriangle}/>
      </div>

      {/* ── Document Status Breakdown + Action Required — PINNED TO TOP ── */}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <Box title="Document Status by Type">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={docChart} layout="vertical" margin={{top:0,right:20,left:80,bottom:0}}>
              <CartesianGrid {...GR}/>
              <XAxis type="number" {...AT} allowDecimals={false}/>
              <YAxis type="category" dataKey="doc" {...AT}/>
              <Tooltip {...TT}/>
              <Legend iconSize={8} formatter={v=><span style={{color:T.t2,fontSize:10}}>{v}</span>}/>
              <Bar dataKey="valid"    fill={T.emerald} stackId="a" name="Valid"/>
              <Bar dataKey="expiring" fill={T.amber}   stackId="a" name="Expiring"/>
              <Bar dataKey="expired"  fill={T.red}     stackId="a" radius={[0,4,4,0]} name="Expired"/>
            </BarChart>
          </ResponsiveContainer>
        </Box>

        <Box title={`Action Required — ${urgentExpiry.length} document${urgentExpiry.length!==1?'s':''} need attention`}>
          {urgentExpiry.length===0
            ? <div style={{padding:"30px 0",textAlign:"center",color:T.emerald,fontSize:12,fontWeight:600}}>
                <CheckCircle size={22} color={T.emerald} style={{display:"block",margin:"0 auto 8px"}}/>
                All documents are valid. No action required.
              </div>
            : <div style={{display:"flex",flexDirection:"column",gap:6,maxHeight:200,overflowY:"auto",paddingRight:2}}>
                {urgentExpiry.slice(0,12).map((r,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"center",justifyContent:"space-between",
                    padding:"7px 10px",borderRadius:8,
                    background:r.status==="expired"?T.redBg:T.amberBg,
                    border:`1px solid ${r.status==="expired"?T.red:T.amber}33`}}>
                    <div>
                      <div style={{fontSize:11,fontWeight:600,color:T.t1}}>{r.name}</div>
                      <div style={{fontSize:9,color:T.t3}}>{r.doc} — {r.loc}</div>
                    </div>
                    <div style={{textAlign:"right",flexShrink:0}}>
                      <Bdg s={r.status==="expired"?"Expired":"Expiring"}/>
                      <div style={{fontSize:9,color:T.t3,marginTop:2}}>{r.exp}</div>
                    </div>
                  </div>
                ))}
                {urgentExpiry.length>12&&<div style={{fontSize:10,color:T.t3,textAlign:"center",padding:"4px 0"}}>
                  +{urgentExpiry.length-12} more — scroll table below
                </div>}
              </div>
          }
        </Box>
      </div>

      {/* ── Legend ──────────────────────────────────────────── */}
      <div style={{display:"flex",alignItems:"center",gap:16,padding:"10px 14px",
        background:T.bg,border:`1px solid ${T.border}`,borderRadius:10}}>
        <span style={{fontSize:10,fontWeight:600,color:T.t3,textTransform:"uppercase",letterSpacing:"0.08em"}}>Legend</span>
        {[["valid","Valid — all clear, no action needed"],["expiring","Expiring — renewal within 60 days"],["expired","Expired — immediate renewal required"]].map(([s,desc])=>(
          <div key={s} style={{display:"flex",alignItems:"center",gap:6}}>
            <span style={{width:8,height:8,borderRadius:"50%",background:DC[s],display:"inline-block"}}/>
            <span style={{fontSize:10,color:T.t2}}>{desc}</span>
          </div>
        ))}
      </div>

      {/* ── Document Validity Matrix — full table ───────────── */}
      <Box title="Document Validity Matrix">
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
            <thead>
              <tr style={{borderBottom:`2px solid ${T.border}`,background:T.bg}}>
                <th style={{textAlign:"left",padding:"8px 10px",color:T.t3,fontWeight:600,
                  fontSize:9,textTransform:"uppercase",letterSpacing:"0.08em",whiteSpace:"nowrap",minWidth:160}}>Name</th>
                <th style={{textAlign:"left",padding:"8px 10px",color:T.t3,fontWeight:600,
                  fontSize:9,textTransform:"uppercase",letterSpacing:"0.08em",whiteSpace:"nowrap",minWidth:130}}>Role</th>
                {!fLoc&&<th style={{textAlign:"left",padding:"8px 10px",color:T.t3,fontWeight:600,
                  fontSize:9,textTransform:"uppercase",letterSpacing:"0.08em",whiteSpace:"nowrap"}}>Location</th>}
                {DOC_LABELS.map(lbl=>(
                  <th key={lbl} style={{textAlign:"center",padding:"8px 8px",color:T.t3,fontWeight:600,
                    fontSize:9,textTransform:"uppercase",letterSpacing:"0.07em",whiteSpace:"nowrap"}}>{lbl}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {roster.map((r,i)=>{
                const worst = DOC_KEYS.some(k=>r[k].s==="expired")?"expired"
                  : DOC_KEYS.some(k=>r[k].s==="expiring")?"expiring":"valid";
                return (
                  <tr key={i} style={{borderBottom:`1px solid ${T.border}`,
                    background:worst==="expired"?`${T.red}06`:worst==="expiring"?`${T.amber}06`:"transparent"}}
                    onMouseEnter={e=>e.currentTarget.style.background=T.bg}
                    onMouseLeave={e=>e.currentTarget.style.background=
                      worst==="expired"?`${T.red}06`:worst==="expiring"?`${T.amber}06`:"transparent"}>
                    <td style={{padding:"8px 10px",color:T.t1,fontWeight:500,whiteSpace:"nowrap"}}>{r.name}</td>
                    <td style={{padding:"8px 10px",color:T.t2,whiteSpace:"nowrap",fontSize:10}}>{r.role}</td>
                    {!fLoc&&<td style={{padding:"8px 10px",color:T.t3,fontSize:10,whiteSpace:"nowrap"}}>{r.loc}</td>}
                    {DOC_KEYS.map(k=>(
                      <td key={k} style={{padding:"7px 8px",textAlign:"center"}}>
                        <div style={{display:"inline-flex",flexDirection:"column",alignItems:"center",gap:2}}>
                          <span style={{display:"inline-flex",alignItems:"center",gap:4,fontSize:10,
                            color:DC[r[k].s],background:DB[r[k].s],
                            padding:"2px 8px",borderRadius:999,fontWeight:600,whiteSpace:"nowrap"}}>
                            {r[k].s==="valid"?<CheckCircle size={9} color={DC[r[k].s]}/>
                              :r[k].s==="expiring"?<AlertCircle size={9} color={DC[r[k].s]}/>
                              :<XCircle size={9} color={DC[r[k].s]}/>}
                            {r[k].s}
                          </span>
                          <span style={{fontSize:8,color:T.t3}}>{r[k].exp}</span>
                        </div>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Box>
    </div>
  );
}

// ─── PAGE CONFIG ─────────────────────────────────────────────
const PAGES = [
  {id:"overview",  label:"Dashboard Overview",       icon:Home},
  {id:"hse-gen",   label:"HSE General Indicator",    icon:Activity},
  {id:"manhour",   label:"Safe Manhour",              icon:Clock},
  {id:"uauc",      label:"UAUC Summary",              icon:Eye},
  {id:"audit",     label:"Audit and Inspection",      icon:ClipboardCheck},
  {id:"incidents", label:"Incident Reporting",        icon:AlertTriangle},
  {id:"training",  label:"Training and Competency",   icon:BookOpen},
  {id:"risk",      label:"Risk Register / HIRARC",    icon:Shield},
  {id:"kpi",       label:"Leading and Lagging KPI",   icon:TrendingUp},
  {id:"ppe",       label:"PPE Management",            icon:Package},
  {id:"entry",     label:"Plant Entry Validity",      icon:UserCheck},
];
const PAGE_MAP = {
  overview:  Overview,
  "hse-gen": HSEGeneral,
  manhour:   SafeManhour,
  uauc:      UAUCSummary,
  audit:     AuditInspection,
  incidents: IncidentReporting,
  training:  TrainingCompetency,
  risk:      RiskRegister,
  kpi:       LeadingLaggingKPI,
  ppe:       PPEManagement,
  entry:     PlantEntryValidity,
};

// ─── APP ROOT ─────────────────────────────────────────────────
export default function HSESystem() {
  const [active, setActive] = useState("overview");
  const [open,   setOpen]   = useState(true);
  const [fYear,  setFYear]  = useState("");
  const [fLoc,   setFLoc]   = useState("");
  const [fProj,  setFProj]  = useState("");

  const availProjs = fLoc ? (PROJ_MAP[fLoc]||[]) : [];
  const hasFilter  = fYear||fLoc||fProj;
  const m          = useMetrics(fYear, fLoc);
  const nav        = PAGES.find(p=>p.id===active);
  const PageComp   = PAGE_MAP[active];

  const handleLoc = val => { setFLoc(val); setFProj(""); };
  const clearAll  = ()  => { setFYear(""); setFLoc(""); setFProj(""); };

  return (
    <div style={{display:"flex",height:"100vh",overflow:"hidden",
      background:T.bg,fontFamily:"'DM Sans',system-ui,sans-serif"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:#CBD5E1;border-radius:4px}
        select{color-scheme:light}
        button{font-family:inherit}
      `}</style>

      {/* ── SIDEBAR ─────────────────────────────────── */}
      <aside style={{
        width:open?262:64,flexShrink:0,
        background:T.surface,borderRight:`1px solid ${T.border}`,
        display:"flex",flexDirection:"column",
        transition:"width 0.25s ease",overflow:"hidden",
        boxShadow:"2px 0 8px rgba(0,0,0,0.04)",
      }}>
        {/* Logo row */}
        <div style={{display:"flex",alignItems:"center",gap:10,padding:"0 16px",
          height:52,borderBottom:`1px solid ${T.border}`,flexShrink:0}}>
          <div style={{width:30,height:30,borderRadius:8,background:T.teal,
            display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
            <HardHat size={15} color="#fff"/>
          </div>
          {open&&<div>
            <div style={{fontSize:11,fontWeight:700,color:T.t1,textTransform:"uppercase",
              letterSpacing:"0.08em",whiteSpace:"nowrap"}}>HSE System</div>
            <div style={{fontSize:9,color:T.t3,whiteSpace:"nowrap"}}>Lenog Engineering</div>
          </div>}
        </div>

        {/* Navigation label */}
        {open&&<div style={{padding:"10px 16px 4px",fontSize:9,color:T.t3,
          textTransform:"uppercase",letterSpacing:"0.1em",flexShrink:0}}>Navigation</div>}

        {/* Nav links */}
        <nav style={{flex:1,overflowY:"auto",paddingTop:open?0:6}}>
          {PAGES.map(p=>{
            const Icon=p.icon;
            const isAct=active===p.id;
            return (
              <button key={p.id} onClick={()=>setActive(p.id)}
                style={{width:"100%",display:"flex",alignItems:"center",gap:10,
                  padding:open?"7px 14px":"8px",justifyContent:open?"flex-start":"center",
                  background:isAct?`${T.teal}12`:"transparent",
                  borderLeft:isAct?`3px solid ${T.teal}`:"3px solid transparent",
                  cursor:"pointer",border:"none",
                  borderLeftWidth:3,borderLeftStyle:"solid",
                  borderLeftColor:isAct?T.teal:"transparent",
                  transition:"all 0.15s",textAlign:"left"}}>
                <Icon size={15} style={{flexShrink:0,color:isAct?T.teal:T.t3}}/>
                {open&&<span style={{fontSize:11,fontWeight:isAct?600:400,
                  color:isAct?T.tealDark:T.t2,whiteSpace:"nowrap",overflow:"hidden",
                  textOverflow:"ellipsis"}}>{p.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Persistent metrics (items 1–4) */}
        <SideMetrics m={m} open={open}/>

        {/* Settings row */}
        <div style={{padding:"10px 16px",borderTop:`1px solid ${T.border}`,
          display:"flex",alignItems:"center",gap:10,cursor:"pointer",flexShrink:0}}>
          <Settings size={14} color={T.t3} style={{flexShrink:0}}/>
          {open&&<span style={{fontSize:11,color:T.t3}}>Settings</span>}
        </div>
      </aside>

      {/* ── MAIN ────────────────────────────────────── */}
      <div style={{flex:1,display:"flex",flexDirection:"column",overflow:"hidden",minWidth:0}}>

        {/* Header */}
        <header style={{background:T.surface,borderBottom:`1px solid ${T.border}`,
          padding:"0 20px",flexShrink:0,boxShadow:"0 1px 3px rgba(0,0,0,0.05)"}}>

          {/* Top row */}
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",height:52}}>
            <div style={{display:"flex",alignItems:"center",gap:14}}>
              <button onClick={()=>setOpen(o=>!o)}
                style={{background:"none",border:"none",cursor:"pointer",color:T.t2,
                  display:"flex",alignItems:"center",padding:4,borderRadius:6}}>
                <Menu size={17}/>
              </button>
              <div>
                <div style={{fontSize:13,fontWeight:600,color:T.t1,
                  textTransform:"uppercase",letterSpacing:"0.06em"}}>{nav.label}</div>
                <div style={{fontSize:9,color:T.t3,letterSpacing:"0.08em"}}>
                  HSE Management System — Lenog Engineering Sdn Bhd
                </div>
              </div>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <div style={{position:"relative",width:32,height:32,borderRadius:8,
                background:T.bg,border:`1px solid ${T.border}`,
                display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}>
                <Bell size={14} color={T.t2}/>
                <span style={{position:"absolute",top:7,right:7,width:6,height:6,
                  borderRadius:"50%",background:T.teal,border:"1px solid #fff"}}/>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:8,padding:"5px 10px",
                background:T.bg,border:`1px solid ${T.border}`,borderRadius:8}}>
                <div style={{width:22,height:22,borderRadius:"50%",
                  background:T.tealBg,border:`1px solid ${T.teal}44`,
                  display:"flex",alignItems:"center",justifyContent:"center",
                  fontSize:9,fontWeight:700,color:T.teal}}>FJ</div>
                <div>
                  <div style={{fontSize:10,fontWeight:600,color:T.t1}}>Faiq Jusnih</div>
                  <div style={{fontSize:9,color:T.t3}}>Operations Engineer</div>
                </div>
              </div>
            </div>
          </div>

          {/* Filter bar */}
          <div style={{display:"flex",alignItems:"center",gap:16,paddingBottom:10,flexWrap:"wrap"}}>
            <div style={{display:"flex",alignItems:"center",gap:6}}>
              <Search size={12} color={T.t3}/>
              <span style={{fontSize:10,fontWeight:600,color:T.t3,
                textTransform:"uppercase",letterSpacing:"0.08em"}}>Filter</span>
            </div>
            <FDrop label="Year"     value={fYear}  options={YEARS}        onChange={setFYear}   placeholder="All Years"/>
            <FDrop label="Location" value={fLoc}   options={LOCS}         onChange={handleLoc}  placeholder="All Locations"/>
            <FDrop label="Project"  value={fProj}  options={availProjs}   onChange={setFProj}   placeholder="All Projects" disabled={!fLoc}/>
            {hasFilter&&(
              <button onClick={clearAll}
                style={{display:"flex",alignItems:"center",gap:5,padding:"5px 12px",
                  borderRadius:8,background:T.redBg,border:`1px solid ${T.red}44`,
                  color:T.red,fontSize:10,fontWeight:600,cursor:"pointer"}}>
                <XCircle size={11}/> Clear Filters
              </button>
            )}
            {/* Active filter chips */}
            {hasFilter&&(
              <div style={{display:"flex",alignItems:"center",gap:5}}>
                {[fYear,fLoc,fProj].filter(Boolean).map(chip=>(
                  <span key={chip} style={{fontSize:9,background:T.tealBg,color:T.tealDark,
                    border:`1px solid ${T.teal}44`,padding:"2px 8px",borderRadius:999,fontWeight:600}}>
                    {chip}
                  </span>
                ))}
              </div>
            )}
            <div style={{marginLeft:"auto",fontSize:9,color:T.t3}}>06 Oct 2025</div>
          </div>
        </header>

        {/* Page content */}
        <main style={{flex:1,overflowY:"auto",padding:20}}>
          <PageComp m={m} fYear={fYear} fLoc={fLoc}/>
        </main>
      </div>
    </div>
  );
}
