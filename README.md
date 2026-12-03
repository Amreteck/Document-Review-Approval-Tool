# DocFlow: document review and approval

DocFlow is a demo web app for controlled documents. Documents move through review and approval, with version numbers, electronic signatures and an audit trail. The idea is similar to enterprise document control systems, but this is a small, original app built with plain HTML, CSS and JavaScript.

There is no server, no build step and no install. Everything is saved in your browser.

**Live demo:** <https://amreteck.github.io/Document-Review-Approval-Tool/>

Each visitor gets their own copy of the sample data in their own browser, so people using the live demo do not see each other's changes.

## Running it locally

Open `index.html` in Chrome, Edge or Firefox.

If your browser blocks storage for local files, serve the folder over HTTP instead. Any static server works. For example, with Node installed:

```powershell
npx serve .
```

Then open the address it prints.

## Trying it out

The app starts with six sample documents and five sample people. Use the **Signed in as** menu at the top to switch between people. There are no passwords; switching users stands in for logging in.

| Person | Role | What they can do in the sample data |
|---|---|---|
| Alex Kim | Author | Owns most documents. Starts reviews and approvals. |
| Priya Shah | Reviewer | Has a review waiting on the Data Privacy Policy. |
| Jordan Lee | Approver | Has an overdue approval on the Q3 Quality Report. |
| Morgan Chen | Reviewer | Owns the Visitor Sign-in Form and the rejected Remote Work Policy. |
| Sam Ortiz | Admin | Can manage any document. |

A full walk-through:

1. As **Alex**, choose **New document**, fill in the form and attach a file.
2. Choose **Start review** and pick a reviewer (for example Priya).
3. Switch to **Priya**. Open **My tasks**, open the document and choose **Complete review**.
4. Switch back to **Alex** and choose **Route for approval**. Pick Jordan.
5. Switch to **Jordan** and choose **Sign: approve or reject**. Type the full name "Jordan Lee" to sign.
6. The document becomes **Approved** with version **1.0**. Check the **Signatures** and **Audit** tabs.

**Reset demo data** at the bottom of the sidebar deletes everything and restores the samples.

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

To approve or reject, the signer chooses a meaning ("I approve this document" or "I reject this document"), gives a reason and types their full name. The signature, reason, time and version are stored and shown in the **Signatures** tab.

These are demo signatures. They are **not** 21 CFR Part 11 compliant: there is no real identity check, password or tamper-proof storage.

### Audit trail

Every action is logged: creating, uploading, status changes, reviews, signatures, comments, downloads and cancellations. The **Audit trail** page can search, filter and export the log as CSV.

## Screens

| Screen | Address | What it shows |
|---|---|---|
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
│   ├── store.js    # Saving data: localStorage for records, IndexedDB for files
│   ├── workflow.js # Lifecycle rules, versioning, signatures, audit logging
│   ├── seed.js     # Sample documents and history
│   ├── views.js    # HTML for each screen
│   └── app.js      # Page routing, buttons, forms, pop-ups, messages
└── README.md
```

Colors are CSS variables at the top of `styles.css`. Dark mode follows your system setting, and the ◐ button switches it by hand.

## Limitations

- **One browser only.** Data lives in this browser's storage. Other people, devices and browsers do not see it. Clearing site data deletes it.
- **No real logins.** Anyone using the browser can switch to any user.
- **No notifications.** Nobody is emailed when a task is assigned.
- **Not for regulated use.** The signatures and audit trail are demonstrations only.

Making it a real multi-user system would need a backend with a database, user accounts and file storage.

## Deployment

The app is hosted on GitHub Pages from the `main` branch of this repository. Pushing to `main` updates the live demo. Because the app is static files with relative paths, any other static host works too.
