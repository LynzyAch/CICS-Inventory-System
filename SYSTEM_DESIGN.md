# Faculty Inventory System

Stockroom implements the CICS faculty inventory design in *Lab Activity 8, Milestone Submission 2*. MongoDB Atlas stores the records. The web app uses one sign-in page and opens the workspace assigned to the account.

## Roles and requirements

| Requirement | Implemented workflow |
| --- | --- |
| FR-01 · Login | Active Faculty, Custodian and Admin accounts sign in with their email or username and password. The server reads the role from the account on each authenticated request. |
| FR-02 · Account management | Only Admins manage other accounts, including registration approval, role assignment, assisted recovery, deactivation and deletion. |
| FR-03–05 · Inventory management | Admins and Custodians create, edit and delete equipment and supplies. Deleted items move to the inventory archive. Retirement requires a reason, preserves history and is blocked while units are on loan. |
| FR-06–07 · Availability and search | Faculty search available equipment by name, description, code, category or storage location. |
| FR-08 · Request | Faculty choose an item, quantity, pickup date and time, return deadline and purpose. Scheduled times use Philippine time. A pending request leaves available stock unchanged. |
| FR-09 · Decision | Custodians and Admins can approve or reject. Approval checks current stock, records the reviewer and confirmed dates, and moves units from available to borrowed. A rejected request retains the reason. |
| FR-10 · Return | Faculty close their own loans and record usable, damaged and missing quantities. Admins and Custodians review incidents, record or waive fines, and handle returns for deletion follow-up. |
| FR-11 · Reports | Admins and Custodians generate inventory, borrowing and stock movement reports with CSV export. |

The signed-off role decision for this implementation gives approval authority to both Custodians and Admins. The written borrowing flow assigns approval to the Custodian, while the class diagram and the department's earlier rule also assign it to the Admin. School Administration is the sponsor. Faculty are the only borrowers.

## Stock records

Each inventory record has a unique code, one category, one primary storage location, a unit, a reorder threshold and optional suppliers. Use a unique code and opening quantity of one for an individually tagged asset. Pooled equipment and consumables can use larger quantities. Admins and Custodians record supply releases, receipts, damage and count corrections with a reason.

| MongoDB collection | Contents |
| --- | --- |
| Authentication | Accounts, password hashes, expiring sessions and Admin invitations |
| InventoryDirectory | Categories, storage locations and supplier contact details |
| InventoryItems | Available, borrowed, damaged and missing balances, plus retirement status |
| FacultyInbox | Request updates and one overdue notice per loan deadline |
| StockRequests | Faculty requests, decisions, loan dates, returns and fine assessments |
| InventoryTransactions | Dated movements with an item snapshot, actor, quantity and reason |
| InventorySubmissions | Submission references used to recognize retried writes |

Approval records the loan immediately. A return closes the full loan and restores only usable units. Balances, requests and their stock movements commit together. Approval and return history remains accessible after an item is retired.

## First use

1. Run `npm run dev -- --host 127.0.0.1` in the project folder and open the displayed URL. Sign in with an existing Admin account.
2. In **Accounts**, create a Custodian account and accounts for verified faculty. In **Directory**, Admins and Custodians can manage categories, storage locations and suppliers.
3. As an Admin or Custodian, choose **Inventory → Add item**. Record the item code, opening quantity and low-stock threshold.
4. Faculty can now find the equipment and submit requests. Custodians and Admins review them in **Requests & loans**.

## Admin invitations

Sign in as an Admin and tap the Stockroom logo in the landing-page footer three times. Enter the verified recipient email and choose **Generate invitation link**. Copy the link or open it directly. Stockroom displays the link in the dialog for the Admin to share privately.

An authorized operator with Stockroom database access can also issue links from the project terminal, including when all Admins are locked out.

- Create an Admin account for an unused address with `npm run auth:invite-admin -- new-admin@example.edu create`.
- Recover an active Admin account with `npm run auth:invite-admin -- current-admin@example.edu recover`. This keeps the existing account and signs out its previous sessions.

The recipient opens the private link, chooses a username and enters a password of at least 12 characters twice. After the confirmation, they can return to sign in. Recovery links ask only for the new password and its confirmation. Each link is tied to its recipient, expires after 30 minutes, and can be used once. Issuing a new link for the same address replaces the previous link.

The command uses the published Stockroom URL by default. Set `STOCKROOM_PUBLIC_ORIGIN` in the operator environment when issuing links for a different trusted site.

## Source folders

The VS Code Explorer groups frontend screens under `src/features/auth`, `src/features/landing` and `src/features/workspace`. Shared UI lives in `src/components`, theme and scrollbar styles in `src/styles`, and modal feedback in `src/lib`. Server routes, MongoDB access and test scripts remain under `server`.

## Verification and operation

`npm run build` creates the production web app. `npm start` serves the built app and API on port 3001 by default. Set the server-side `MONGODB_URI` for the StockRoom Atlas database. Use HTTPS with production secure cookies when hosting the app.

`npm run test:inventory` exercises the requirements against a new, isolated database on the configured Atlas cluster or MongoDB replica set. The test account used by the database connection needs permission to create and remove the temporary collections. The suite checks concurrent approvals, repeat submissions, role restrictions, stock balances, returns, fines and reports.

`node --env-file-if-exists=.env.local --test server/admin-invitations.integration.test.js` checks invitation expiry, concurrent redemption and recovery using an isolated database.

The final isolated integration run covered 63 HTTP requests. The median was 249 ms, the 95th percentile was 1.10 seconds and the maximum was 2.10 seconds on the development connection. Browser checks also covered login for all roles, a mobile faculty request, approval, a damaged return, an incident decision, CSV export and sign-out.

The three-second responsiveness target must be assessed on the school's network with representative records and concurrent users. Official-hours availability depends on deployment and uptime monitoring. Mobile applications, purchasing and online payments are outside the milestone scope.

## Registration and recovery

Visitors register from **Sign up**. An Admin opens **Accounts → Approve**, verifies the applicant, selects a role, and activates the account. Existing email-only accounts receive a username based on their email local part. Admins can see and edit usernames in Accounts.

**Forgot password** asks for the registered email and sends a request to the recovery inbox through EmailJS. After verifying the request, an Admin uses **Accounts → Recovery** to generate a 30-minute single-use code and replies to the registered address. Stockroom opens the reset form after the request is sent. A user who already received a code can go straight to the reset form with **I have a code**. A successful reset invalidates previous sessions.

The landing page **Contact & support** form uses the separate general-contact EmailJS service and template. Keep the two service/template pairs and shared public key in the project's `.env.local`. In each EmailJS template, set **To Email** to the intended department inbox and **Reply-To** to `{{reply_to}}`. For recovery email, the supplied template's screenshot block can be removed because the form collects only the registered email.

## Overdue notices and email reminders

Stockroom adds an overdue notice when the faculty inbox refreshes and an outstanding loan has reached its return deadline. The notice appears once per deadline and can be marked as read. Older loans with a return date only become overdue at midnight after that date.

Use an EmailJS sender account in **Server-side** mode for overdue reminders. The existing browser-based contact and recovery forms use their current EmailJS configuration. For the overdue template, copy the [message HTML](server/email-templates/overdue-reminder.html) into the content editor, set **To Email** to `{{to_email}}` and use a subject such as **Stockroom overdue reminder | {{item_code}}**.

Set these variables in the server environment or the project's `.env.local` file and restart Stockroom. Use the credentials for the server-side sender account and keep the private key out of version control.

- `EMAILJS_OVERDUE_SERVICE_ID`
- `EMAILJS_OVERDUE_TEMPLATE_ID`
- `EMAILJS_OVERDUE_PUBLIC_KEY`
- `EMAILJS_OVERDUE_PRIVATE_KEY`

While Stockroom is running, it checks for open loans past their return deadline in Philippine time. It sends one reminder per loan and deadline to the active faculty member's current registered address. Requests in **Overdue** show the timestamp after EmailJS accepts a reminder.

Admins can force-delete accounts. Admins and Custodians can force-delete requests with active loans or incidents. Force-deleting an account revokes its sessions and cancels its pending requests. Force-deleting a request removes it from the regular lists and borrowing reports. Open loans and incidents remain under **Requests & loans → Deletion follow-up** so an Admin or Custodian can record the physical return or resolve the incident. Stock changes only when the return is recorded. An active borrower receives an inbox notice when staff remove their request. Their Active Loans view still shows equipment they need to return, and borrowing history shows the recorded return and any fine.

## Vercel deployment

Import this GitHub repository into Vercel as a Vite project. The build publishes the frontend and routes authentication and inventory requests through the Stockroom Node.js function. Set `MONGODB_URI` as a sensitive Production environment variable and configure the `VITE_EMAILJS_*` variables for the contact and recovery forms. Vercel builds those public EmailJS values into the frontend.

Optional overdue reminders on Vercel use a daily cron run around 8:00 a.m. Philippine time. Enable them by setting the server-only overdue EmailJS settings and a dedicated `CRON_SECRET`. The local and standalone server continues to check for reminders once a minute when enabled.
