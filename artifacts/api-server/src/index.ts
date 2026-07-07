import app from "./app";
import { logger } from "./lib/logger";
import { seedSuperAdmin } from "./seed";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Create the super admin on first boot if no users exist at all.
// This ensures the production database always has an admin after publish.
seedSuperAdmin().catch((err) => {
  logger.warn({ err }, "Super-admin seed failed; skipping");
});

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
