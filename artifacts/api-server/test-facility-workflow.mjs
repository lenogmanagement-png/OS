// Real API/PostgreSQL integration tests. Requires an explicitly supplied disposable loopback DB.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
const require = createRequire(
  new URL("../../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg");
const database = process.env.OPS_FACILITY_TEST_DATABASE_URL;
const api = process.env.OPS_FACILITY_TEST_URL;
if (!database || !api)
  throw new Error(
    "Set OPS_FACILITY_TEST_DATABASE_URL and OPS_FACILITY_TEST_URL to isolated local test services.",
  );
const d = new URL(database),
  u = new URL(api);
if (
  !["127.0.0.1", "localhost"].includes(d.hostname) ||
  !d.pathname.startsWith("/facility_phase3_") ||
  !["127.0.0.1", "localhost"].includes(u.hostname)
)
  throw new Error(
    "These tests accept only disposable facility_phase3_* loopback databases and local APIs.",
  );
const pg = new Client({ connectionString: database });
await pg.connect();
const suffix = randomBytes(5).toString("hex"),
  accounts = {};
for (const [name, role, grants, view] of [
  ["admin", "super_admin", ["facility_management"], []],
  ["authority", "user", ["facility_management"], []],
  ["approver", "user", ["facility_management"], []],
  ["configurationAdmin", "super_admin", ["facility_management"], []],
  ["designatedAdmin", "super_admin", ["facility_management"], []],
  ["replacement", "user", ["facility_management"], []],
  ["coordinator", "user", ["facility_management"], []],
  ["processor", "user", ["facility_management"], []],
  ["employee", "user", ["facility_management"], []],
  ["colleague", "user", ["facility_management"], []],
  ["viewer", "user", ["facility_management"], ["facility_management"]],
  ["ungranted", "user", [], []],
]) {
  const {
    rows: [user],
  } = await pg.query(
    "INSERT INTO users(first_name,last_name,company_type,email,phone,password_hash,role,status,module_access,module_view_only) VALUES ($1,$2,'lenog',$3,'000','sso-only',$4,'approved',$5,$6) RETURNING id",
    [
      "Phase3",
      name,
      `${suffix}-${name}@facility-test.invalid`,
      role,
      grants,
      view,
    ],
  );
  const token = randomBytes(32).toString("hex");
  await pg.query(
    "INSERT INTO sessions(token,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [token, user.id],
  );
  accounts[name] = { id: user.id, token };
}
async function send(name, method, path, data, status = 200) {
  const response = await fetch(api + "/api/facility" + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(name ? { cookie: "session=" + accounts[name].token } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const body = await response.json();
  assert.equal(
    response.status,
    status,
    `${name} ${method} ${path}: ${JSON.stringify(body)}`,
  );
  return body;
}
let template,
  approvalForm,
  request,
  blocked,
  historical,
  bookingRequest,
  reservation, browserApproval, browserRejection;
const fields = [
  { key: "purpose", label: "Purpose", type: "text", required: true },
];
const versionBody = (t) => ({
  templateId: t.id,
  templateUpdatedAt: t.updatedAt,
  values: { purpose: "Real PostgreSQL workflow " + suffix },
});
async function detail(id, name = "coordinator") {
  return send(name, "GET", "/request-management/" + id);
}
async function transition(
  id,
  status,
  name = "coordinator",
  remarks = "Test processing outcome",
) {
  const { workflow } = await detail(id);
  return send(name, "POST", `/request-management/${id}/transition`, {
    status,
    revision: workflow.revision,
    remarks,
  });
}
async function assign(id, name = "coordinator") {
  const { workflow } = await detail(id);
  return send(name, "POST", `/request-management/${id}/assignment`, {
    assigneeId: accounts.processor.id,
    revision: workflow.revision,
    remarks: "Assigned to authorized test processor",
  });
}
await test("Facility Phase 3 real database and API regression", async (t) => {
  await t.test(
    "existing grants confer neither staff nor approval authority; configuration is explicit",
    async () => {
      const access = await send("admin", "GET", "/request-management/access");
      assert.equal(access.canConfigure, true);
      assert.equal(access.canApprove, false);
      assert.equal(access.staff, null);
      await send("admin", "GET", "/request-management", undefined, 403);
      await send("employee", "GET", "/request-management", undefined, 403);
      await send(
        "employee",
        "GET",
        "/request-management/configuration",
        undefined,
        403,
      );
      const mapping = {
        categories: ["transport", "logistics", "office", "facility_booking"],
        coordinate: true,
        process: true,
        close: true,
      };
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/staff/${accounts.coordinator.id}`,
        { ...mapping, approve: true },
        400,
      );
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/staff/${accounts.coordinator.id}`,
        mapping,
      );
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/staff/${accounts.processor.id}`,
        {
          categories: ["transport", "facility_booking"],
          coordinate: false,
          process: true,
          close: false,
        },
      );
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/staff/${accounts.viewer.id}`,
        mapping,
        400,
      );
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/staff/${accounts.admin.id}`,
        mapping,
      );
      const adminMapped = await send(
        "admin",
        "GET",
        "/request-management/access",
      );
      assert.equal(adminMapped.canApprove, false);
    },
  );
  await t.test(
    "new submissions reuse IDs and snapshots; historical submissions remain unenrolled",
    async () => {
      template = await send(
        "employee",
        "POST",
        "/form-templates",
        {
          name: "Workflow " + suffix,
          category: "transport",
          status: "Published",
          fields,
        },
        201,
      );
      const {
        rows: [old],
      } = await pg.query(
        "INSERT INTO facility_form_submissions(template_id,values,field_snapshot,submitted_by_id,submitted_by) VALUES($1,$2,$3,$4,'Historical employee') RETURNING id",
        [
          template.id,
          { purpose: "Historical" },
          JSON.stringify(fields),
          accounts.employee.id,
        ],
      );
      historical = old;
      request = await send(
        "employee",
        "POST",
        "/my-requests",
        versionBody(template),
        201,
      );
      const own = await send(
        "employee",
        "GET",
        "/my-requests/" + request.submission.id,
      );
      assert.equal(own.workflow.status, "Submitted");
      assert.equal(own.workflow.submissionId, request.submission.id);
      assert.equal(own.history.length, 1);
      const legacy = await send(
        "employee",
        "GET",
        "/my-requests/" + historical.id,
      );
      assert.equal(legacy.workflow, null);
      const directory = await send("coordinator", "GET", "/request-management");
      assert.ok(
        directory.items.some(
          (i) => i.workflow.submissionId === request.submission.id,
        ),
      );
      assert.ok(
        !directory.items.some((i) => i.workflow.submissionId === historical.id),
      );
      const retry = await send(
        "employee",
        "POST",
        "/my-requests",
        versionBody(template),
      );
      assert.equal(retry.duplicate, true);
      assert.equal(retry.submission.id, request.submission.id);
    },
  );
  await t.test(
    "backend ownership, queue scope and comment visibility cannot be bypassed",
    async () => {
      const id = request.submission.id;
      await send("colleague", "GET", "/my-requests/" + id, undefined, 404);
      await send(
        "employee",
        "GET",
        "/request-management/" + id,
        undefined,
        403,
      );
      await send(
        "processor",
        "GET",
        "/request-management/" + id,
        undefined,
        404,
      );
      await send(
        "coordinator",
        "POST",
        `/request-management/${id}/comments`,
        { remarks: "Private operations note", visibility: "internal" },
        201,
      );
      await send(
        "coordinator",
        "POST",
        `/request-management/${id}/comments`,
        { remarks: "Employee-visible update", visibility: "employee" },
        201,
      );
      await send(
        "employee",
        "POST",
        `/my-requests/${id}/comments`,
        { remarks: "Employee clarification" },
        201,
      );
      await send(
        "employee",
        "POST",
        `/my-requests/${id}/comments`,
        { remarks: "Spoofed internal comment", visibility: "internal" },
        400,
      );
      await send(
        "colleague",
        "POST",
        `/my-requests/${id}/comments`,
        { remarks: "Not mine" },
        404,
      );
      await send(
        "viewer",
        "POST",
        `/my-requests/${id}/comments`,
        { remarks: "View-only write" },
        403,
      );
      await send(
        "ungranted",
        "GET",
        "/request-management/access",
        undefined,
        403,
      );
      await send(null, "GET", "/request-management/access", undefined, 401);
      const own = await send("employee", "GET", "/my-requests/" + id);
      assert.ok(
        own.history.some((e) => e.remarks === "Employee-visible update"),
      );
      assert.ok(
        !own.history.some((e) => e.remarks === "Private operations note"),
      );
      const management = await detail(id);
      assert.ok(
        management.history.some((e) => e.remarks === "Private operations note"),
      );
    },
  );
  await t.test(
    "valid transitions, assignment, stale writes, completion and closure remarks",
    async () => {
      const id = request.submission.id;
      let current = await detail(id);
      await send(
        "coordinator",
        "POST",
        `/request-management/${id}/transition`,
        {
          status: "Completed",
          revision: current.workflow.revision,
          remarks: "Skip review",
        },
        409,
      );
      const results = await Promise.all(
        [0, 1].map(() =>
          fetch(api + `/api/facility/request-management/${id}/transition`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              cookie: "session=" + accounts.coordinator.token,
            },
            body: JSON.stringify({
              status: "Under Review",
              revision: current.workflow.revision,
            }),
          }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      current = await detail(id);
      await send(
        "coordinator",
        "POST",
        `/request-management/${id}/transition`,
        { status: "In Progress", revision: current.workflow.revision },
        409,
      );
      await assign(id);
      await transition(id, "In Progress");
      await send("processor", "GET", "/request-management/" + id);
      const snapshot = await detail(id);
      await send(
        "processor",
        "POST",
        `/request-management/${id}/transition`,
        {
          status: "Completed",
          revision: snapshot.workflow.revision,
          remarks: "  ",
        },
        409,
      );
      await transition(id, "Completed", "processor", "Work delivered");
      const completed = await detail(id);
      await send(
        "processor",
        "POST",
        `/request-management/${id}/transition`,
        {
          status: "Closed",
          revision: completed.workflow.revision,
          remarks: "Cannot self-grant closure",
        },
        403,
      );
      await send("coordinator","POST",`/request-management/${id}/transition`,{status:"Closed",revision:completed.workflow.revision,remarks:" "},409);
      await transition(id,"Closed","coordinator","Delivery verified and closed");
      const closed=await detail(id);
      await send("coordinator","POST",`/request-management/${id}/transition`,{status:"Under Review",revision:closed.workflow.revision,remarks:"Attempt reopen"},409);
      const own = await send("employee", "GET", "/my-requests/" + id);
      assert.equal(own.workflow.status, "Closed");
      assert.equal(own.workflow.closureRemarks, "Delivery verified and closed");
      await send(
        "employee",
        "POST",
        `/my-requests/${id}/comments`,
        { remarks: "Late edit" },
        409,
      );
    },
  );
  await t.test(
    "per-form approval snapshot fails closed; admins and staff cannot approve, reject or bypass",
    async () => {
      approvalForm = await send(
        "employee",
        "POST",
        "/form-templates",
        {
          name: "Approval " + suffix,
          category: "office",
          status: "Published",
          fields,
        },
        201,
      );
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/forms/${approvalForm.id}`,
        { approvalRequired: true },
      );
      blocked = await send(
        "employee",
        "POST",
        "/my-requests",
        versionBody(approvalForm),
        201,
      );
      const id = blocked.submission.id;
      await transition(id, "Under Review");
      await transition(id, "Awaiting Approval");
      await send(
        "admin",
        "PATCH",
        `/request-management/configuration/forms/${approvalForm.id}`,
        { approvalRequired: false },
      );
      const current = await detail(id);
      assert.equal(current.workflow.approvalRequired, true);
      for (const actor of ["admin", "coordinator"]) {
        await send(
          actor,
          "POST",
          `/request-management/${id}/transition`,
          {
            status: "In Progress",
            revision: current.workflow.revision,
            remarks: "Unauthorized substitution",
          },
          403,
        );
        await send(
          actor,
          "POST",
          `/request-management/${id}/transition`,
          {
            status: "Rejected",
            revision: current.workflow.revision,
            remarks: "Attempt rejection",
          },
          403,
        );
      }
      const { rows } = await pg.query(
        "SELECT status FROM facility_request_workflows WHERE submission_id=$1",
        [id],
      );
      assert.equal(rows[0].status, "Awaiting Approval");
    },
  );
  await t.test(
    "legacy submission endpoint also enrolls new requests; concurrent reservations serialize",
    async () => {
      const bookingForm = await send(
        "employee",
        "POST",
        "/form-templates",
        {
          name: "Booking " + suffix,
          category: "facility_booking",
          status: "Published",
          fields,
          isBookingForm: true,
        },
        201,
      );
      const created = await send(
        "employee",
        "POST",
        "/form-submissions",
        {
          templateId: bookingForm.id,
          values: { purpose: "Reserve test room" },
        },
        201,
      );
      bookingRequest = created;
      await transition(created.id, "Under Review");
      await assign(created.id);
      await transition(created.id, "In Progress");
      const resource = await send(
        "employee",
        "POST",
        "/resources",
        { name: "Room " + suffix, resourceType: "facility", active: true },
        201,
      );
      const body = {
        resourceId: resource.id,
        purpose: "Managed reservation",
        startDate: "2020-01-01",
        startTime: "09:00",
        endDate: "2020-01-01",
        endTime: "10:00",
        status: "Approved",
        formSubmissionId: created.id,
      };
      const attempts = await Promise.all([
        fetch(api + "/api/facility/bookings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: "session=" + accounts.coordinator.token,
          },
          body: JSON.stringify(body),
        }),
        fetch(api + "/api/facility/bookings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: "session=" + accounts.coordinator.token,
          },
          body: JSON.stringify(body),
        }),
      ]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 201]);
      const saved = await Promise.all(attempts.map((r) => r.json()));
      assert.equal(saved[0].id, saved[1].id);
      reservation = saved[0];
      await send(
        "coordinator",
        "POST",
        "/bookings",
        {
          ...body,
          purpose: "Second primary",
          startTime: "10:00",
          endTime: "11:00",
        },
        409,
      );
      await send(
        "employee",
        "PATCH",
        "/bookings/" + reservation.id,
        { status: "Completed" },
        403,
      );
      await send(
        "processor",
        "PATCH",
        "/bookings/" + reservation.id,
        { status: "Completed" },
        409,
      );
      await send(
        "admin",
        "PATCH",
        "/bookings/" + reservation.id,
        { formSubmissionId: null },
        409,
      );
      await send(
        "admin",
        "DELETE",
        "/bookings/" + reservation.id,
        undefined,
        409,
      );
      const overlapBody = {
        ...body,
        formSubmissionId: null,
        purpose: "Parallel overlap",
        startTime: "11:00",
        endTime: "12:00",
      };
      const overlaps = await Promise.all([
        fetch(api + "/api/facility/bookings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: "session=" + accounts.employee.token,
          },
          body: JSON.stringify(overlapBody),
        }),
        fetch(api + "/api/facility/bookings", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: "session=" + accounts.colleague.token,
          },
          body: JSON.stringify(overlapBody),
        }),
      ]);
      assert.deepEqual(overlaps.map((r) => r.status).sort(), [201, 409]);
      await send(
        "employee",
        "POST",
        "/bookings",
        { ...overlapBody, startTime: "12:00", endTime: "13:00" },
        201,
      );
      await send(
        "coordinator",
        "POST",
        "/bookings",
        {
          ...body,
          formSubmissionId: blocked.submission.id,
          startTime: "14:00",
          endTime: "15:00",
        },
        409,
      );
      await transition(
        created.id,
        "Completed",
        "processor",
        "Booked service completed",
      );
      await send(
        "coordinator",
        "PATCH",
        "/bookings/" + reservation.id,
        { status: "Approved" },
        409,
      );
      await transition(
        created.id,
        "Closed",
        "coordinator",
        "Reservation fulfilled",
      );
    },
  );
  await t.test("legacy booking attachment works after migration without staff elevation and blocks confirmation before approval", async () => {
    const form = await send("employee","POST","/form-templates",{name:"Legacy booking "+suffix,category:"facility_booking",status:"Published",isBookingForm:true,fields},201);
    const attachment = await send("employee","POST","/form-submissions",{templateId:form.id,values:{purpose:"Existing attach flow"}},201);
    const resource = await send("employee","POST","/resources",{name:"Legacy room "+suffix,resourceType:"facility",active:true},201);
    const payload = {resourceId:resource.id,purpose:"Legacy attachment",startDate:"2020-01-02",startTime:"09:00",endDate:"2020-01-02",endTime:"10:00",status:"Pending",formSubmissionId:attachment.id};
    const booking = await send("employee","POST","/bookings",payload,201);
    const retry = await send("employee","POST","/bookings",payload);
    assert.equal(retry.id, booking.id);
    await send("employee","PATCH","/bookings/"+booking.id,{status:"Approved"});
    await send("employee","PATCH","/bookings/"+booking.id,{status:"Completed"},409);
    await send("colleague","PATCH","/bookings/"+booking.id,{status:"Approved"},403);
    await send("admin","PATCH",`/request-management/configuration/forms/${form.id}`,{approvalRequired:true});
    const protectedAttachment = await send("employee","POST","/form-submissions",{templateId:form.id,values:{purpose:"Approval pending attachment"}},201);
    const protectedBooking = await send("employee","POST","/bookings",{...payload,startTime:"10:00",endTime:"11:00",formSubmissionId:protectedAttachment.id},201);
    await send("employee","PATCH","/bookings/"+protectedBooking.id,{status:"Approved"},409);
    const {workflow}=await detail(protectedAttachment.id);
    assert.equal(workflow.status,"Submitted");assert.equal(workflow.primaryBookingId,protectedBooking.id);
  });
  await t.test("verified existing authority configures category approvers; admin and staff cannot bootstrap; decisions are audited and immutable", async () => {
    const body={categories:["office"],enabled:true,remarks:"Explicit test designation"};
    for(const actor of ["admin","coordinator","employee"])
      await send(actor,"PATCH",`/request-management/configuration/approvers/${accounts.approver.id}`,body,403);
    // Fixture evidence exists ONLY in this guarded disposable database, never a production seed.
    await pg.query("INSERT INTO facility_approval_configuration_authorities(user_id,authority_reference,verified_by_id) VALUES($1,$2,$3)",[accounts.authority.id,"Isolated test: independently verified existing Facility authority",accounts.admin.id]);
    assert.equal((await send("authority","GET","/request-management/access")).canManageApprovers,true);
    await send("authority","PATCH",`/request-management/configuration/approvers/${accounts.approver.id}`,body);
    await send("authority","PATCH",`/request-management/configuration/approvers/${accounts.viewer.id}`,body,400);
    const access=await send("approver","GET","/request-management/access");assert.equal(access.canApprove,true);assert.equal(access.staff,null);
    await send("approver","POST",`/request-management/${request.submission.id}/transition`,{status:"Rejected",revision:4,remarks:"Wrong category"},403);
    await send("admin","PATCH",`/request-management/configuration/forms/${approvalForm.id}`,{approvalRequired:true});
    async function pending(purpose){
      const r=await send("employee","POST","/my-requests",{...versionBody(approvalForm),values:{purpose}},201);
      await transition(r.submission.id,"Under Review");
      await send("admin","PATCH",`/request-management/configuration/staff/${accounts.processor.id}`,{categories:["transport","office","facility_booking"],coordinate:false,process:true,close:false});
      await assign(r.submission.id);await transition(r.submission.id,"Awaiting Approval");return r;
    }
    const approved=await pending("Approve case "+suffix);
    let current=await detail(approved.submission.id);
    await send("approver","POST",`/request-management/${approved.submission.id}/transition`,{status:"In Progress",revision:current.workflow.revision,remarks:" "},409);
    const decisions=await Promise.all(["In Progress","Rejected"].map(status=>fetch(api+`/api/facility/request-management/${approved.submission.id}/transition`,{method:"POST",headers:{"content-type":"application/json",cookie:"session="+accounts.approver.token},body:JSON.stringify({status,revision:current.workflow.revision,remarks:"Authorized decision"})})));
    assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
    current=await detail(approved.submission.id);assert.equal(current.workflow.decidedById,accounts.approver.id);assert.ok(current.workflow.decidedAt);assert.equal(current.workflow.decisionRemarks,"Authorized decision");
    assert.equal(current.history.filter(e=>e.type==="decision").length,1);
    if(current.workflow.status==="In Progress"){await transition(approved.submission.id,"Completed","processor","Approved service delivered");await transition(approved.submission.id,"Closed");}
    else {const explicit=await pending("Explicit approval "+suffix);await transition(explicit.submission.id,"In Progress","approver","Explicit authorized approval");await transition(explicit.submission.id,"Completed","processor","Approved service delivered");await transition(explicit.submission.id,"Closed");}
    const rejected=await pending("Reject case "+suffix);
    current=await detail(rejected.submission.id);
    await send("approver","POST",`/request-management/${rejected.submission.id}/transition`,{status:"Rejected",revision:current.workflow.revision,remarks:" "},409);
    await transition(rejected.submission.id,"Rejected","approver","Mandatory rejection reason");
    const own=await send("employee","GET","/my-requests/"+rejected.submission.id);assert.equal(own.status,"Rejected");assert.equal(own.workflow.rejectionRemarks,"Mandatory rejection reason");
    await send("authority","PATCH",`/request-management/configuration/approvers/${accounts.approver.id}`,{...body,enabled:false,remarks:"Revoke test approval authority"});
    const revoked=await detail(blocked.submission.id);
    await send("approver","POST",`/request-management/${blocked.submission.id}/transition`,{status:"In Progress",revision:revoked.workflow.revision,remarks:"Revoked"},403);
    await send("authority","PATCH",`/request-management/configuration/approvers/${accounts.approver.id}`,body);
    browserApproval=await pending("Browser approval "+suffix);browserRejection=await pending("Browser rejection "+suffix);
  });
  await t.test("future reservations cannot complete early, approval metadata cannot be spoofed, and disabled configuration authority is denied",async()=>{
    const form=await send("employee","POST","/form-templates",{name:"Future reservation "+suffix,category:"facility_booking",status:"Published",fields},201);
    const r=await send("employee","POST","/my-requests",versionBody(form),201);await transition(r.submission.id,"Under Review");await assign(r.submission.id);await transition(r.submission.id,"In Progress");
    const resource=await send("employee","POST","/resources",{name:"Future room "+suffix,resourceType:"facility",active:true},201);
    const reservation=await send("coordinator","POST","/bookings",{resourceId:resource.id,purpose:"Future work",startDate:"2099-01-01",startTime:"09:00",endDate:"2099-01-01",endTime:"10:00",status:"Approved",formSubmissionId:r.submission.id},201);
    let current=await detail(r.submission.id);
    await send("processor","POST",`/request-management/${r.submission.id}/transition`,{status:"Completed",revision:current.workflow.revision,remarks:"Premature fulfillment"},409);
    await send("processor","PATCH","/bookings/"+reservation.id,{status:"Completed"},409);
    assert.equal((await detail(r.submission.id)).workflow.status,"In Progress");
    current=await detail(browserApproval.submission.id);
    await send("approver","POST",`/request-management/${browserApproval.submission.id}/transition`,{status:"In Progress",revision:current.workflow.revision,remarks:"Spoof actor",decidedById:accounts.admin.id},400);
    await pg.query("UPDATE facility_approval_configuration_authorities SET enabled=false WHERE user_id=$1",[accounts.authority.id]);
    await send("authority","PATCH",`/request-management/configuration/approvers/${accounts.admin.id}`,{categories:["office"],enabled:true,remarks:"Disabled authority"},403);
    await pg.query("UPDATE facility_approval_configuration_authorities SET enabled=true WHERE user_id=$1",[accounts.authority.id]);
  });
  await t.test("My Requests uses authoritative lifecycle for counts, filters and stable sorting while retaining historical records",async()=>{
    const own=await send("employee","GET","/my-requests?pageSize=50&sort=status&direction=asc");
    assert.equal(own.lifecycleEnabled,true);assert.ok(own.summary.inProgress>=0);assert.ok(own.summary.closed>=1);assert.ok(own.summary.rejected>=1);
    for(const status of ["Submitted","Under Review","Awaiting Approval","In Progress","Completed","Closed","Rejected"]){
      const filtered=await send("employee","GET","/my-requests?status="+encodeURIComponent(status));
      assert.ok(filtered.items.every(r=>r.status===status));
    }
    const closed=await send("employee","GET","/my-requests?status=Closed&search="+encodeURIComponent(`FM-${String(request.submission.id).padStart(6,"0")}`));
    assert.equal(closed.total,1);assert.equal(closed.items[0].id,request.submission.id);
    assert.equal(own.items.find(r=>r.id===historical.id).workflow,null);
  });
  await t.test("Manage Approvers separates super-admin capabilities, supports atomic category replacement and exposes immutable configuration history",async()=>{
    const manager="configurationAdmin",designated="designatedAdmin";
    await pg.query("INSERT INTO facility_approval_configuration_authorities(user_id,authority_reference,verified_by_id) VALUES($1,$2,$3)",[accounts[manager].id,"Isolated independently verified configuration mandate",accounts.admin.id]);
    assert.equal((await send(manager,"GET","/request-management/access")).canApprove,false);
    await send(manager,"PATCH",`/request-management/configuration/approvers/${accounts[manager].id}`,{categories:["office"],enabled:true,remarks:"Self assignment"},403);
    const all=["transport","logistics","office","facility_booking"];
    await send(manager,"PATCH",`/request-management/configuration/approvers/${accounts[designated].id}`,{categories:all,enabled:true,remarks:"Initial explicit four-category designation",expectedUpdatedAt:null});
    const access=await send(designated,"GET","/request-management/access");assert.equal(access.canApprove,true);assert.equal(access.canManageApprovers,false);
    await send(designated,"PATCH",`/request-management/configuration/approvers/${accounts[designated].id}`,{categories:all,enabled:true,remarks:"Attempt own configuration"},403);
    for(const actor of ["admin",designated,"employee"])
      await send(actor,"GET","/request-management/configuration/approvers/history",undefined,403);
    await send("admin","PATCH",`/request-management/configuration/staff/${accounts.processor.id}`,{categories:all,coordinate:false,process:true,close:false});
    async function pending(category,label){
      const form=await send("employee","POST","/form-templates",{name:label+suffix,category,status:"Published",fields},201);
      await send("admin","PATCH",`/request-management/configuration/forms/${form.id}`,{approvalRequired:true});
      const r=await send("employee","POST","/my-requests",versionBody(form),201);await transition(r.submission.id,"Under Review");await assign(r.submission.id);await transition(r.submission.id,"Awaiting Approval");return r;
    }
    const decided=await pending("office","Preserve approval ");await transition(decided.submission.id,"In Progress",designated,"Explicit approval by designated super admin");
    const rejected=await pending("office","Preserve rejection ");await transition(rejected.submission.id,"Rejected",designated,"Explicit mandatory rejection reason");
    const decisionBefore=await detail(decided.submission.id),rejectionBefore=await detail(rejected.submission.id);
    const waiting=await pending("office","Pending reassignment ");const waitingBefore=await detail(waiting.submission.id);
    let configuration=await send(manager,"GET","/request-management/configuration");let source=configuration.approvers.find(a=>a.userId===accounts[designated].id);
    const replacement={fromUserId:source.userId,toUserId:accounts.replacement.id,categories:["office"],remarks:"Transfer office pending approvals atomically",expectedUpdatedAt:source.updatedAt,expectedTargetUpdatedAt:null};
    await send(designated,"POST","/request-management/configuration/approvers/replace",replacement,403);
    await send(manager,"POST","/request-management/configuration/approvers/replace",replacement);
    await send(manager,"POST","/request-management/configuration/approvers/replace",replacement,409);
    const waitingAfter=await detail(waiting.submission.id);assert.deepEqual(waitingAfter.workflow,waitingBefore.workflow);assert.deepEqual(waitingAfter.history,waitingBefore.history);
    await send(designated,"POST",`/request-management/${waiting.submission.id}/transition`,{status:"In Progress",revision:waitingAfter.workflow.revision,remarks:"Old office authority"},403);
    await send(manager,"POST",`/request-management/${waiting.submission.id}/transition`,{status:"In Progress",revision:waitingAfter.workflow.revision,remarks:"Manager is not an approver"},403);
    await transition(waiting.submission.id,"In Progress","replacement","Reassigned pending approval by replacement");
    assert.deepEqual((await detail(decided.submission.id)).workflow,decisionBefore.workflow);assert.deepEqual((await detail(decided.submission.id)).history,decisionBefore.history);
    assert.deepEqual((await detail(rejected.submission.id)).workflow,rejectionBefore.workflow);assert.deepEqual((await detail(rejected.submission.id)).history,rejectionBefore.history);
    configuration=await send(manager,"GET","/request-management/configuration");source=configuration.approvers.find(a=>a.userId===accounts[designated].id);
    assert.deepEqual(source.categories,["transport","logistics","facility_booking"]);
    const logistics=await pending("logistics","Untouched category ");await transition(logistics.submission.id,"Rejected",designated,"Logistics authority remains configured");
    await send(manager,"PATCH",`/request-management/configuration/approvers/${source.userId}`,{categories:source.categories,enabled:false,remarks:"Remove original approver",expectedUpdatedAt:source.updatedAt});
    await send(manager,"PATCH",`/request-management/configuration/approvers/${source.userId}`,{categories:source.categories,enabled:true,remarks:"Stale enable must not succeed",expectedUpdatedAt:source.updatedAt},409);
    const history=await send(manager,"GET","/request-management/configuration/approvers/history");
    assert.ok(history.items.some(e=>e.type==="approver_replacement"&&e.actorId===accounts[manager].id&&e.metadata.pendingRequests>=1));
    assert.ok(history.items.every(e=>e.actorId>0&&e.actorName&&e.createdAt));
    const remove=history.items.find(e=>e.targetId===source.userId&&e.metadata.remarks==="Remove original approver");assert.equal(remove.metadata.current.enabled,false);
    assert.equal((await fetch(api+"/api/facility/request-management/configuration/approvers/history",{method:"POST",headers:{cookie:"session="+accounts[manager].token,"content-type":"application/json"},body:JSON.stringify({remarks:"Mutate history"})})).status,404);
    await send(manager,"GET","/request-management/configuration/approvers/history?page=0",undefined,400);
  });
  await t.test(
    "audit and retention preserve records and historical booking behavior",
    async () => {
      const {
        rows: [workflow],
      } = await pg.query(
        "SELECT * FROM facility_request_workflows WHERE submission_id=$1",
        [bookingRequest.id],
      );
      assert.equal(workflow.primary_booking_id, reservation.id);
      const {
        rows: [booking],
      } = await pg.query("SELECT status FROM facility_bookings WHERE id=$1", [
        reservation.id,
      ]);
      assert.equal(booking.status, "Completed");
      const { rows: history } = await pg.query(
        "SELECT * FROM facility_request_events WHERE submission_id=$1 ORDER BY id",
        [request.submission.id],
      );
      assert.ok(history.every((e) => e.actor_id > 0 && e.actor_name));
      assert.equal(history.filter((e) => e.type === "status").length, 4);
      const { rows: audit } = await pg.query(
        "SELECT * FROM facility_request_config_events",
      );
      assert.ok(audit.length >= 4);
      const response = await fetch(
        api + "/api/facility/form-submissions/" + request.submission.id,
        {
          method: "DELETE",
          headers: { cookie: "session=" + accounts.admin.token },
        },
      );
      assert.equal(response.status, 409);
      assert.equal(
        (await send("employee", "GET", "/my-requests/" + request.submission.id))
          .workflow.status,
        "Closed",
      );
      const legacy = await send(
        "employee",
        "GET",
        "/my-requests/" + historical.id,
      );
      assert.equal(legacy.workflow, null);
    },
  );
});
if (process.env.OPS_FACILITY_TEST_FIXTURE_PATH)
  await fs.writeFile(
    process.env.OPS_FACILITY_TEST_FIXTURE_PATH,
    JSON.stringify(
      {
        accounts,
        template,
        approvalForm,
        request,
        blocked,
        historical,
        bookingRequest,
        reservation,
        browserApproval, browserRejection,
        api,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
await pg.end();
