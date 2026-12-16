import { app } from "./app";
import { APP_PORT, RESET_DB, WAITING_LIST_CHECK_INTERVAL_MS } from "./config/config";
import { processWaitingListExpirations } from "./controllers/waiting-list-controller";
import { isDatabaseEmpty, resetDatabase } from "./database/database.js";
import { startHikeAlertChecks } from "./notifications/hike-alerts";

// Also on an empty database, so a start whose seeding failed is retried on the next start
if (RESET_DB || isDatabaseEmpty()) {
    resetDatabase();
    console.log("Database reset completed.");
}

// Activate the server
app.listen(APP_PORT, () => {
    console.log(`Server listening on http://localhost:${APP_PORT}`);
    startHikeAlertChecks();
    const checkWaitingList = () => {
        try {
            processWaitingListExpirations();
        } catch (error) {
            console.error("Could not check the waiting list:", error);
        }
    };

    checkWaitingList();
    setInterval(checkWaitingList, WAITING_LIST_CHECK_INTERVAL_MS).unref();
});