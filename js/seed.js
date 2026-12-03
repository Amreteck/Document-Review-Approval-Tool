/* DocFlow sample data. Runs on first load and on "Reset demo data".
 * It drives the real workflow functions, so the sample history (versions,
 * signatures, audit trail) follows exactly the same rules as live use.
 */
(function () {
  'use strict';

  const DAY = 864e5;

  // Builds a small one-page PDF (ASCII text only) so the PDF viewer has something to show.
  function makePdf(title, lines) {
    const esc = s => s.replace(/[\\()]/g, '\\$&');
    let content = `BT /F1 18 Tf 72 730 Td (${esc(title)}) Tj ET\n`;
    let y = 700;
    lines.forEach(line => {
      content += `BT /F1 11 Tf 72 ${y} Td (${esc(line)}) Tj ET\n`;
      y -= 17;
    });
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [];
    objects.forEach((obj, i) => {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([pdf], { type: 'application/pdf' });
  }

  const text = s => new Blob([s.trim() + '\n'], { type: 'text/plain' });

  const CLEANING_SOP = makePdf('SOP-MFG-014  Equipment Cleaning Procedure', [
    '1. Purpose',
    '   Define how production equipment is cleaned between batches to prevent',
    '   cross-contamination.',
    '',
    '2. Scope',
    '   Applies to mixers, filling lines and transfer vessels in Building B.',
    '',
    '3. Responsibilities',
    '   Line operators perform cleaning. QA verifies and signs the cleaning log.',
    '',
    '4. Procedure',
    '   4.1  Remove all product residue with a dry scraper.',
    '   4.2  Rinse with purified water at 60 C for 5 minutes.',
    '   4.3  Apply approved detergent (DET-02) and scrub all contact surfaces.',
    '   4.4  Final rinse with purified water until conductivity < 5 uS/cm.',
    '   4.5  Record cleaning in form FRM-MFG-003 and attach the swab results.',
    '',
    '5. Records',
    '   Cleaning logs are retained for 5 years.',
  ]);

  const QUALITY_REPORT = makePdf('Quarterly Quality Report - Q3', [
    'Summary',
    '   Batches released: 142      Right-first-time: 96.5%',
    '   Deviations opened: 9       Closed on time: 8 of 9',
    '   Customer complaints: 3     (down from 5 in Q2)',
    '',
    'Key findings',
    '   - Two labeling deviations traced to a printer template change.',
    '   - Supplier audit of ACME Packaging completed with no major findings.',
    '',
    'Actions for Q4',
    '   - Add template verification step to the label print SOP.',
    '   - Re-train line 3 operators on the updated cleaning procedure.',
  ]);

  const PRIVACY_V1 = `
DATA PRIVACY POLICY  (Draft)

1. Purpose
This policy explains how the company collects, uses and protects personal data
about employees, customers and suppliers.

2. Principles
- Collect only the data needed for a stated purpose.
- Keep data accurate and up to date.
- Restrict access to people who need it for their work.

3. Data subject rights
People may ask to see, correct or delete their personal data. Requests are
answered within 30 days.

4. Retention
Personal data is kept only as long as needed.
`;

  const PRIVACY_V2 = `
DATA PRIVACY POLICY  (Draft v0.2)

1. Purpose
This policy explains how the company collects, uses and protects personal data
about employees, customers and suppliers.

2. Principles
- Collect only the data needed for a stated purpose.
- Keep data accurate and up to date.
- Restrict access to people who need it for their work.

3. Data subject rights
People may ask to see, correct or delete their personal data. Requests are
answered within 30 days and logged by the Privacy Office.

4. Retention
Personal data is kept according to the Records Retention Schedule (RRS-001).
Records past their retention date are securely destroyed each quarter.

5. Breach reporting
Suspected breaches must be reported to the Privacy Office within 24 hours.
`;

  const VISITOR_FORM = `
VISITOR SIGN-IN FORM

Date: ____________

| Visitor name | Company | Host | Time in | Time out | Badge # |
|--------------|---------|------|---------|----------|---------|
|              |         |      |         |          |         |
|              |         |      |         |          |         |

Visitors must wear their badge at all times and be escorted in production areas.
`;

  const REMOTE_POLICY = `
REMOTE WORK POLICY

1. Eligibility
Office-based roles may work remotely up to three days per week with manager approval.

2. Equipment
Employees may use personal laptops and phones to access company systems.

3. Working hours
Core hours are 10:00 to 15:00 local time.
`;

  const CALIBRATION_WI = `
WORK INSTRUCTION: ANALYTICAL BALANCE CALIBRATION

1. Check the balance is level (bubble centered).
2. Warm up for 30 minutes.
3. Run internal calibration.
4. Verify with 10 g and 100 g reference weights. Tolerance: +/- 0.1 mg.
5. Record results in the balance logbook.
`;

  window.DocFlowSeed = async function seed(Store) {
    const WF = window.WF;
    const at = daysAgo => { Store.clock = Date.now() - daysAgo * DAY; };
    const taskId = (docId, uid) => WF.myPendingTask(docId, uid).id;
    const review = (docId, uid, decision, comment) =>
      WF.completeTask(taskId(docId, uid), { decision, comment: comment || '' }, uid);
    const sign = (docId, uid, decision, reason) =>
      WF.completeTask(taskId(docId, uid), { decision, comment: reason, signature: { name: Store.user(uid).name, reason } }, uid);

    // DOC-0001: approved long ago, now obsolete
    at(62);
    const wi = await WF.createDocument({
      title: 'Analytical Balance Calibration', type: 'Work Instruction', department: 'Quality Assurance',
      description: 'Daily calibration check for laboratory analytical balances.',
      file: text(CALIBRATION_WI), fileName: 'balance-calibration-wi.txt',
    }, 'u1');
    at(61); WF.startReview(wi.id, ['u2'], WF.addDays(-55), 'u1');
    at(60); review(wi.id, 'u2', 'approve', 'Clear and complete.');
    at(59); WF.routeForApproval(wi.id, ['u3'], WF.addDays(-52), 'u1');
    at(58); sign(wi.id, 'u3', 'approve', 'Matches the current calibration method.');
    at(4); WF.makeObsolete(wi.id, 'Balances replaced; the new vendor procedure applies.', 'u1');

    // DOC-0002: fully approved SOP (PDF)
    at(30);
    const sop = await WF.createDocument({
      title: 'Equipment Cleaning Procedure', type: 'SOP', department: 'Manufacturing',
      description: 'Standard cleaning steps for shared production equipment between batches.',
      file: CLEANING_SOP, fileName: 'equipment-cleaning-sop.pdf',
    }, 'u1');
    at(29); WF.startReview(sop.id, ['u2', 'u5'], WF.addDays(-24), 'u1');
    at(28); review(sop.id, 'u2', 'approve', '');
    at(27.5); review(sop.id, 'u5', 'approve', 'Steps match what we do on the line.');
    at(27); WF.routeForApproval(sop.id, ['u3'], WF.addDays(-22), 'u1');
    at(26); sign(sop.id, 'u3', 'approve', 'Procedure verified against validation report VR-221.');
    at(20); WF.addComment(sop.id, 'Training for line 3 operators is scheduled for next week.', 'u5');

    // DOC-0003: changes requested, new version, now in review with Priya
    at(12);
    const privacy = await WF.createDocument({
      title: 'Data Privacy Policy', type: 'Policy', department: 'Regulatory Affairs',
      description: 'How personal data is collected, used, retained and protected.',
      file: text(PRIVACY_V1), fileName: 'data-privacy-policy.txt',
    }, 'u1');
    at(11); WF.startReview(privacy.id, ['u5'], WF.addDays(-5), 'u1');
    at(10); review(privacy.id, 'u5', 'changes', 'Section 4 must point to the records retention schedule, and we need a breach reporting section.');
    at(3); await WF.uploadVersion(privacy.id, text(PRIVACY_V2), 'data-privacy-policy-v0.2.txt', 'Added retention schedule reference and breach reporting section.', 'u1');
    at(2); WF.startReview(privacy.id, ['u2'], WF.addDays(4), 'u1');

    // DOC-0004: new draft
    at(1);
    await WF.createDocument({
      title: 'Visitor Sign-in Form', type: 'Form', department: 'Operations',
      description: 'Paper sign-in sheet used at reception and the warehouse gate.',
      file: text(VISITOR_FORM), fileName: 'visitor-sign-in-form.md',
    }, 'u5');

    // DOC-0005: waiting for Jordan's approval, overdue
    at(9);
    const report = await WF.createDocument({
      title: 'Quarterly Quality Report - Q3', type: 'Report', department: 'Quality Assurance',
      description: 'Quality metrics, deviations and actions for the third quarter.',
      file: QUALITY_REPORT, fileName: 'quality-report-q3.pdf',
    }, 'u1');
    at(8); WF.startReview(report.id, ['u2'], WF.addDays(-5), 'u1');
    at(7); review(report.id, 'u2', 'approve', 'Numbers reconcile with the deviation log.');
    at(6); WF.routeForApproval(report.id, ['u3'], WF.addDays(-1), 'u1');

    // DOC-0006: rejected at approval
    at(16);
    const remote = await WF.createDocument({
      title: 'Remote Work Policy', type: 'Policy', department: 'Human Resources',
      description: 'Rules for working away from the office.',
      file: text(REMOTE_POLICY), fileName: 'remote-work-policy.txt',
    }, 'u5');
    at(15); WF.startReview(remote.id, ['u2'], WF.addDays(-10), 'u5');
    at(14.5); review(remote.id, 'u2', 'approve', '');
    at(14); WF.routeForApproval(remote.id, ['u3'], WF.addDays(-8), 'u5');
    at(13); sign(remote.id, 'u3', 'reject', 'Section 2 conflicts with the IT security policy on personal devices.');

    // Sample steps above were not run in date order; keep the logs chronological.
    const byTime = key => (a, b) => a[key].localeCompare(b[key]);
    Store.db.audit.sort(byTime('at'));
    Store.db.comments.sort(byTime('at'));
  };
})();
