import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
const n = await db.execute<any>(sql`SELECT COUNT(*)::text AS n FROM hr_offer_letters`);
console.log("hr_offer_letters rows:", n.rows[0].n);
process.exit(0);
