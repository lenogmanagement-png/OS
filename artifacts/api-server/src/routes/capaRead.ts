import { Router, type ErrorRequestHandler } from "express";
import { and, asc, count, eq, gte, ilike, lte, or } from "drizzle-orm";
import { z } from "zod/v4";
import { db, oebtCapaReportsTable as capa } from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";

// A separate namespace preserves the existing OPS UI's array response and
// mutation routes. No external credentials or authentication bypasses are added.
const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  // Do not inherit the app's permissive credentialed CORS policy. Cross-app
  // browser authentication is a blocked dependency, not enabled by this API.
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Credentials");
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.OPS_CAPA_READ_API_ENABLED !== "true"
  ) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  next();
});
router.use(requireAuth);
router.use((req, res, next) => {
  if (
    req.get("Origin") ||
    ["same-site", "cross-site"].includes(req.get("Sec-Fetch-Site") ?? "")
  ) {
    res.status(403).json({ error: "Cross-origin access is not enabled" });
    return;
  }
  next();
});
router.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).json({ error: "This CAPA API is read-only" });
    return;
  }
  next();
});
router.use(requireModule("oebt"));

// Explicit allowlist: future private columns must not be exposed implicitly.
const fields = {
  id: capa.id,
  capaNo: capa.capaNo,
  runningNumber: capa.runningNumber,
  dateIssued: capa.dateIssued,
  capaType: capa.capaType,
  issuedBy: capa.issuedBy,
  issuedTo: capa.issuedTo,
  nonconformityDescription: capa.nonconformityDescription,
  status: capa.status,
  dateClosed: capa.dateClosed,
  sourceOfProblem: capa.sourceOfProblem,
  reportDate: capa.reportDate,
  problemDescription: capa.problemDescription,
  impactDepartment: capa.impactDepartment,
  errorDetectedBy: capa.errorDetectedBy,
  clientPicNames: capa.clientPicNames,
  dateOfOccurrence: capa.dateOfOccurrence,
  problemIdentifiedBy: capa.problemIdentifiedBy,
  eventTitle: capa.eventTitle,
  eventType: capa.eventType,
  impactsForClient: capa.impactsForClient,
  impactsForLenog: capa.impactsForLenog,
  teamTenureCapacity: capa.teamTenureCapacity,
  executiveSummary: capa.executiveSummary,
  controlFailures: capa.controlFailures,
  rootCause: capa.rootCause,
  correctiveActions: capa.correctiveActions,
  preventiveRequired: capa.preventiveRequired,
  preventiveActions: capa.preventiveActions,
  closureRemarks: capa.closureRemarks,
  closureBullets: capa.closureBullets,
  approvedByName: capa.approvedByName,
  approvedByTitle: capa.approvedByTitle,
  approvedDate: capa.approvedDate,
  approverComments: capa.approverComments,
  createdAt: capa.createdAt,
  updatedAt: capa.updatedAt,
};

const capabilities = {
  approvalProgress: "not_tracked",
  approvalFields: "recorded_report_fields_only",
  attachments: "not_linked_to_capa",
  commentThreads: "not_tracked",
  comments: "approverComments_field_only",
  activityHistory: "not_tracked",
  auditHistory: "not_tracked",
} as const;

const text = z.string().trim().min(1).max(200);
const querySchema = z
  .object({
    page: z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number)
      .pipe(z.number().int().max(100000))
      .default(1),
    pageSize: z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number)
      .pipe(z.number().int().max(100))
      .default(25),
    q: text.optional(),
    status: z.enum(["Open", "Closed"]).optional(),
    capaType: text.optional(),
    issuedBy: text.optional(),
    issuedTo: text.optional(),
    dateIssuedFrom: z.iso.date().optional(),
    dateIssuedTo: z.iso.date().optional(),
  })
  .strict()
  .refine(
    (value) =>
      !value.dateIssuedFrom ||
      !value.dateIssuedTo ||
      value.dateIssuedFrom <= value.dateIssuedTo,
    {
      message: "dateIssuedFrom must not be after dateIssuedTo",
      path: ["dateIssuedFrom"],
    },
  );

router.get("/reports", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }
  const {
    page,
    pageSize,
    q,
    status,
    capaType,
    issuedBy,
    issuedTo,
    dateIssuedFrom,
    dateIssuedTo,
  } = parsed.data;
  // Search is a literal substring; %, _ and backslash are not wildcards.
  const pattern = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : undefined;
  const where = and(
    pattern
      ? or(
          ...[
            capa.capaNo,
            capa.capaType,
            capa.issuedBy,
            capa.issuedTo,
            capa.nonconformityDescription,
            capa.problemDescription,
            capa.eventTitle,
            capa.rootCause,
          ].map((column) => ilike(column, pattern)),
        )
      : undefined,
    status ? eq(capa.status, status) : undefined,
    capaType ? eq(capa.capaType, capaType) : undefined,
    issuedBy ? eq(capa.issuedBy, issuedBy) : undefined,
    issuedTo ? eq(capa.issuedTo, issuedTo) : undefined,
    dateIssuedFrom ? gte(capa.dateIssued, dateIssuedFrom) : undefined,
    dateIssuedTo ? lte(capa.dateIssued, dateIssuedTo) : undefined,
  );
  // Count and page describe the same snapshot. The database also enforces
  // read-only transactions, independent of the HTTP method guard.
  const result = await db.transaction(
    async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(capa)
        .where(where);
      const data = await tx
        .select(fields)
        .from(capa)
        .where(where)
        .orderBy(asc(capa.runningNumber), asc(capa.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return {
        data,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
        capabilities,
      };
    },
    { accessMode: "read only", isolationLevel: "repeatable read" },
  );
  res.json(result);
});

router.get("/reports/:id", async (req, res) => {
  const parsed = z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().int().max(2147483647))
    .safeParse(req.params.id);
  if (!parsed.success || Object.keys(req.query).length !== 0) {
    res.status(400).json({ error: "Invalid record ID or query parameters" });
    return;
  }
  const data = await db.transaction(
    async (tx) => {
      const [row] = await tx
        .select(fields)
        .from(capa)
        .where(eq(capa.id, parsed.data));
      return row;
    },
    { accessMode: "read only" },
  );
  if (!data) {
    res.status(404).json({ error: "CAPA record not found" });
    return;
  }
  res.json({ data, capabilities });
});

router.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});
// The app's general error handler returns DB error text. This API deliberately
// withholds SQL, parameters and infrastructure details from integration clients.
const handleError: ErrorRequestHandler = (_err, _req, res, _next) => {
  res.status(500).json({ error: "Unable to retrieve CAPA records" });
};
router.use(handleError);

export default router;
