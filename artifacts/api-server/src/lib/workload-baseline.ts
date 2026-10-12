// Reference assignments transcribed from LENOG_Simple_Daily_Workload_Tracker.xlsx.
// Dates and actual hours were blank in the workbook; no daily records are seeded.
export const WORKLOAD_BASELINE = [
  {
    sourceKey: "Contract Management|Dayang",
    employee: "Dayang",
    position: "DC Admin Supervisor",
    department: "Contract Management",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey:
          "Contract Management|Dayang|Review manpower deployment and attendance",
        activity: "Review manpower deployment and attendance",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey:
          "Contract Management|Dayang|Client communication and relationship coordination",
        activity: "Client communication and relationship coordination",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Contract Management|Dayang|Monitor claim preparation and document completeness",
        activity: "Monitor claim preparation and document completeness",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Contract Management|Dayang|Review manpower costs and claim progress",
        activity: "Review manpower costs and claim progress",
        frequency: "Weekly",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Contract Management|Dayang|Coordinate manpower shortages and replacements",
        activity: "Coordinate manpower shortages and replacements",
        frequency: "Ad hoc",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Dayang|Review team updates and resolve escalations",
        activity: "Review team updates and resolve escalations",
        frequency: "Daily",
        estimatedHours: 1,
      },
    ],
  },
  {
    sourceKey: "Contract Management|Afini",
    employee: "Afini",
    position: "DC Admin",
    department: "Contract Management",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey:
          "Contract Management|Afini|Receive and verify personnel timesheets",
        activity: "Receive and verify personnel timesheets",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey:
          "Contract Management|Afini|Prepare claim calculations and documents",
        activity: "Prepare claim calculations and documents",
        frequency: "Weekly",
        estimatedHours: 2.5,
      },
      {
        sourceKey:
          "Contract Management|Afini|Compile supporting documents for claims",
        activity: "Compile supporting documents for claims",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Afini|Submit claims and track acknowledgement",
        activity: "Submit claims and track acknowledgement",
        frequency: "Monthly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Afini|Follow up incomplete timesheets and clarifications",
        activity: "Follow up incomplete timesheets and clarifications",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Afini|File documents and update claim status",
        activity: "File documents and update claim status",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
    ],
  },
  {
    sourceKey: "Contract Management|Effa",
    employee: "Effa",
    position: "DC Admin",
    department: "Contract Management",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey:
          "Contract Management|Effa|Receive and verify personnel timesheets",
        activity: "Receive and verify personnel timesheets",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey:
          "Contract Management|Effa|Prepare claim calculations and documents",
        activity: "Prepare claim calculations and documents",
        frequency: "Weekly",
        estimatedHours: 2.5,
      },
      {
        sourceKey:
          "Contract Management|Effa|Compile supporting documents for claims",
        activity: "Compile supporting documents for claims",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Effa|Submit claims and track acknowledgement",
        activity: "Submit claims and track acknowledgement",
        frequency: "Monthly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Effa|Follow up incomplete timesheets and clarifications",
        activity: "Follow up incomplete timesheets and clarifications",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Contract Management|Effa|File documents and update claim status",
        activity: "File documents and update claim status",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
    ],
  },
  {
    sourceKey: "Contract Management|Dariwin",
    employee: "Dariwin",
    position: "Site Supervisor",
    department: "Contract Management",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "Contract Management|Dariwin|Manpower coordination",
        activity: "Manpower coordination",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey: "Contract Management|Dariwin|Manpower sourcing",
        activity: "Manpower sourcing",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey: "Contract Management|Dariwin|Service / vendor coordination",
        activity: "Service / vendor coordination",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey: "Contract Management|Dariwin|Activity coordination",
        activity: "Activity coordination",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey: "Contract Management|Dariwin|Site progress reporting",
        activity: "Site progress reporting",
        frequency: "Daily",
        estimatedHours: 1,
      },
    ],
  },
  {
    sourceKey: "OEBT|Adam",
    employee: "Adam",
    position: "OEBT Executive",
    department: "OEBT",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "OEBT|Adam|Develop and update operating procedures",
        activity: "Develop and update operating procedures",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "OEBT|Adam|Lean/process improvement and troubleshooting",
        activity: "Lean/process improvement and troubleshooting",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "OEBT|Adam|Map, develop and test digital workflows",
        activity: "Map, develop and test digital workflows",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey:
          "OEBT|Adam|Coordinate digitalisation vendors and deliverables",
        activity: "Coordinate digitalisation vendors and deliverables",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey: "OEBT|Adam|Coordinate OPEX/CAPEX matters",
        activity: "Coordinate OPEX/CAPEX matters",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey: "OEBT|Adam|Monthly improvement, procedure and DSO reporting",
        activity: "Monthly improvement, procedure and DSO reporting",
        frequency: "Monthly",
        estimatedHours: 1,
      },
    ],
  },
  {
    sourceKey: "HSE|Syahmi",
    employee: "Syahmi",
    position: "HSE Admin",
    department: "HSE",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "HSE|Syahmi|Process manpower plant-entry registration",
        activity: "Process manpower plant-entry registration",
        frequency: "Daily",
        estimatedHours: 2,
      },
      {
        sourceKey: "HSE|Syahmi|Prepare manpower release letters",
        activity: "Prepare manpower release letters",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey: "HSE|Syahmi|Issue and record PPE",
        activity: "Issue and record PPE",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey: "HSE|Syahmi|Coordinate internal training / TTT",
        activity: "Coordinate internal training / TTT",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey: "HSE|Syahmi|Enter HSE statistics and prepare data updates",
        activity: "Enter HSE statistics and prepare data updates",
        frequency: "Weekly",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "HSE|Syahmi|Enter safe man-hours and maintain HSE documents",
        activity: "Enter safe man-hours and maintain HSE documents",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
    ],
  },
  {
    sourceKey: "HSE|Phoebe",
    employee: "Phoebe",
    position: "HSE Engineer",
    department: "HSE",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "HSE|Phoebe|Monitor HSE performance and indicators",
        activity: "Monitor HSE performance and indicators",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "HSE|Phoebe|Coordinate operational HSE issues",
        activity: "Coordinate operational HSE issues",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "HSE|Phoebe|Develop and review JHSA",
        activity: "Develop and review JHSA",
        frequency: "Weekly",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "HSE|Phoebe|Review HSE documentation and compliance",
        activity: "Review HSE documentation and compliance",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey: "HSE|Phoebe|Make PPE decisions and manage requirements",
        activity: "Make PPE decisions and manage requirements",
        frequency: "Ad hoc",
        estimatedHours: 0.5,
      },
      {
        sourceKey: "HSE|Phoebe|Develop improvement proposals and HSE reporting",
        activity: "Develop improvement proposals and HSE reporting",
        frequency: "Monthly",
        estimatedHours: 1,
      },
      {
        sourceKey: "HSE|Phoebe|Coordinate scheduled waste management",
        activity: "Coordinate scheduled waste management",
        frequency: "Weekly",
        estimatedHours: 1,
      },
    ],
  },
  {
    sourceKey: "Administrative|Kamaliah",
    employee: "Kamaliah",
    position: "Administrator",
    department: "Administrative",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey:
          "Administrative|Kamaliah|Manage company physical and digital assets",
        activity: "Manage company physical and digital assets",
        frequency: "Weekly",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Administrative|Kamaliah|Coordinate company facilities and services",
        activity: "Coordinate company facilities and services",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Administrative|Kamaliah|Administer company policies and records",
        activity: "Administer company policies and records",
        frequency: "Monthly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Administrative|Kamaliah|Track company licences and renewal requirements",
        activity: "Track company licences and renewal requirements",
        frequency: "Monthly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Administrative|Kamaliah|Arrange staff travel, movement and accommodation",
        activity: "Arrange staff travel, movement and accommodation",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Administrative|Kamaliah|General staff support and monthly admin reporting",
        activity: "General staff support and monthly admin reporting",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
    ],
  },
  {
    sourceKey: "Warehouse|Faisal",
    employee: "Faisal",
    position: "Warehouse Supervisor",
    department: "Warehouse",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "Warehouse|Faisal|Manage receipt and issue of materials",
        activity: "Manage receipt and issue of materials",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey:
          "Warehouse|Faisal|Update ERP inventory and delivery material records",
        activity: "Update ERP inventory and delivery material records",
        frequency: "Daily",
        estimatedHours: 1.5,
      },
      {
        sourceKey: "Warehouse|Faisal|Plan deliveries and coordinate drivers",
        activity: "Plan deliveries and coordinate drivers",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Warehouse|Faisal|Inspect storage and warehouse housekeeping",
        activity: "Inspect storage and warehouse housekeeping",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey: "Warehouse|Faisal|Control workshop tools and equipment",
        activity: "Control workshop tools and equipment",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Warehouse|Faisal|Coordinate company vehicles and waste management",
        activity: "Coordinate company vehicles and waste management",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Warehouse|Faisal|Prepare DSO reports and resolve discrepancies",
        activity: "Prepare DSO reports and resolve discrepancies",
        frequency: "Monthly",
        estimatedHours: 1,
      },
    ],
  },
  {
    sourceKey: "Warehouse|Al Basri",
    employee: "Al Basri",
    position: "Driver",
    department: "Warehouse",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "Warehouse|Al Basri|Drive delivery and collection routes",
        activity: "Drive delivery and collection routes",
        frequency: "Daily",
        estimatedHours: 5,
      },
      {
        sourceKey:
          "Warehouse|Al Basri|Load/unload material and support handling",
        activity: "Load/unload material and support handling",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Warehouse|Al Basri|Complete delivery documents and submit POD",
        activity: "Complete delivery documents and submit POD",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
      {
        sourceKey:
          "Warehouse|Al Basri|Support scheduled waste delivery and handling",
        activity: "Support scheduled waste delivery and handling",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey: "Warehouse|Al Basri|Conduct vehicle checks and housekeeping",
        activity: "Conduct vehicle checks and housekeeping",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
    ],
  },
  {
    sourceKey: "Warehouse|Frincky",
    employee: "Frincky",
    position: "Driver",
    department: "Warehouse",
    dailyCapacity: 8,
    activities: [
      {
        sourceKey: "Warehouse|Frincky|Drive delivery and collection routes",
        activity: "Drive delivery and collection routes",
        frequency: "Daily",
        estimatedHours: 5,
      },
      {
        sourceKey:
          "Warehouse|Frincky|Load/unload material and support handling",
        activity: "Load/unload material and support handling",
        frequency: "Daily",
        estimatedHours: 1,
      },
      {
        sourceKey:
          "Warehouse|Frincky|Complete delivery documents and submit POD",
        activity: "Complete delivery documents and submit POD",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
      {
        sourceKey:
          "Warehouse|Frincky|Support scheduled waste delivery and handling",
        activity: "Support scheduled waste delivery and handling",
        frequency: "Weekly",
        estimatedHours: 1,
      },
      {
        sourceKey: "Warehouse|Frincky|Conduct vehicle checks and housekeeping",
        activity: "Conduct vehicle checks and housekeeping",
        frequency: "Daily",
        estimatedHours: 0.5,
      },
    ],
  },
] as const;
