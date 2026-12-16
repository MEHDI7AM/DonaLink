/** Run the housekeeping job from a shell or system cron:  npm run maintenance */
import { runMaintenance } from "../src/lib/maintenance";

const report = await runMaintenance();
console.log(JSON.stringify(report, null, 2));
process.exit(report.errors.length ? 1 : 0);
