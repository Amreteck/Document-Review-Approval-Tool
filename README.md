# DocFlow: document review and approval

Created by **Amreteck**.

DocFlow is a demo web app for controlled documents. Documents move through review and approval, with version numbers, electronic signatures and an audit trail. The idea is similar to enterprise document control systems, but this is a small, original app built with plain HTML, CSS and JavaScript.

There is no server, no build step and no install. Everything is saved in your browser.

**Live demo:** <https://amreteck.github.io/Document-Review-Approval-Tool/>

Each visitor's accounts and documents are stored in their own browser, so people using the live demo do not see each other's accounts or changes.

## Running it locally

Open `index.html` in Chrome, Edge or Firefox.

If your browser blocks storage for local files, serve the folder over HTTP instead. Any static server works. For example, with Node installed:

```powershell
npx serve .
```

Then open the address it prints.

## Trying it out

The app opens on a **Sign in** page. You can create your own account or use a built-in one.

### Accounts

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

1. Sign in as `amreteck` (choose a password the first time). Choose **New document**, fill in the form and attach a file.
2. Choose **Start review** and pick a reviewer (for example Priya).
3. Sign out and sign in as `priya`. Open **My tasks**, open the document and choose **Complete review**.
4. Sign back in as `amreteck` and choose **Route for approval**. Pick Jordan.
5. Sign in as `jordan` and choose **Sign: approve or reject**. Type the full name "Jordan Lee" and your password to sign.
6. The document becomes **Approved** with version **1.0**. Check the **Signatures** and **Audit** tabs.

**Clear all data** at the bottom of the sidebar deletes every document, version, comment and audit entry in your browser. Accounts are kept.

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

These are demo signatures. They are **not** 21 CFR Part 11 compliant: accounts are only checked in the browser, and nothing stops someone with access to the browser's storage from changing records.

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
├── styles.css      # Colors, layout, light and dark theme, phone layout
├── js/
│   ├── store.js    # Saving data (localStorage for records, IndexedDB for files) and the user list
│   ├── workflow.js # Lifecycle rules, versioning, signatures, audit logging
│   ├── auth.js     # Accounts: sign-up, sign-in, sign-out, password hashing
│   ├── views.js    # HTML for each screen
│   └── app.js      # Page routing, buttons, forms, pop-ups, messages
└── README.md
```

Colors are CSS variables at the top of `styles.css`. Dark mode follows your system setting, and the ◐ button switches it by hand.

## Limitations

- **One browser only.** Data lives in this browser's storage. Other people, devices and browsers do not see it. Clearing site data deletes it.
- **Browser-only accounts.** Accounts exist only in the browser where they were created. Anyone who can open that browser's storage could read or change them. There is no password reset: if you forget a password, clear the site's data in your browser to start over (this deletes everything).
- **No notifications.** Nobody is emailed when a task is assigned.
- **Not for regulated use.** The signatures and audit trail are demonstrations only.

Making it a real multi-user system would need a backend with a database, server-side accounts and file storage.

## Deployment

The app is hosted on GitHub Pages from the `main` branch of this repository. Pushing to `main` updates the live demo. Because the app is static files with relative paths, any other static host works too.
