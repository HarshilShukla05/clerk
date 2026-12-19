# Clerk monitoring

Clerk admin shows rolling failure counts. The optional Worker monitor uses GitHub Issues in `HarshilShukla05/clerk` for alerts and follow-up tasks. It does nothing without the `CLERK_ISSUES_TOKEN` secret.

## Activation

1. Apply the D1 migrations through `0006_monitor.sql` before enabling the secret. Deploy the Worker with both cron triggers. The existing daily cleanup runs only at 03:17 UTC.
2. Confirm that `MONITORED_NODE` matches the dispatcher ID. It defaults to `trinity` in the production configuration. Subscribe to issue notifications in the repository with the intended recipient account.
3. Use a dedicated fine-grained GitHub token restricted to the Clerk repository with Issues read and write and the required metadata access. From the cloud directory, enter it via `npx wrangler secret put CLERK_ISSUES_TOKEN`. Never put the token in source or a shell argument. Enabling this secret allows the Worker to create issues and post recovery comments.
4. Check Worker cron logs for a successful run within five minutes. For a delivery test use a separate staging Worker and database, with approval to send a test alert to the same repository. Temporarily set the staging monitored node to a nonexistent ID. Verify a single issue and an actual subscriber notification over two checks. Restore the connected staging ID and verify the recovery comment. Leave production nodes running.
5. To stop delivery, remove the secret. Keep the existing cleanup schedule.

## What gets sent

- Every five minutes the monitor checks the configured node and the previous 15 minutes of requests. It opens an incident for a missing node or for at least three service failures that represent at least 25% of eligible attempts. Successes and known service failures count. Bad links, silent videos, quota refusals and other user or content errors do not count.
- A recovery comment means the node reconnected or the error threshold cleared. Quiet traffic can clear the rate alert. Check actual requests before closing an issue. Keep automated titles intact so delayed responses and repeat patterns can be reconciled.
- After UTC midnight the monitor groups the previous day's failures by supported site and error code. It uses the latest 5,000 failures in seven days. It opens up to three new tasks per run for service patterns absent in the prior six days, skipping matching open titles. The next run continues unfinished work. A failed check retries on the next tick within the same UTC day. The monitor does not backfill missed days.
- Only fixed service codes, supported site names or “Other”, counts, dates and generic operational instructions go into tickets. D1 monitoring state stores schedule times and incident numbers. Keep all account, link, key and transcript details out of follow-ups.

## Limits

The monitor runs inside the Worker. A complete Worker, D1 or scheduling outage can prevent alerts. GitHub failures appear in cron errors. Review the dashboard and Worker logs if notifications stop. The issue scan stops after five full pages to avoid creating duplicates from an incomplete list.

Run `npm test` in `cloud` for local SQLite and simulated GitHub delivery checks. These tests do not contact GitHub.
