// End-to-end Phase 3 checks use the real local API and fixtures from the guarded API suite.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.OPS_TEST_URL || "http://127.0.0.1:4182";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname))
  throw new Error("Live Facility browser tests require loopback services.");
if (!process.env.OPS_FACILITY_TEST_FIXTURE_PATH)
  throw new Error(
    "Run the isolated Phase 3 API suite first and supply OPS_FACILITY_TEST_FIXTURE_PATH.",
  );
const f = JSON.parse(
  await fs.readFile(process.env.OPS_FACILITY_TEST_FIXTURE_PATH, "utf8"),
);
let browser, newId;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--no-sandbox"],
  });
});
after(async () => {
  await browser?.close();
});
async function fixture(name) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
  });
  await context.addCookies([
    {
      name: "session",
      value: f.accounts[name].token,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await context.route("https://**/*", (r) => r.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}
const directory = (page) =>
  page.getByRole("region", { name: "Managed request directory", exact: true });
const ref = (id) => `FM-${String(id).padStart(6, "0")}`;
test("employee receives the existing form, submits, and sees additive workflow state", async () => {
  const { context, page, errors } = await fixture("employee");
  try {
    await page.goto(base + "/facility/my-requests");
    await page
      .getByRole("button", { name: "New Request", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(f.template.name) })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("textbox", { name: /Purpose/ })
      .fill("Browser processing request " + Date.now());
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/facility/my-requests") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Submit Request", exact: true })
      .click();
    const saved = await (await response).json();
    newId = saved.submission.id;
    await page
      .getByRole("heading", {
        name: "Request details · " + ref(newId),
        exact: true,
      })
      .waitFor();
    await page.getByText("Request: Submitted", { exact: true }).waitFor();
    await page
      .getByLabel("Add a clarification", { exact: true })
      .fill("Employee browser clarification");
    await page
      .getByRole("button", { name: "Add clarification", exact: true })
      .click();
    await page
      .getByText("Employee browser clarification", { exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
test("employee cannot open the management queue and existing owner restrictions remain", async () => {
  const { context, page } = await fixture("colleague");
  try {
    await page.goto(base + "/facility/request-management");
    await page
      .getByText(/An explicit Facility staff mapping is required/)
      .waitFor();
    assert.equal(
      await page
        .getByRole("region", { name: "Managed request directory", exact: true })
        .count(),
      0,
    );
    const response = await context.request.get(
      base + "/api/facility/my-requests/" + newId,
    );
    assert.equal(response.status(), 404);
  } finally {
    await context.close();
  }
});
test("coordinator can filter, assign, comment and advance the non-approval lifecycle", async () => {
  const { context, page, errors } = await fixture("coordinator");
  try {
    await page.goto(base + "/facility/request-management");
    await directory(page).getByText(ref(newId), { exact: true }).waitFor();
    await page
      .getByLabel("Search managed requests", { exact: true })
      .fill(ref(newId));
    await directory(page)
      .getByText("1 requests · Page 1 of 1", { exact: true })
      .waitFor();
    await directory(page)
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByText("Employee browser clarification", { exact: true })
      .waitFor();
    await dialog
      .getByRole("button", { name: "Move to Under Review", exact: true })
      .click();
    await dialog
      .getByText(f.template.name + " · Under Review", { exact: true })
      .waitFor();
    await dialog
      .getByLabel("Management remarks", { exact: true })
      .fill("Assign to test processor");
    await dialog
      .getByLabel("Assign request to", { exact: true })
      .selectOption(String(f.accounts.processor.id));
    await dialog
      .getByRole("button", { name: "Assign request", exact: true })
      .click();
    await dialog
      .getByText("Assign to test processor", { exact: true })
      .waitFor();
    await dialog
      .getByLabel("Management remarks", { exact: true })
      .fill("Internal browser note");
    await dialog.getByLabel("Internal comment", { exact: true }).check();
    await dialog
      .getByRole("button", { name: "Add comment", exact: true })
      .click();
    await dialog.getByText("Internal browser note", { exact: true }).waitFor();
    await dialog
      .getByRole("button", { name: "Move to In Progress", exact: true })
      .click();
    await dialog
      .getByText(f.template.name + " · In Progress", { exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
test("assigned processor completes and an explicitly mapped closer closes; employee timeline excludes internal notes", async () => {
  let fixtureValue = await fixture("processor");
  try {
    await fixtureValue.page.goto(base + "/facility/request-management");
    await directory(fixtureValue.page)
      .getByRole("row")
      .filter({ hasText: ref(newId) })
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    const dialog = fixtureValue.page.getByRole("dialog");
    await dialog
      .getByLabel("Management remarks", { exact: true })
      .fill("Browser work completed");
    await dialog
      .getByRole("button", { name: "Move to Completed", exact: true })
      .click();
    await dialog
      .getByText(f.template.name + " · Completed", { exact: true })
      .waitFor();
    assert.equal(
      await dialog
        .getByRole("button", { name: "Move to Closed", exact: true })
        .count(),
      0,
    );
  } finally {
    await fixtureValue.context.close();
  }
  fixtureValue = await fixture("coordinator");
  try {
    await fixtureValue.page.goto(base + "/facility/request-management");
    await directory(fixtureValue.page)
      .getByRole("row")
      .filter({ hasText: ref(newId) })
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    const dialog = fixtureValue.page.getByRole("dialog");
    await dialog
      .getByLabel("Management remarks", { exact: true })
      .fill("Browser closure verified");
    await dialog
      .getByRole("button", { name: "Move to Closed", exact: true })
      .click();
    await dialog
      .getByText(f.template.name + " · Closed", { exact: true })
      .waitFor();
  } finally {
    await fixtureValue.context.close();
  }
  fixtureValue = await fixture("employee");
  try {
    await fixtureValue.page.goto(base + "/facility/my-requests");
    await fixtureValue.page
      .getByLabel("Search my requests", { exact: true })
      .fill(ref(newId));
    await fixtureValue.page
      .getByRole("row")
      .filter({ hasText: ref(newId) })
      .getByRole("button", { name: "View Details", exact: true })
      .click();
    await fixtureValue.page
      .getByText("Request: Closed", { exact: true })
      .waitFor();
    await fixtureValue.page
      .getByText("Browser closure verified", { exact: true })
      .waitFor();
    assert.equal(
      await fixtureValue.page
        .getByText("Internal browser note", { exact: true })
        .count(),
      0,
    );
  } finally {
    await fixtureValue.context.close();
  }
});
test("approval-required requests show pending with no approval or rejection action, including Admin", async () => {
  const { context, page } = await fixture("admin");
  try {
    await page.goto(base + "/facility/request-management");
    await page.getByLabel("Search managed requests", {exact:true}).fill(ref(f.blocked.submission.id));
    await directory(page)
      .getByRole("row")
      .filter({ hasText: ref(f.blocked.submission.id) })
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByText(f.approvalForm.name + " · Awaiting Approval", { exact: true })
      .waitFor();
    await dialog
      .getByText(
        "Pending approval. Only a designated approver for this category may decide.",
        { exact: true },
      )
      .waitFor();
    assert.equal(
      await dialog
        .getByRole("button", { name: /Approve|Reject|Move to In Progress/ })
        .count(),
      0,
    );
  } finally {
    await context.close();
  }
});
test("Facility configuration lists scoped staff and per-form policies without approval grants", async () => {
  const { context, page, errors } = await fixture("admin");
  try {
    await page.goto(base + "/facility/request-management");
    await page
      .getByRole("button", { name: "Facility configuration", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("heading", { name: "Staff responsibilities", exact: true })
      .waitFor();
    await dialog
      .getByLabel("Facility staff employee", { exact: true })
      .selectOption(String(f.accounts.coordinator.id));
    assert.equal(
      await dialog.getByLabel("coordinate", { exact: true }).isChecked(),
      true,
    );
    assert.equal(
      await dialog.getByLabel("process", { exact: true }).isChecked(),
      true,
    );
    await dialog
      .getByLabel("Workflow policy template", { exact: true })
      .selectOption(String(f.approvalForm.id));
    assert.equal(
      await dialog.getByLabel("Approval required", { exact: true }).isChecked(),
      true,
    );
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("designated approver approves and rejects with mandatory remarks; employee sees the recorded decision",async()=>{
  const {context,page,errors}=await fixture("approver");
  try{
    for(const [request,decision,remarks,expected] of [[f.browserApproval,"Approve request","Browser authorized approval","In Progress"],[f.browserRejection,"Reject request","Browser mandatory rejection reason","Rejected"]]){
      await page.goto(base+"/facility/request-management");
      await page.getByLabel("Search managed requests",{exact:true}).fill(ref(request.submission.id));
      await directory(page).getByRole("row").filter({hasText:ref(request.submission.id)}).getByRole("button",{name:"Review request",exact:true}).click();
      const dialog=page.getByRole("dialog");
      assert.equal(await dialog.getByRole("button",{name:decision,exact:true}).isDisabled(),true);
      await dialog.getByLabel("Management remarks",{exact:true}).fill(remarks);
      await dialog.getByRole("button",{name:decision,exact:true}).click();
      await dialog.getByText(f.approvalForm.name+" · "+expected,{exact:true}).waitFor();
      await dialog.getByText(remarks,{exact:true}).waitFor();
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close()}
  const employee=await fixture("employee");
  try{
    await employee.page.goto(base+"/facility/my-requests");
    await employee.page.getByLabel("Request status",{exact:true}).selectOption("Rejected");
    await employee.page.getByRole("row").filter({hasText:ref(f.browserRejection.submission.id)}).getByRole("button",{name:"View Details",exact:true}).click();
    await employee.page.getByText("Request: Rejected",{exact:true}).waitFor();
    await employee.page.getByText("Browser mandatory rejection reason",{exact:true}).waitFor();
    assert.deepEqual(employee.errors,[]);
  }finally{await employee.context.close()}
});
test("approval configuration defaults locked for admin and is editable only by independently verified existing authority",async()=>{
  let current=await fixture("admin");
  try{
    await current.page.goto(base+"/facility/request-management");
    await current.page.getByRole("button",{name:"Facility configuration",exact:true}).click();
    await current.page.getByText(/Approver configuration is locked/).waitFor();
    assert.equal(await current.page.getByRole("button",{name:"Save Changes",exact:true}).count(),0);
  }finally{await current.context.close()}
  current=await fixture("authority");
  try{
    await current.page.goto(base+"/facility/request-management");
    await current.page.getByRole("button",{name:"Facility configuration",exact:true}).click();
    const dialog=current.page.getByRole("dialog");
    await dialog.getByLabel("Approver employee",{exact:true}).selectOption(String(f.accounts.approver.id));
    assert.equal(await dialog.getByLabel("Approver enabled",{exact:true}).isChecked(),true);
    await dialog.getByLabel("Authority change remarks",{exact:true}).fill("Browser verified existing authority confirms designation");
    const response=current.page.waitForResponse(r=>r.url().includes("/configuration/approvers/")&&r.request().method()==="PATCH");
    await dialog.getByRole("button",{name:"Save Changes",exact:true}).click();
    assert.equal((await response).status(),200);assert.deepEqual(current.errors,[]);
  }finally{await current.context.close()}
});
test("mobile My Requests shows real lifecycle totals and filters without page overflow",async()=>{
  const {context,page,errors}=await fixture("employee");
  try{
    await page.setViewportSize({width:390,height:844});
    await page.goto(base+"/facility/my-requests");
    await page.getByText("Request workflow status",{exact:true}).first().waitFor();
    const statistics=page.getByRole("region",{name:"Request statistics",exact:true});
    assert.doesNotMatch(await statistics.innerText(),/Not available yet/);
    await page.getByLabel("Request status",{exact:true}).selectOption("Closed");
    await page.getByRole("row").filter({hasText:ref(newId)}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    assert.deepEqual(errors,[]);
  }finally{await context.close()}
});
test("existing Booking System form attachment creates a real reservation after migration",async()=>{
  const {context,page,errors}=await fixture("employee");
  try{
    const tag=Date.now();
    const templateResponse=await context.request.post(base+"/api/facility/form-templates",{data:{name:"Browser attachment "+tag,category:"facility_booking",status:"Published",isBookingForm:true,fields:[{key:"details",label:"Reservation details",type:"text",required:true}]}});
    assert.equal(templateResponse.status(),201);const template=await templateResponse.json();
    const resourceResponse=await context.request.post(base+"/api/facility/resources",{data:{name:"Browser room "+tag,resourceType:"facility",active:true}});
    assert.equal(resourceResponse.status(),201);
    await page.goto(base+"/facility/bookings");
    await page.getByRole("button",{name:/New Booking/i}).click();const dialog=page.getByRole("dialog");
    await dialog.getByRole("combobox").first().click();await page.getByRole("option",{name:new RegExp("Browser room "+tag)}).click();
    await dialog.getByLabel("Purpose",{exact:true}).fill("Browser real attachment "+tag);
    await dialog.getByText("Attach a booking request form",{exact:true}).locator("..").getByRole("combobox").click();
    await page.getByRole("option",{name:template.name,exact:true}).click();
    await dialog.getByRole("textbox",{name:/Reservation details/}).fill("Preserved original form answers");
    const created=page.waitForResponse(r=>r.url().endsWith("/api/facility/bookings")&&r.request().method()==="POST");
    await dialog.getByRole("button",{name:"Create booking",exact:true}).click();
    const response=await created;assert.equal(response.status(),201);const booking=await response.json();assert.ok(booking.formSubmissionId);
    await dialog.waitFor({state:"hidden"});
    const own=await context.request.get(base+"/api/facility/my-requests/"+booking.formSubmissionId);assert.equal(own.status(),200);const body=await own.json();assert.equal(body.values.details,"Preserved original form answers");assert.equal(body.workflow.primaryBookingId,booking.id);assert.equal(body.status,"Submitted");
    assert.deepEqual(errors,[]);
  }finally{await context.close()}
});

test("verified configuration administrator adds, replaces and removes category approvers through Manage Approvers with visible history",async()=>{
  const {context,page,errors}=await fixture("configurationAdmin");
  const owner=await fixture("employee");
  try{
    const snapshot=async id=>{const r=await owner.context.request.get(base+"/api/facility/my-requests/"+id);assert.equal(r.status(),200);const body=await r.json();return{workflow:body.workflow,history:body.history}};
    const approvalBefore=await snapshot(f.browserApproval.submission.id),rejectionBefore=await snapshot(f.browserRejection.submission.id);
    await page.goto(base+"/facility/request-management");
    await page.getByRole("button",{name:"Manage Approvers",exact:true}).click();const dialog=page.getByRole("dialog");
    await dialog.getByRole("heading",{name:"Manage Approvers",exact:true}).waitFor();
    const history=dialog.getByRole("region",{name:"Approval Configuration History",exact:true});
    await history.getByText("Remove original approver",{exact:true}).first().waitFor();
    await dialog.getByRole("button",{name:"Add Approver",exact:true}).click();
    await dialog.getByLabel("Approver employee",{exact:true}).selectOption(String(f.accounts.employee.id));
    const categories=dialog.getByRole("group",{name:"Approval categories",exact:true});
    for(const checkbox of await categories.getByRole("checkbox").all())await checkbox.check();
    await dialog.getByLabel("Authority change remarks",{exact:true}).fill("Browser add four-category approver");
    let response=page.waitForResponse(r=>r.url().endsWith("/configuration/approvers/"+f.accounts.employee.id)&&r.request().method()==="PATCH");
    await dialog.getByRole("button",{name:"Save Changes",exact:true}).click();assert.equal((await response).status(),200);
    await history.getByText("Browser add four-category approver",{exact:true}).first().waitFor();
    const list=dialog.getByRole("region",{name:"Existing approvers",exact:true});
    const row=id=>list.locator(":scope > div").filter({hasText:"(#"+id+")"});
    await row(f.accounts.employee.id).getByRole("button",{name:"Edit categories or replace",exact:true}).click();
    await dialog.getByLabel("Replacement approver",{exact:true}).selectOption(String(f.accounts.designatedAdmin.id));
    await dialog.getByLabel("Authority change remarks",{exact:true}).fill("Browser transfer pending category approvals");
    response=page.waitForResponse(r=>r.url().endsWith("/configuration/approvers/replace")&&r.request().method()==="POST");
    await dialog.getByRole("button",{name:"Replace Approver",exact:true}).click();assert.equal((await response).status(),200);
    await history.getByText("Browser transfer pending category approvals",{exact:true}).first().waitFor();
    await row(f.accounts.employee.id).getByText(/Disabled/).waitFor();
    await dialog.getByLabel("Authority change remarks",{exact:true}).fill("Browser remove replacement approver");
    response=page.waitForResponse(r=>r.url().endsWith("/configuration/approvers/"+f.accounts.designatedAdmin.id)&&r.request().method()==="PATCH");
    await row(f.accounts.designatedAdmin.id).getByRole("button",{name:"Remove Approver",exact:true}).click();assert.equal((await response).status(),200);
    await history.getByText("Browser remove replacement approver",{exact:true}).first().waitFor();
    await row(f.accounts.designatedAdmin.id).getByText(/Disabled/).waitFor();
    assert.deepEqual(await snapshot(f.browserApproval.submission.id),approvalBefore);
    assert.deepEqual(await snapshot(f.browserRejection.submission.id),rejectionBefore);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await owner.context.close()}
});
