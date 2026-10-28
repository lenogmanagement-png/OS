import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  and,
  eq,
  inArray,
  sql,
  desc,
  asc,
  ilike,
  or,
  count,
} from "drizzle-orm";
import {
  db,
  FORM_CATEGORIES,
  facilityRequestWorkflowsTable as workflows,
  facilityRequestEventsTable as events,
  facilityRequestStaffTable as staff,
  facilityFormWorkflowPoliciesTable as policies,
  facilityRequestConfigEventsTable as configEvents,
  facilityFormSubmissionsTable as submissions,
  facilityFormTemplatesTable as templates,
  usersTable,
  facilityRequestApproversTable as approvers,
  facilityRequestArchivesTable as archives,
} from "@workspace/db";
import { hasModuleAccess, canWriteModule } from "@workspace/db/permissions";
import { FACILITY_REQUEST_STATUSES } from "../../../../lib/db/src/facility-workflow-rules";
import { requireModule } from "../middlewares/auth";
import {
  facilityRoute,
  FacilityWorkflowError,
  facilityWorkflowReady,
  facilityStaffFor,
  requireFacilityStaff,
  facilityWorkflowFor,
  facilityEvent,
  transitionFacilityRequest,
  facilityApproverFor,
  canManageFacilityApprovers,
} from "./facilityWorkflow";
import { activeFacilityRequest, canDeleteFacilityRequests, facilityArchiveFor, requireActiveFacilityRequest, facilityArchiveReady } from "./facilityRequestArchives";
const router: IRouter = Router();
router.use(
  "/facility/request-management",
  requireModule("facility_management"),
);
const idSchema = z.coerce.number().int().min(1).max(2147483647);
const revisionSchema = z.number().int().nonnegative();
const remark = z.string().trim().min(1).max(5000);
const ref = (id: number) => `FM-${String(id).padStart(6, "0")}`;
async function ready() {
  if (!(await facilityWorkflowReady()))
    throw new FacilityWorkflowError(
      503,
      "Request Management is not enabled in this environment. E-Form Templates and My Requests remain available.",
    );
}
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const value = schema.safeParse(input);
  if (!value.success)
    throw new FacilityWorkflowError(
      400,
      value.error.issues.map((i) => i.message).join(" "),
    );
  return value.data;
}
function admin(user: { role: string }) {
  if (user.role !== "super_admin")
    throw new FacilityWorkflowError(
      403,
      "Facility configuration requires an existing super admin. This does not confer approval authority.",
    );
}
async function scoped(
  id: number,
  user: Express.Request["user"],
  tx = db as import("./facilityWorkflow").FacilityExecutor,
  lock = false,
) {
  const workflow = await facilityWorkflowFor(tx, id, lock);
  if (!workflow)
    throw new FacilityWorkflowError(404, "Managed request not found.");
  if (await canDeleteFacilityRequests(tx, user!)) return workflow;
  if (await facilityArchiveFor(tx, id)) throw new FacilityWorkflowError(404, "Managed request not found.");
  const mapping = await facilityStaffFor(tx, user!);
  const approval = await facilityApproverFor(tx, user!);
  const staffAccess = mapping?.categories.includes(workflow.category) && (mapping.coordinate || mapping.close || workflow.assigneeId === user!.id);
  if (!staffAccess && !approval?.categories.includes(workflow.category))
    throw new FacilityWorkflowError(mapping || approval ? 404 : 403, "Managed request not found.");
  return workflow;
}
router.get(
  "/facility/request-management/access",
  facilityRoute(async (req, res) => {
    await ready();
    const mapping = await facilityStaffFor(db, req.user!);
    const approval = await facilityApproverFor(db, req.user!);
    res.json({
      canDelete: await canDeleteFacilityRequests(db, req.user!),
      deletionSchemaReady: await facilityArchiveReady(),
      staff: mapping ?? null,
      canConfigure: req.user!.role === "super_admin",
      approver: approval ?? null,
      canApprove: !!approval,
      canManageApprovers: await canManageFacilityApprovers(db, req.user!),
      approvalNotice: "Only explicitly designated Facility approvers may decide requests in their configured categories.",
    });
  }),
);
router.get(
  "/facility/request-management/configuration",
  facilityRoute(async (req, res) => {
    await ready();
    if (req.user!.role !== "super_admin" && !await canManageFacilityApprovers(db, req.user!))
      throw new FacilityWorkflowError(403, "Facility configuration is restricted.");
    const [mappings, formPolicies, forms, users, approvalMappings] = await Promise.all([
      db.select().from(staff),
      db.select().from(policies),
      db
        .select({
          id: templates.id,
          name: templates.name,
          category: templates.category,
        })
        .from(templates),
      db.select().from(usersTable),
      db.select().from(approvers),
    ]);
    res.json({
      staff: mappings,
      policies: formPolicies,
      approvers: approvalMappings,
      templates: forms,
      users: users
        .filter((u) => hasModuleAccess(u, "facility_management") || approvalMappings.some(m => m.userId === u.id))
        .map((u) => ({
          id: u.id,
          name: [u.firstName, u.lastName].join(" "),
          canWrite: canWriteModule(u, "facility_management"),
        })),
    });
  }),
);
router.patch(
  "/facility/request-management/configuration/staff/:id",
  facilityRoute(async (req, res) => {
    await ready();
    admin(req.user!);
    const userId = parse(idSchema, req.params.id);
    const body = parse(
      z
        .object({
          categories: z.array(z.enum(FORM_CATEGORIES)).min(1).max(4),
          coordinate: z.boolean(),
          process: z.boolean(),
          close: z.boolean(),
        })
        .strict(),
      req.body,
    );
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (!user || !canWriteModule(user, "facility_management"))
      throw new FacilityWorkflowError(
        400,
        "Choose an approved employee with Facility write access.",
      );
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73110, ${userId})`);
      const [previous] = await tx
        .select()
        .from(staff)
        .where(eq(staff.userId, userId));
      await tx
        .insert(staff)
        .values({ userId, ...body, configuredById: req.user!.id })
        .onConflictDoUpdate({
          target: staff.userId,
          set: { ...body, configuredById: req.user!.id, updatedAt: new Date() },
        });
      await tx
        .insert(configEvents)
        .values({
          actorId: req.user!.id,
          type: "staff",
          targetId: userId,
          metadata: { previous: previous ?? null, current: body },
        });
    });
    res.json({ ok: true });
  }),
);
router.patch(
  "/facility/request-management/configuration/forms/:id",
  facilityRoute(async (req, res) => {
    await ready();
    admin(req.user!);
    const templateId = parse(idSchema, req.params.id);
    const body = parse(
      z.object({ approvalRequired: z.boolean() }).strict(),
      req.body,
    );
    const [template] = await db
      .select()
      .from(templates)
      .where(eq(templates.id, templateId));
    if (!template) throw new FacilityWorkflowError(404, "Template not found.");
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73111, ${templateId})`);
      const [previous] = await tx
        .select()
        .from(policies)
        .where(eq(policies.templateId, templateId));
      await tx
        .insert(policies)
        .values({ templateId, ...body, configuredById: req.user!.id })
        .onConflictDoUpdate({
          target: policies.templateId,
          set: { ...body, configuredById: req.user!.id, updatedAt: new Date() },
        });
      await tx
        .insert(configEvents)
        .values({
          actorId: req.user!.id,
          type: "policy",
          targetId: templateId,
          metadata: { previous: previous ?? null, current: body },
        });
    });
    res.json({ ok: true });
  }),
);
router.patch(
  "/facility/request-management/configuration/approvers/:id",
  facilityRoute(async (req, res) => {
    await ready();
    const userId = parse(idSchema, req.params.id);
    const body = parse(z.object({ categories: z.array(z.enum(FORM_CATEGORIES)).min(1).max(4), enabled: z.boolean(), remarks: remark, expectedUpdatedAt: z.string().datetime().nullable().optional() }).strict(), req.body);
    await db.transaction(async tx => {
      if (!await canManageFacilityApprovers(tx, req.user!))
        throw new FacilityWorkflowError(403, "Independently verified existing Facility configuration authority is required. Administrator status alone is insufficient.");
      if (body.enabled && userId === req.user!.id)
        throw new FacilityWorkflowError(403, "Approver administrators cannot grant themselves request-approval authority.");
      const [user] = await tx.select().from(usersTable).where(eq(usersTable.id, userId));
      if (!user || (body.enabled && !canWriteModule(user, "facility_management")))
        throw new FacilityWorkflowError(400, "An approver must be an approved employee with Facility write access.");
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73113, ${userId})`);
      const [previous] = await tx.select().from(approvers).where(eq(approvers.userId, userId));
      if (body.expectedUpdatedAt !== undefined && (previous?.updatedAt.toISOString() ?? null) !== body.expectedUpdatedAt)
        throw new FacilityWorkflowError(409, "Approver assignments changed. Refresh before saving.");
      const values = { categories: [...new Set(body.categories)], enabled: body.enabled, configuredById: req.user!.id, updatedAt: new Date(Math.max(Date.now(),(previous?.updatedAt.getTime()??0)+1)) };
      await tx.insert(approvers).values({ userId, ...values }).onConflictDoUpdate({target:approvers.userId, set:values});
      await tx.insert(configEvents).values({actorId:req.user!.id, type:"approver",targetId:userId,metadata:{previous:previous??null,current:values,remarks:body.remarks}});
    });
    res.json({ok:true});
  }),
);
router.get(
  "/facility/request-management/configuration/approvers/history",
  facilityRoute(async (req, res) => {
    await ready();
    if (!await canManageFacilityApprovers(db, req.user!))
      throw new FacilityWorkflowError(403, "Verified Facility approver-configuration authority is required.");
    const query = parse(z.object({page:z.coerce.number().int().min(1).max(1000000).default(1)}).strict(), req.query);
    const where = inArray(configEvents.type, ["approver", "approver_replacement"]);
    const [items, [total]] = await Promise.all([
      db.select({
        id:configEvents.id, actorId:configEvents.actorId, type:configEvents.type,
        targetId:configEvents.targetId, metadata:configEvents.metadata, createdAt:configEvents.createdAt,
        actorName:sql<string>`coalesce((SELECT concat_ws(' ',u.first_name,u.last_name) FROM users u WHERE u.id=${configEvents.actorId}), 'Unavailable account')`,
      }).from(configEvents).where(where).orderBy(desc(configEvents.id)).limit(20).offset((query.page-1)*20),
      db.select({total:count()}).from(configEvents).where(where),
    ]);
    res.json({items,total:Number(total?.total??0),page:query.page,pageSize:20});
  }),
);
router.post(
  "/facility/request-management/configuration/approvers/replace",
  facilityRoute(async (req, res) => {
    await ready();
    const body = parse(z.object({
      fromUserId:idSchema,toUserId:idSchema,categories:z.array(z.enum(FORM_CATEGORIES)).min(1).max(4),
      remarks:remark,expectedUpdatedAt:z.string().datetime(),expectedTargetUpdatedAt:z.string().datetime().nullable(),
    }).strict(),req.body);
    await db.transaction(async tx=>{
      if (!await canManageFacilityApprovers(tx,req.user!))
        throw new FacilityWorkflowError(403,"Verified Facility approver-configuration authority is required.");
      if (body.fromUserId===body.toUserId) throw new FacilityWorkflowError(400,"Choose a different replacement approver.");
      if (body.toUserId===req.user!.id) throw new FacilityWorkflowError(403,"Approver administrators cannot grant themselves request-approval authority.");
      // Single-mapping updates use this advisory namespace; sort IDs to prevent replacement deadlocks.
      for(const userId of [body.fromUserId,body.toUserId].sort((a,b)=>a-b))
        await tx.execute(sql`SELECT pg_advisory_xact_lock(73113, ${userId})`);
      const [source]=await tx.select().from(approvers).where(eq(approvers.userId,body.fromUserId));
      const [target]=await tx.select().from(approvers).where(eq(approvers.userId,body.toUserId));
      if(!source?.enabled || source.updatedAt.toISOString()!==body.expectedUpdatedAt || (target?.updatedAt.toISOString()??null)!==body.expectedTargetUpdatedAt)
        throw new FacilityWorkflowError(409,"Approver assignments changed. Refresh before replacing.");
      const categories=[...new Set(body.categories)];
      if(categories.some(category=>!source.categories.includes(category)))
        throw new FacilityWorkflowError(400,"Select only categories assigned to the current approver.");
      const [user]=await tx.select().from(usersTable).where(eq(usersTable.id,body.toUserId));
      if(!user || !canWriteModule(user,"facility_management"))
        throw new FacilityWorkflowError(400,"Choose an approved employee with Facility write access.");
      const remaining=source.categories.filter(category=>!categories.includes(category as typeof categories[number]));
      const stamp=new Date(Math.max(Date.now(),source.updatedAt.getTime()+1,(target?.updatedAt.getTime()??0)+1));
      const sourceValues={categories:remaining.length?remaining:source.categories,enabled:remaining.length>0,configuredById:req.user!.id,updatedAt:stamp};
      const targetValues={categories:[...new Set([...(target?.enabled?target.categories:[]),...categories])],enabled:true,configuredById:req.user!.id,updatedAt:stamp};
      await tx.update(approvers).set(sourceValues).where(eq(approvers.userId,body.fromUserId));
      await tx.insert(approvers).values({userId:body.toUserId,...targetValues}).onConflictDoUpdate({target:approvers.userId,set:targetValues});
      const [pending]=await tx.select({total:count()}).from(workflows).where(and(eq(workflows.status,"Awaiting Approval"),inArray(workflows.category,categories),await activeFacilityRequest(workflows.submissionId,tx)));
      await tx.insert(configEvents).values({actorId:req.user!.id,type:"approver_replacement",targetId:body.fromUserId,metadata:{
        fromUserId:body.fromUserId,toUserId:body.toUserId,categories,remarks:body.remarks,
        previous:{source,target:target??null},current:{source:sourceValues,target:targetValues},pendingRequests:Number(pending?.total??0),
      }});
      // Pending requests resolve against current category mappings. Never rewrite a decision or submission.
    });
    res.json({ok:true});
  }),
);
router.get(
  "/facility/request-management",
  facilityRoute(async (req, res) => {
    await ready();
    const mapping = await facilityStaffFor(db, req.user!);
    const approval = await facilityApproverFor(db, req.user!);
    const deletionAdmin = await canDeleteFacilityRequests(db, req.user!);
    if (!mapping && !approval && !deletionAdmin)
      throw new FacilityWorkflowError(403, "Request Management requires an explicit Facility staff or approver mapping.");
    const q = parse(
      z
        .object({
          view: z.enum(["active", "deleted"]).default("active"),
          page: z.coerce.number().int().min(1).max(1000000).default(1),
          pageSize: z.coerce.number().int().min(1).max(50).default(10),
          search: z.string().trim().max(200).default(""),
          status: z.enum(FACILITY_REQUEST_STATUSES).optional(),
          category: z.enum(FORM_CATEGORIES).optional(),
          templateId: idSchema.optional(),
          requesterId: idSchema.optional(),
          assigneeId: idSchema.optional(),
          submittedFrom: z.iso.date().optional(),
          submittedTo: z.iso.date().optional(),
          assignedToMe: z.enum(["true", "false"]).optional(),
          sort: z
            .enum(["reference", "formName", "status"])
            .default("reference"),
          direction: z.enum(["asc", "desc"]).default("desc"),
        })
        .strict()
        .refine(q => !q.submittedFrom || !q.submittedTo || q.submittedFrom <= q.submittedTo, {
          message: "The submission end date must be on or after the start date.",
        }),
      req.query,
    );
    const staffScope = mapping ? and(
      inArray(workflows.category, mapping.categories),
      !mapping.coordinate && !mapping.close ? eq(workflows.assigneeId, req.user!.id) : undefined,
    ) : undefined;
    const approvalScope = approval ? inArray(workflows.category, approval.categories) : undefined;
    if (q.view === "deleted" && !deletionAdmin) throw new FacilityWorkflowError(403, "Explicit Facility deletion authority is required.");
    const active = await activeFacilityRequest(submissions.id);
    const scope = [deletionAdmin ? sql`true` : or(staffScope, approvalScope)!, q.view === "deleted" ? sql`NOT (${active})` : active];
    if (q.assignedToMe === "true") scope.push(eq(workflows.assigneeId, req.user!.id));
    const literal = q.search.replace(/[\\%_]/g, "\\$&");
    const filteredScope = and(
      ...scope,
      q.category ? eq(workflows.category, q.category) : undefined,
      q.templateId ? eq(submissions.templateId, q.templateId) : undefined,
      q.requesterId ? eq(submissions.submittedById, q.requesterId) : undefined,
      q.assigneeId ? eq(workflows.assigneeId, q.assigneeId) : undefined,
      q.submittedFrom ? sql`${submissions.createdAt} >= (${q.submittedFrom}::date::timestamp AT TIME ZONE 'UTC')` : undefined,
      q.submittedTo ? sql`${submissions.createdAt} < ((${q.submittedTo}::date + 1)::timestamp AT TIME ZONE 'UTC')` : undefined,
      q.search
        ? or(
            ilike(workflows.formName, `%${literal}%`),
            ilike(submissions.submittedBy, `%${literal}%`),
            ilike(
              sql<string>`'FM-' || lpad(${workflows.submissionId}::text, greatest(6,length(${workflows.submissionId}::text)), '0')`,
              `%${literal}%`,
            ),
          )
        : undefined,
    );
    const where = and(filteredScope, q.status ? eq(workflows.status, q.status) : undefined);
    const sortColumn =
      q.sort === "formName"
        ? workflows.formName
        : q.sort === "status"
          ? workflows.status
          : workflows.submissionId;
    const order = q.direction === "asc" ? asc : desc;
    const [items, [total], summary, choices] = await Promise.all([
      db
        .select({
          workflow: workflows,
          submittedBy: submissions.submittedBy,
          submittedAt: submissions.createdAt,
          assigneeName: sql<
            string | null
          >`nullif(concat_ws(' ',${usersTable.firstName},${usersTable.lastName}), '')`,
        })
        .from(workflows)
        .innerJoin(submissions, eq(workflows.submissionId, submissions.id))
        .leftJoin(usersTable, eq(usersTable.id, workflows.assigneeId))
        .where(where)
        .orderBy(order(sortColumn), order(workflows.submissionId))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ total: count() }).from(workflows)
        .innerJoin(submissions, eq(workflows.submissionId, submissions.id)).where(where),
      db
        .select({ status: workflows.status, count: count() })
        .from(workflows)
        .innerJoin(submissions, eq(workflows.submissionId, submissions.id))
        .where(filteredScope)
        .groupBy(workflows.status),
      // Derive options from visible requests, never from the global user directory.
      // New templates appear automatically after their first scoped submission.
      db.selectDistinct({
        templateId: submissions.templateId, formName: workflows.formName,
        requesterId: submissions.submittedById, requesterName: submissions.submittedBy,
        assigneeId: workflows.assigneeId,
        assigneeName: sql<string | null>`nullif(concat_ws(' ',${usersTable.firstName},${usersTable.lastName}), '')`,
      }).from(workflows)
        .innerJoin(submissions, eq(workflows.submissionId, submissions.id))
        .leftJoin(usersTable, eq(usersTable.id, workflows.assigneeId))
        .where(and(...scope)),
    ]);
    res.json({
      items: items.map((row) => ({
        ...row,
        reference: ref(row.workflow.submissionId),
      })),
      total: Number(total?.total ?? 0),
      page: q.page,
      pageSize: q.pageSize,
      summary,
      filterOptions: {
        templates: [...new Map(choices.map(r => [r.templateId, { id: r.templateId, name: r.formName }])).values()].sort((a,b) => a.name.localeCompare(b.name)),
        requesters: [...new Map(choices.filter(r => r.requesterId !== null).map(r => [r.requesterId!, { id: r.requesterId!, name: r.requesterName || `Employee #${r.requesterId}` }])).values()].sort((a,b) => a.name.localeCompare(b.name)),
        assignees: [...new Map(choices.filter(r => r.assigneeId !== null).map(r => [r.assigneeId!, { id: r.assigneeId!, name: r.assigneeName || `Employee #${r.assigneeId}` }])).values()].sort((a,b) => a.name.localeCompare(b.name)),
      },
    });
  }),
);
router.get(
  "/facility/request-management/:id",
  facilityRoute(async (req, res) => {
    await ready();
    const id = parse(idSchema, req.params.id);
    const workflow = await scoped(id, req.user);
    const [submission] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, id));
    const history = await db
      .select()
      .from(events)
      .where(eq(events.submissionId, id))
      .orderBy(events.id);
    const members = await db
      .select()
      .from(staff)
      .where(sql`${workflow.category} = ANY(${staff.categories})`);
    const users = await db
      .select()
      .from(usersTable)
      .where(
        inArray(
          usersTable.id,
          members.map((m) => m.userId),
        ),
      );
    res.json({
      archive: await facilityArchiveFor(db, id),
      workflow,
      submission,
      history,
      reference: ref(id),
      assignees: users
        .filter(
          (u) =>
            canWriteModule(u, "facility_management") &&
            members.some((m) => m.userId === u.id && m.process),
        )
        .map((u) => ({ id: u.id, name: [u.firstName, u.lastName].join(" ") })),
    });
  }),
);
router.post(
  "/facility/request-management/:id/assignment",
  facilityRoute(async (req, res) => {
    await ready();
    const id = parse(idSchema, req.params.id);
    const body = parse(
      z
        .object({
          assigneeId: idSchema,
          revision: revisionSchema,
          remarks: remark,
        })
        .strict(),
      req.body,
    );
    await db.transaction(async (tx) => {
      const w = await scoped(id, req.user, tx, true);
      await requireActiveFacilityRequest(tx, id);
      await requireFacilityStaff(tx, req.user!, w.category, "coordinate");
      if (["Closed", "Rejected", "Completed"].includes(w.status))
        throw new FacilityWorkflowError(
          409,
          "This request cannot be reassigned.",
        );
      if (w.revision !== body.revision)
        throw new FacilityWorkflowError(
          409,
          "Request changed. Refresh before trying again.",
        );
      const [user] = await tx
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, body.assigneeId));
      if (!user || !canWriteModule(user, "facility_management"))
        throw new FacilityWorkflowError(
          400,
          "Assignee is unavailable or lacks Facility write access.",
        );
      await requireFacilityStaff(tx, user, w.category, "process", user.id);
      await tx
        .update(workflows)
        .set({
          assigneeId: user.id,
          revision: w.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(workflows.submissionId, id));
      await facilityEvent(tx, id, req.user!, "assignment", body.remarks, {
        from: w.assigneeId,
        to: user.id,
      });
    });
    res.json({ ok: true });
  }),
);
router.post(
  "/facility/request-management/:id/transition",
  facilityRoute(async (req, res) => {
    await ready();
    const id = parse(idSchema, req.params.id);
    const body = parse(
      z
        .object({
          status: z.enum(FACILITY_REQUEST_STATUSES),
          revision: revisionSchema,
          remarks: z.string().trim().max(5000).default(""),
        })
        .strict(),
      req.body,
    );
    const result = await db.transaction((tx) =>
      transitionFacilityRequest(
        tx,
        req.user!,
        id,
        body.revision,
        body.status,
        body.remarks,
      ),
    );
    res.json(result);
  }),
);
router.post(
  "/facility/request-management/:id/comments",
  facilityRoute(async (req, res) => {
    await ready();
    const id = parse(idSchema, req.params.id);
    const body = parse(
      z
        .object({
          remarks: remark,
          visibility: z.enum(["employee", "internal"]),
        })
        .strict(),
      req.body,
    );
    await db.transaction(async (tx) => {
      const w = await scoped(id, req.user, tx, true);
      await requireActiveFacilityRequest(tx, id);
      if (["Closed", "Rejected"].includes(w.status))
        throw new FacilityWorkflowError(409, "This request is closed.");
      await facilityEvent(
        tx,
        id,
        req.user!,
        "comment",
        body.remarks,
        {},
        body.visibility,
      );
    });
    res.status(201).json({ ok: true });
  }),
);
router.post(
  "/facility/my-requests/:id/comments",
  requireModule("facility_management"),
  facilityRoute(async (req, res) => {
    await ready();
    const id = parse(idSchema, req.params.id);
    const body = parse(z.object({ remarks: remark }).strict(), req.body);
    await db.transaction(async (tx) => {
      const w = await facilityWorkflowFor(tx, id, true);
      const [submission] = await tx
        .select()
        .from(submissions)
        .where(
          and(
            eq(submissions.id, id),
            eq(submissions.submittedById, req.user!.id),
          ),
        );
      if (!w || !submission)
        throw new FacilityWorkflowError(404, "Managed request not found.");
      await requireActiveFacilityRequest(tx, id);
      if (["Closed", "Rejected"].includes(w.status))
        throw new FacilityWorkflowError(409, "This request is closed.");
      await facilityEvent(tx, id, req.user!, "comment", body.remarks);
    });
    res.status(201).json({ ok: true });
  }),
);
router.post("/facility/request-management/:id/:archiveAction", facilityRoute(async (req, res) => {
  await ready();
  const action = parse(z.enum(["soft-delete", "restore"]), req.params.archiveAction);
  const id = parse(idSchema, req.params.id);
  await db.transaction(async tx => {
    if (!await canDeleteFacilityRequests(tx, req.user!))
      throw new FacilityWorkflowError(403, "Explicit, independently verified Facility deletion authority is required.");
    const body = parse(z.object({revision:revisionSchema,reason:remark,confirmation:z.string()}).strict(), req.body);
    if (body.confirmation !== ref(id)) throw new FacilityWorkflowError(400,"Type the exact request reference to confirm.");
    const w = await facilityWorkflowFor(tx,id,true);
    if (!w) throw new FacilityWorkflowError(404,"Managed request not found.");
    if (w.revision !== body.revision) throw new FacilityWorkflowError(409,"Request changed. Refresh before trying again.");
    const previous = await facilityArchiveFor(tx,id);
    if ((action === "restore") !== !!previous) throw new FacilityWorkflowError(409,"Request archive state changed. Refresh before trying again.");
    const deleted = action === "soft-delete";
    if (deleted) {
      const values = {deleted:true,deletedById:req.user!.id,deletedAt:new Date(),reason:body.reason};
      await tx.insert(archives).values({submissionId:id,...values}).onConflictDoUpdate({target:archives.submissionId,set:values});
    } else await tx.update(archives).set({deleted:false}).where(eq(archives.submissionId,id));
    await tx.update(workflows).set({revision:w.revision+1,updatedAt:new Date()}).where(eq(workflows.submissionId,id));
    await facilityEvent(tx,id,req.user!,deleted?"administrative_delete":"administrative_restore",body.reason,{previousArchive:previous,status:w.status},"internal");
  });
  res.json({ok:true});
}));
export default router;
