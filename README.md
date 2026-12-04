# DocFlow: document review and approval

Created by **Amreteck**.

DocFlow is a demo web app for controlled documents. Documents move through review and approval, with version numbers, electronic signatures and an audit trail. The idea is similar to enterprise document control systems, but this is a small, original app built with plain HTML, CSS and JavaScript.

There is no build step and no install. It runs in one of two modes:

- **Browser mode** (the default): everything is saved in your browser. No server is needed.
- **Supabase mode**: accounts, documents and files are stored in a [Supabase](https://supabase.com) project, so everyone who signs in shares the same library. See [Using Supabase](#using-supabase).

**Live demo:** <https://amreteck.github.io/Document-Review-Approval-Tool/>

In browser mode, each visitor's accounts and documents are stored in their own browser, so people using the live demo do not see each other's accounts or changes.

## Running it locally

Open `index.html` in Chrome, Edge or Firefox.

If your browser blocks storage for local files, serve the folder over HTTP instead. Any static server works. For example, with Node installed:

```powershell
npx serve .
```

Then open the address it prints.

## Using Supabase

1. Create a project at [supabase.com](https://supabase.com). The free plan is enough.
2. In the dashboard, open **SQL Editor**, paste all of [`supabase/schema.sql`](supabase/schema.sql) and choose **Run**. It creates the tables, security rules, the sign-up trigger and a private `docflow-files` storage bucket. Running it again is safe.
3. Open **Project Settings → API Keys**. Copy the **Project URL** and the **publishable key** (`sb_publishable_…`, or the legacy `anon` key) into [`config.js`](config.js):

   ```js
   window.DOCFLOW_CONFIG = {
     supabaseUrl: 'https://your-project.supabase.co',
     supabaseKey: 'sb_publishable_...',
   };
   ```

   The publishable key is meant to be public. **Never** put the secret or `service_role` key in this file, because it is sent to every visitor.
4. Open **Authentication → URL Configuration**. Set **Site URL** to where the app runs, for example `https://amreteck.github.io/Document-Review-Approval-Tool/`. If you also test locally, add your local address (for example `http://localhost:3000`) under **Redirect URLs**. Confirmation emails link back to these addresses.
5. Reload the app. The sign-in page now asks for an **email** instead of a username.

**Email confirmation.** By default, Supabase asks new users to confirm their email. DocFlow tells them to check their inbox, and they can sign in after opening the link. The built-in email service sends only a few emails per hour. For real use, set up your own SMTP server under **Authentication → Emails**. For a closed demo, you can turn off **Confirm email** under **Authentication → Sign In / Providers**.

**Making someone an Admin.** Sign-up only offers Author, Reviewer and Approver. An Admin can manage any document. To make a user an Admin, run this in the SQL Editor:

```sql
update public.profiles set role = 'Admin' where username = 'amreteck';
```

The user sees the new role after their next sign-in or page reload.

**Where things are stored:**

- Accounts are Supabase Auth users. The `profiles` table holds each user's name, username, role and department.
- Documents, tasks, comments and audit entries are in tables with the same names. Each record is in a `data` column.
- Files are in the `docflow-files` storage bucket.
- Every signed-in user can read everything.
- Through the app's key, comments, audit entries and files can only be added, never changed or deleted.
- You see other people's changes when you move to another page or come back to the tab.

**Clearing data.** **Clear all data** is hidden in Supabase mode. To start over, delete the rows in the SQL Editor and the files in **Storage**.

## Trying it out

The app opens on a **Sign in** page. You can create your own account or use a built-in one.

### Accounts

In Supabase mode, you create an account with your email address and sign in with it. There are no built-in accounts. The rest of this section describes browser mode.

- **Create an account:** choose **Create an account** and enter your full name, a username, your role (Author, Reviewer or Approver), your department and a password of at least 8 characters.
- **Built-in accounts** come with the app. They have no password at first. The first time anyone signs in to one, they choose its password, so no password is written in the code.

| Username | Name | Role | Department |
|---|---|---|---|
| `amreteck` | Amreteck | Admin (can manage any document) | Quality Assurance |
| `priya` | Priya Shah | Reviewer | Regulatory Affairs |
| `jordan` | Jordan Lee | Approver | Quality Assurance |
| `sam` | Sam Ortiz | Admin | IT |
| `morgan` | Morgan Chen | Reviewer | Operations |

To change the built-in accounts, edit the `USERS` list in `js/store.js`.

Usernames and names must be unique. Passwords are never stored as typed: they are hashed with PBKDF2-SHA-256 and a random salt. Use **Sign out** at the top right to switch to another account. Sign-ins, sign-outs, new accounts and failed signatures are recorded in the audit trail.

### A full walk-through

In Supabase mode, use three accounts you created instead of the built-in ones.

1. Sign in as `amreteck` (choose a password the first time). Choose **New document**, fill in the form and attach a file.
2. Choose **Start review** and pick a reviewer (for example Priya).
3. Sign out and sign in as `priya`. Open **My tasks**, open the document and choose **Complete review**.
4. Sign back in as `amreteck` and choose **Route for approval**. Pick Jordan.
5. Sign in as `jordan` and choose **Sign: approve or reject**. Type the full name "Jordan Lee" and your password to sign.
6. The document becomes **Approved** with version **1.0**. Check the **Signatures** and **Audit** tabs.

**Clear all data** at the bottom of the sidebar deletes every document, version, comment and audit entry in your browser. Accounts are kept. This button only appears in browser mode.

## Document lifecycle

```
Draft ──► In Review ──► Reviewed ──► In Approval ──► Approved ──► Obsolete
  ▲           │                          │              │
  └─ changes requested                   └─► Rejected   └─► revise: new draft (v1.1)
```

- **Draft**: the owner can upload new versions, edit details and start a review.
- **In Review**: each reviewer chooses *No changes* or *Changes requested*. When all reviewers finish, the document becomes **Reviewed**, or goes back to **Draft** if anyone requested changes (with a comment).
- **In Approval**: each approver signs electronically. If all approve, the document becomes **Approved**. One rejection makes it **Rejected** and cancels the other approvals.
- **Approved**: the owner can make it **Obsolete** or revise it, which starts a new minor draft.
- The owner can **cancel** a review or approval in progress, with a reason.

Rules:

- Only the owner or an Admin can manage a document. Only the assigned person can complete a task.
- Owners cannot review or approve their own documents.
- Obsolete documents are read-only.

### Version numbers

Drafts use minor versions: 0.1, 0.2, 0.3. Approval creates the next major version (0.3 becomes 1.0). Revising an approved document starts 1.1. Every version stays in the **Versions** tab and can be viewed or downloaded.

### Electronic signatures

To approve or reject, the signer chooses a meaning ("I approve this document" or "I reject this document"), gives a reason, types their full name and re-enters their password. A wrong password is refused and logged. The signature, reason, time and version are stored and shown in the **Signatures** tab.

These are demo signatures. They are **not** 21 CFR Part 11 compliant. In browser mode, accounts are only checked in the browser, and nothing stops someone with access to the browser's storage from changing records. In Supabase mode, Supabase checks the password, but the workflow rules still run in the browser (see Limitations).

### Audit trail

Every action is logged: creating, uploading, status changes, reviews, signatures, comments, downloads and cancellations. The **Audit trail** page can search, filter and export the log as CSV.

## Screens

| Screen | Address | What it shows |
|---|---|---|
| Sign in | `#/signin` | Sign in, or choose a password for a built-in account the first time |
| Create account | `#/signup` | Form to create a new account |
| Dashboard | `#/dashboard` | Counts by status, overdue tasks, your tasks, recent activity, your documents |
| My tasks | `#/inbox` | Reviews and signatures waiting for you, and ones you finished |
| Library | `#/library` | All documents with search, filters and sortable columns |
| New document | `#/new` | Form to create a draft |
| Document | `#/doc/<id>` | File preview, actions, and tabs for details, workflow, comments, versions, signatures and audit |
| Audit trail | `#/audit` | The full log, with CSV export |

PDF, text and image files preview in the page. Other file types can be downloaded.

## Project structure

```
doc-review/
├── index.html      # App shell: top bar, sidebar, main area
├── config.js       # Supabase URL and publishable key (empty = browser mode)
├── styles.css      # Colors, layout, light and dark theme, phone layout
├── supabase/
│   └── schema.sql  # Tables, security rules and storage bucket for Supabase mode
├── js/
│   ├── store.js    # Saving data: localStorage + IndexedDB, or Supabase tables + Storage
│   ├── workflow.js # Lifecycle rules, versioning, signatures, audit logging
│   ├── auth.js     # Accounts: local password hashing, or Supabase Auth
│   ├── views.js    # HTML for each screen
│   └── app.js      # Page routing, buttons, forms, pop-ups, messages
└── README.md
```

Colors are CSS variables at the top of `styles.css`. Dark mode follows your system setting, and the ◐ button switches it by hand.

## Limitations

- **Browser mode works in one browser only.** Data lives in this browser's storage, so other people, devices and browsers do not see it. Clearing site data deletes it. Anyone who can open that browser's storage could read or change the accounts. There is no password reset: if you forget a password, clear the site's data to start over (this deletes everything).
- **Supabase mode trusts the browser for workflow rules.** The database rules stop people from:
  - writing as someone else
  - editing documents they have no part in
  - changing comments, audit entries or files

  But the lifecycle rules, such as who may approve and when a document becomes Approved, run in the browser. A signed-in user who calls the API directly could get around them. A production system would enforce these rules on the server.
- **No password reset screen.** In Supabase mode, you can send a reset email from **Authentication → Users** in the dashboard.
- **Other people's changes are not live.** They appear when you change page or return to the tab.
- **No notifications.** Nobody is emailed when a task is assigned.
- **Not for regulated use.** The signatures and audit trail are demonstrations only.

Supabase mode provides shared accounts, a database and file storage. Before production or regulated use, move the workflow rules to the server (for example with Postgres functions or Edge Functions) and add notifications.

## Deployment

The app is hosted on GitHub Pages from the `main` branch of this repository. Pushing to `main` updates the live demo. Because the app is static files with relative paths, any other static host works too.
