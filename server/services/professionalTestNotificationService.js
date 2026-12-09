const fs = require("node:fs");
const path = require("node:path");
const pool = require("../config/database");
const nodemailer = require("nodemailer");

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function getFrontendOrigin() {
  const raw = process.env.FRONTEND_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function getFrontendLink(versionId, assignmentId) {
  const origin = getFrontendOrigin();
  if (!origin) return null;
  const url = new URL("/testare", origin);
  url.searchParams.set("versiune", String(versionId));
  if (assignmentId != null) url.searchParams.set("atribuire", String(assignmentId));
  return url.href;
}

function getEmailLogo() {
  const logoPath = path.resolve(__dirname, "../../public/images/border-logo.png");
  if (fs.existsSync(logoPath)) {
    return {
      src: "cid:border-logo",
      attachments: [
        {
          filename: "border-logo.png",
          path: logoPath,
          cid: "border-logo",
          contentDisposition: "inline",
        },
      ],
    };
  }
  const origin = getFrontendOrigin();
  if (origin?.startsWith("https://")) {
    return { src: `${origin}/images/border-logo.png`, attachments: [] };
  }
  return { src: null, attachments: [] };
}

function buildTestEmailHtml({ title, message, url, logoSrc }) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, "<br />");
  const safeUrl = url ? escapeHtml(url) : "";
  const logo = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" width="78" height="78" alt="Emblema BORDER" style="display:block;width:78px;height:78px;border:0;outline:none;text-decoration:none;" />`
    : `<span style="font-size:34px;color:#f9cf54;">&#9670;</span>`;
  const action = url
    ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 20px;">
      <tr><td bgcolor="#0754b7" style="background:#0754b7;border-radius:12px;">
        <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:16px 30px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:700;border-radius:12px;">Deschide testul profesional &nbsp;&rarr;</a>
      </td></tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
      <tr>
        <td width="26" valign="top" style="font-size:20px;color:#0c5ab6;padding-top:3px;">&#128279;</td>
        <td style="font-size:13px;line-height:1.7;color:#536987;">Dacă butonul nu funcționează, accesați linkul:<br />
          <a href="${safeUrl}" style="color:#0754b7;text-decoration:underline;overflow-wrap:anywhere;word-break:break-all;">${safeUrl}</a>
        </td>
      </tr>
    </table>`
    : "";

  return `<!DOCTYPE html>
<html lang="ro">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${safeTitle}</title>
<style>
@media only screen and (max-width:600px) {
  .outer-padding { padding:12px 8px !important; }
  .header-padding { padding:20px 17px !important; }
  .body-padding { padding:24px 18px !important; }
  .footer-padding { padding:19px 18px !important; }
  .brand-name { font-size:27px !important; }
  .brand-subtitle { font-size:13px !important; }
  .email-title { font-size:25px !important; }
  .brand-logo { width:66px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:#eaf3fd;color:#102b59;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#eaf3fd;">
<tr><td class="outer-padding" align="center" style="padding:28px 12px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;background:#ffffff;border:1px solid #d9e7f6;border-radius:20px;overflow:hidden;">
    <tr><td class="header-padding" bgcolor="#083a7b" style="padding:28px 30px;background:#083a7b;border-bottom:4px solid #f2c64b;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
        <td class="brand-logo" width="94" valign="middle" style="width:94px;">${logo}</td>
        <td valign="middle" style="padding-left:14px;border-left:1px solid #5a80b0;">
          <p class="brand-name" style="margin:0;color:#ffffff;font-size:34px;font-weight:800;letter-spacing:1px;line-height:1.15;">BORDER</p>
          <p class="brand-subtitle" style="margin:7px 0 0;color:#dcecff;font-size:16px;font-weight:600;line-height:1.4;">Platformă informațională</p>
        </td>
      </tr></table>
    </td></tr>
    <tr><td class="body-padding" style="padding:34px 30px 36px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:24px;"><tr><td>
        <span style="display:inline-block;background:#0754b7;color:#ffffff;border-radius:20px;padding:9px 15px;font-size:12px;font-weight:700;letter-spacing:.4px;">&#9745; &nbsp;TEST PROFESIONAL</span>
        <span style="display:inline-block;color:#54759f;font-size:11px;font-weight:700;letter-spacing:.7px;padding:9px 0 0 8px;">&bull; NOTIFICARE AUTOMATĂ</span>
      </td></tr></table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 26px;"><tr>
        <td width="5" bgcolor="#0864d1" style="background:#0864d1;border-radius:4px;"></td>
        <td style="padding-left:16px;"><h1 class="email-title" style="margin:0;color:#102b59;font-size:30px;line-height:1.3;font-weight:800;">${safeTitle}</h1></td>
      </tr></table>
      <p style="margin:0 0 22px;color:#223e65;font-size:16px;line-height:1.7;">Bună ziua!</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#eaf4ff;border-radius:14px;"><tr>
        <td width="54" valign="middle" style="padding:20px 0 20px 18px;color:#0a5ec6;font-size:30px;">&#128203;</td>
        <td valign="middle" style="padding:20px 18px;color:#18365f;font-size:16px;line-height:1.75;overflow-wrap:anywhere;word-break:break-word;">${safeMessage}</td>
      </tr></table>
      ${action}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:28px;background:#eaf4ff;border-radius:12px;"><tr>
        <td width="38" valign="middle" style="padding:17px 0 17px 16px;color:#0b5dbd;font-size:23px;">&#10003;</td>
        <td style="padding:17px 16px 17px 4px;color:#27456d;font-size:13px;line-height:1.6;">Pentru accesarea testului este necesară autentificarea în platformă.</td>
      </tr></table>
    </td></tr>
    <tr><td class="footer-padding" bgcolor="#0c356f" style="padding:23px 30px;background:#0c356f;">
      <p style="margin:0 0 7px;color:#ffffff;font-size:14px;line-height:1.5;"><strong>BORDER</strong> &nbsp;&bull;&nbsp; Platformă informațională</p>
      <p style="margin:0;color:#d6e5f9;font-size:12px;line-height:1.6;">Mesaj generat automat. Nu răspundeți la acest e-mail.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

// Notifică numai destinatarii efectivi ai atribuirii curente.
// Un utilizator primește cel mult o notificare pentru aceeași atribuire (în execuția normală).
async function notifyTestAssignment({ assignmentId, versionId, testTitle }) {
  const link = `/testare?versiune=${encodeURIComponent(versionId)}&atribuire=${encodeURIComponent(assignmentId)}`;
  const title = "Test profesional nou atribuit";
  const message = `Vi s-a atribuit testul profesional „${testTitle}”. Accesați secțiunea Testare profesională pentru detalii.`;
  const inserted = await pool.query(
    `WITH target_users AS (
       SELECT DISTINCT u.id, u.email, u.email_notifications
       FROM professional_test_assignments a
       JOIN users u ON u.is_active = TRUE
       WHERE a.id = $1 AND a.version_id = $2 AND a.revoked_at IS NULL
         AND (
           (a.target_type = 'USER' AND a.user_id = u.id)
           OR (a.target_type = 'GROUP' AND EXISTS (
             SELECT 1 FROM professional_test_group_members gm
             WHERE gm.group_id = a.group_id AND gm.user_id = u.id
           ))
           OR a.target_type = 'ALL'
         )
     ), new_notifications AS (
       INSERT INTO notifications(user_id, title, message, type, link)
       SELECT t.id, $3, $4, 'test', $5
       FROM target_users t
       WHERE NOT EXISTS (
         SELECT 1 FROM notifications n
         WHERE n.user_id = t.id AND n.type = 'test' AND n.link = $5
       )
       RETURNING user_id
     )
     SELECT t.email FROM target_users t
     JOIN new_notifications n ON n.user_id = t.id
     WHERE t.email_notifications = TRUE
       AND t.email IS NOT NULL AND BTRIM(t.email) <> ''`,
    [assignmentId, versionId, title, message, link],
  );

  await sendTestEmails(
    inserted.rows.map((r) => r.email),
    { versionId, assignmentId, title, message },
  );
}

async function sendTestEmails(recipients, { versionId, assignmentId, title, message }) {
  if (!recipients.length) return;

  const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPassword = process.env.SMTP_PASSWORD;
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;
  if (
    !smtpUser ||
    !smtpPassword ||
    !Number.isInteger(smtpPort) ||
    smtpPort < 1 ||
    smtpPort > 65535
  ) {
    console.warn(
      "TEST NOTIFICATION: Configurație SMTP absentă sau invalidă; notificările din aplicație au fost salvate.",
    );
    return;
  }

  const url = getFrontendLink(versionId, assignmentId);
  const emailLogo = getEmailLogo();
  const html = buildTestEmailHtml({ title, message, url, logoSrc: emailLogo.src });
  const text = [
    "Bună ziua!",
    "",
    message,
    ...(url ? ["", "Deschide testul profesional:", url] : []),
    "",
    "Pentru accesarea testului este necesară autentificarea în BORDER.",
    "",
    "BORDER — Platformă informațională",
  ].join("\n");
  const transport = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPassword },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
  try {
    // Concurență limitată pentru a nu supraîncărca SMTP în Vercel.
    for (let i = 0; i < recipients.length; i += 5) {
      const batch = recipients.slice(i, i + 5);
      const outcomes = await Promise.allSettled(
        batch.map((email) =>
          transport.sendMail({
            from: smtpFrom,
            to: email,
            subject: title,
            text,
            html,
            attachments: emailLogo.attachments,
          }),
        ),
      );
      outcomes.forEach((outcome) => {
        if (outcome.status === "rejected")
          console.error("TEST EMAIL ERROR:", outcome.reason?.message || outcome.reason);
      });
    }
  } finally {
    transport.close();
  }
}

// A separate durable queue for result emails. No grades or answers are sent.
// Claim one row atomically; concurrent cron invocations cannot claim the same row.
async function processResultEmails({ limit = 3 } = {}) {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  const origin = getFrontendOrigin();
  if (!user || !pass || !origin || !Number.isInteger(port) || port < 1 || port > 65535)
    return { sent: 0, failed: 0, skipped: 0, configured: false };
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  const stats = { sent: 0, failed: 0, skipped: 0, configured: true };
  try {
    for (let i = 0; i < Math.min(10, Math.max(1, Number(limit) || 3)); i++) {
      const claim = await pool.query(`WITH next AS (
        SELECT attempt_id FROM professional_test_result_deliveries WHERE status='PENDING'
        ORDER BY created_at,attempt_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE professional_test_result_deliveries d SET status='SENDING',updated_at=now()
        FROM next WHERE d.attempt_id=next.attempt_id RETURNING d.attempt_id`);
      if (!claim.rowCount) break;
      const id = claim.rows[0].attempt_id;
      const result = await pool.query(
        `SELECT u.email FROM professional_test_attempts a
        JOIN users u ON u.id=a.user_id AND u.is_active=true AND u.email_notifications=true
        WHERE a.id=$1 AND a.status IN ('SUBMITTED','EXPIRED') AND u.email IS NOT NULL AND btrim(u.email)<>''`,
        [id],
      );
      let status = "SKIPPED",
        detail = "Destinatar indisponibil sau optiune email dezactivata";
      if (result.rowCount) {
        const url = new URL(`/testare/incercari/${encodeURIComponent(id)}/rezultat`, origin).href;
        const title = "Test profesional finalizat";
        const message =
          "Încercarea a fost finalizată. Consultă rezultatul în BORDER, conform regulilor testului.";
        const logo = getEmailLogo();
        try {
          const info = await transport.sendMail({
            from: process.env.SMTP_FROM?.trim() || user,
            to: result.rows[0].email,
            subject: title,
            text: `${message}\n${url}`,
            html: buildTestEmailHtml({ title, message, url, logoSrc: logo.src }),
            attachments: logo.attachments,
          });
          status = info.accepted?.length ? "SENT" : "FAILED";
          detail =
            status === "SENT" ? "Acceptat de serverul SMTP" : "Destinatar neacceptat de SMTP";
        } catch (error) {
          status = "FAILED";
          detail = "Eroare SMTP; livrarea nu poate fi confirmata";
        }
      }
      await pool.query(
        `UPDATE professional_test_result_deliveries SET status=$2,detail=$3,updated_at=now() WHERE attempt_id=$1 AND status='SENDING'`,
        [id, status, detail],
      );
      stats[status.toLowerCase()]++;
    }
  } finally {
    transport.close();
  }
  return stats;
}

// Rulează numai prin endpoint cron protejat cu CRON_SECRET.
// Marchează reminderul în aceeași operație SQL cu notificarea in-app.
// E-mailurile SMTP sunt best-effort: un eșec SMTP nu reia notificarea in-app.
async function processTestReminders({ limit = 100 } = {}) {
  let development;
  try { development = await require('./professionalDevelopmentScheduler').processDevelopmentNotifications(); }
  catch(error) { console.error('DEVELOPMENT SCHEDULER ERROR:',error.code||error.name); development = {error:true}; }
  // Import la apel, pentru a evita dependența circulară la inițializare.
  let expiredAttempts;
  try {
    const { processExpiredTestAttempts } = require("../controllers/professionalTestingController");
    expiredAttempts = await processExpiredTestAttempts({ limit: 10 });
  } catch (error) {
    console.error("EXPIRED TEST SWEEP ERROR:", error.code || error.name);
    expiredAttempts = { error: true };
  }

  // Reutilizează cronul existent; eșecul cozii nu blochează reminderele.
  let resultEmails;
  try {
    resultEmails = await processResultEmails();
  } catch (error) {
    console.error("RESULT EMAIL QUEUE ERROR:", error.code);
    resultEmails = { error: true };
  }
  const due = await pool.query(
    `
    SELECT a.id AS assignment_id, a.version_id, t.title,
           a.deadline_at, a.reminder_hours
    FROM professional_test_assignments a
    JOIN professional_test_versions v ON v.id=a.version_id AND v.status='PUBLISHED'
    JOIN professional_tests t ON t.id=v.test_id AND t.archived_at IS NULL
    WHERE a.send_reminder=true AND a.revoked_at IS NULL
      AND a.deadline_at IS NOT NULL AND a.deadline_at > now()
      AND a.deadline_at <= now() + a.reminder_hours * interval '1 hour'
      AND EXISTS (
        SELECT 1 FROM users u WHERE u.is_active=true
          AND (a.target_type='ALL' OR (a.target_type='USER' AND a.user_id=u.id)
            OR (a.target_type='GROUP' AND EXISTS (
              SELECT 1 FROM professional_test_group_members gm
              WHERE gm.group_id=a.group_id AND gm.user_id=u.id)))
          AND NOT EXISTS (SELECT 1 FROM professional_test_attempts att
            WHERE att.assignment_id=a.id AND att.user_id_snapshot=u.id
              AND att.status IN ('SUBMITTED','EXPIRED'))
          AND NOT EXISTS (SELECT 1 FROM professional_test_reminder_deliveries d
            WHERE d.assignment_id=a.id AND d.user_id=u.id)
      )
    ORDER BY a.deadline_at, a.id LIMIT $1
  `,
    [Math.min(500, Math.max(1, Number(limit) || 100))],
  );
  let delivered = 0;
  for (const a of due.rows) {
    const title = "Reminder: test profesional";
    const message = `Testul profesional „${a.title}” expiră la ${new Date(a.deadline_at).toLocaleString("ro-RO", { timeZone: "Europe/Chisinau" })}.`;
    const link = `/testare?versiune=${encodeURIComponent(a.version_id)}&atribuire=${encodeURIComponent(a.assignment_id)}`;
    const inserted = await pool.query(
      `
      WITH recipients AS (
        SELECT DISTINCT u.id, u.email, u.email_notifications
        FROM professional_test_assignments a JOIN users u ON u.is_active=true
        WHERE a.id=$1 AND a.revoked_at IS NULL
          AND (a.target_type='ALL' OR (a.target_type='USER' AND a.user_id=u.id)
            OR (a.target_type='GROUP' AND EXISTS (
              SELECT 1 FROM professional_test_group_members gm
              WHERE gm.group_id=a.group_id AND gm.user_id=u.id)))
          AND NOT EXISTS (
            SELECT 1 FROM professional_test_attempts att
            WHERE att.assignment_id=a.id AND att.user_id_snapshot=u.id
              AND att.status IN ('SUBMITTED','EXPIRED'))
      ), marked AS (
        INSERT INTO professional_test_reminder_deliveries(assignment_id,user_id)
        SELECT $1, id FROM recipients ON CONFLICT DO NOTHING RETURNING user_id
      ), notifications_inserted AS (
        INSERT INTO notifications(user_id,title,message,type,link)
        SELECT m.user_id,$2,$3,'test',$4 FROM marked m RETURNING user_id
      )
      SELECT r.email FROM recipients r JOIN notifications_inserted n ON n.user_id=r.id
      WHERE r.email_notifications=true AND r.email IS NOT NULL AND btrim(r.email)<>''
    `,
      [a.assignment_id, title, message, link],
    );
    delivered += inserted.rowCount;
    try {
      await sendTestEmails(
        inserted.rows.map((x) => x.email),
        { versionId: a.version_id, assignmentId: a.assignment_id, title, message },
      );
    } catch (error) {
      console.error("TEST REMINDER EMAIL ERROR:", error);
    }
  }
  return { assignments_checked: due.rowCount, email_recipients: delivered, resultEmails, expiredAttempts, development };
}

module.exports = { notifyTestAssignment, processTestReminders, processResultEmails };
