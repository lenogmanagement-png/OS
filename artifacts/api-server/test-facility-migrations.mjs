// Isolated upgrade/constraint checks; never accepts a production connection.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../lib/db/package.json", import.meta.url));
const { Client } = require("pg");
const url = process.env.OPS_FACILITY_TEST_DATABASE_URL;
const baseline = process.env.OPS_FACILITY_TEST_BASELINE_SCHEMA;
if (!url || !baseline) throw new Error("Supply isolated DB and schema-only baseline path.");
const parsed = new URL(url);
if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || !parsed.pathname.startsWith("/facility_phase3_")) throw new Error("Disposable loopback facility_phase3_* database required.");
const pg = new Client({connectionString:url});
await pg.connect();
try {
  await test("Facility migration preserves populated legacy/Phase 3 records and validates constraints",async t=>{
    assert.equal((await pg.query("SELECT to_regclass('public.facility_bookings') AS existing")).rows[0].existing,null,"Use a new empty disposable DB.");
    await pg.query((await fs.readFile(baseline,"utf8")).split("\n").filter(line=>!line.startsWith("\\")).join("\n"));
    await pg.query("SET search_path TO public");
    const user=(await pg.query("INSERT INTO users(first_name,last_name,company_type,email,phone,password_hash,role,status,module_access) VALUES('Upgrade','Fixture','lenog','upgrade@facility-test.invalid','000','sso-only','user','approved',ARRAY['facility_management']) RETURNING id")).rows[0];
    const template=(await pg.query("INSERT INTO facility_form_templates(name,category,status,fields,is_booking_form) VALUES('Preserved template','facility_booking','Published','[]',true) RETURNING id")).rows[0];
    const submission=(await pg.query("INSERT INTO facility_form_submissions(template_id,values,field_snapshot,submitted_by_id,submitted_by) VALUES($1,'{\"answer\":\"Preserved historical record\"}','[]',$2,'Upgrade Fixture') RETURNING id",[template.id,user.id])).rows[0];
    const resource=(await pg.query("INSERT INTO facility_resources(name,resource_type) VALUES('Preserved room','facility') RETURNING id")).rows[0];
    const booking=(await pg.query("INSERT INTO facility_bookings(resource_id,purpose,start_date,start_time,end_date,end_time,status,form_submission_id) VALUES($1,'Preserved booking','2020-01-01','09:00','2020-01-01','10:00','Completed',$2) RETURNING id",[resource.id,submission.id])).rows[0];
    async function snapshot(){const result={};for(const table of ['users','facility_form_templates','facility_form_submissions','facility_resources','facility_bookings'])result[table]=(await pg.query(`SELECT * FROM ${table} ORDER BY id`)).rows;return JSON.stringify(result)}
    const before=await snapshot();
    const first=await fs.readFile(new URL('../../lib/db/migrations/20261027_facility_request_management.sql',import.meta.url),'utf8');
    const second=await fs.readFile(new URL('../../lib/db/migrations/20261027_facility_request_approvals.sql',import.meta.url),'utf8');
    await pg.query(first);
    await pg.query("INSERT INTO facility_request_workflows(submission_id,form_name,category,approval_required,status,primary_booking_id,completion_remarks,closure_remarks) VALUES($1,'Preserved workflow','facility_booking',false,'Closed',$2,'Already delivered','Already verified')",[submission.id,booking.id]);
    const pending=(await pg.query("INSERT INTO facility_form_submissions(template_id,values,field_snapshot,submitted_by_id) VALUES($1,'{}','[]',$2) RETURNING id",[template.id,user.id])).rows[0];
    await pg.query("INSERT INTO facility_request_workflows(submission_id,form_name,category,approval_required,status) VALUES($1,'Pending workflow','facility_booking',true,'Awaiting Approval')",[pending.id]);
    const preUpgrade=(await pg.query('SELECT * FROM facility_request_workflows ORDER BY submission_id')).rows;
    await pg.query(second);
    await t.test('legacy rows and relationships survive both migrations',async()=>{
      const historical=(await pg.query('SELECT * FROM facility_bookings WHERE id=$1',[booking.id])).rows[0];assert.equal(historical.form_submission_id,submission.id);assert.equal(historical.resource_id,resource.id);assert.equal(historical.status,'Completed');
      const rows=(await pg.query('SELECT * FROM facility_request_workflows ORDER BY submission_id')).rows;
      for(let i=0;i<preUpgrade.length;i++)for(const [key,value]of Object.entries(preUpgrade[i]))assert.deepEqual(rows[i][key],value);
      assert.equal(rows[1].approval_decision,null);
      // Ignore only the synthetic pending submission intentionally inserted for upgrade testing.
      const after=JSON.parse(await snapshot());after.facility_form_submissions=after.facility_form_submissions.filter(r=>r.id!==pending.id);assert.deepEqual(after,JSON.parse(before));
      assert.equal((await pg.query('SELECT count(*)::int AS total FROM facility_request_approvers')).rows[0].total,0);
      assert.equal((await pg.query('SELECT count(*)::int AS total FROM facility_approval_configuration_authorities')).rows[0].total,0);
    });
    async function rejects(sql,args,code){await assert.rejects(pg.query(sql,args),error=>error.code===code)}
    await t.test('foreign keys and approval decision constraints fail closed',async()=>{
      await rejects("UPDATE facility_request_workflows SET status='In Progress' WHERE submission_id=$1",[pending.id],'23514');
      await rejects("UPDATE facility_request_workflows SET approval_decision='approved' WHERE submission_id=$1",[pending.id],'23514');
      await rejects("UPDATE facility_request_workflows SET primary_booking_id=2147483647 WHERE submission_id=$1",[pending.id],'23503');
      await rejects("DELETE FROM facility_form_submissions WHERE id=$1",[submission.id],'23503');
      await rejects("DELETE FROM facility_resources WHERE id=$1",[resource.id],'23503');
      await rejects("INSERT INTO facility_request_approvers(user_id,categories,configured_by_id) VALUES(2147483647,ARRAY['office'],$1)",[user.id],'23503');
      await rejects("INSERT INTO facility_approval_configuration_authorities(user_id,authority_reference,verified_by_id) VALUES($1,'self-elevation',$1)",[user.id],'23514');
    });
    await t.test('migration replay preserves records and pending approvals without default grants',async()=>{
      const current=(await pg.query('SELECT * FROM facility_request_workflows ORDER BY submission_id')).rows;
      await pg.query(first);await pg.query(second);
      assert.deepEqual((await pg.query('SELECT * FROM facility_request_workflows ORDER BY submission_id')).rows,current);
    });
  });
} finally {await pg.end()}
