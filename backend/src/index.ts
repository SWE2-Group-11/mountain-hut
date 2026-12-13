import { app } from "./app";
import { APP_PORT, RESET_DB } from "./config/config";
import { ensureHikeAlertSchema, isDatabaseEmpty, resetDatabase } from "./database/database.js";
import { startHikeAlertChecks } from "./notifications/hike-alerts";

// Also on an empty database, so a start whose seeding failed is retried on the next start
if (RESET_DB || isDatabaseEmpty()) {
    resetDatabase();
    console.log("Database reset completed.");
} else {
    ensureHikeAlertSchema();
}

// Activate the server
app.listen(APP_PORT, () => {
    console.log(`Server listening on http://localhost:${APP_PORT}`);
    startHikeAlertChecks();
});