/**
 * Hawaiʻi Dog Map: "Share a photo" and "Report a change" inbox.
 *
 * Lives as a Google Apps Script web app in the hello@shauna.digital account.
 * The site's place pages POST a resized JPEG here; this saves it to a Drive
 * folder, logs the submission (with the sender's permission) to a Sheet, and
 * emails a notification. Nothing goes on the site until it's approved in the
 * Sheet and added to js/parks-data.js.
 *
 * This file is the source of truth: paste it into the Apps Script editor
 * after changing it, then Deploy > Manage deployments > edit > New version.
 *
 * One-time setup: run `setup` from the editor (creates the folder and sheet),
 * then Deploy > New deployment > Web app, execute as Me, access Anyone.
 */

const NOTIFY = "hello@shauna.digital";
const SITE = "https://hawaiidogmap.com";
const MAX_BYTES = 4 * 1024 * 1024; // after client-side resize, photos are ~0.3-1 MB
const DAILY_CAP = 60;              // stops a flood from filling Drive or the inbox

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("FOLDER_ID")) {
    props.setProperty("FOLDER_ID", DriveApp.createFolder("Hawaiʻi Dog Map photos").getId());
  }
  if (!props.getProperty("SHEET_ID")) {
    const ss = SpreadsheetApp.create("Hawaiʻi Dog Map photo submissions");
    const sh = ss.getSheets()[0];
    sh.setName("Submissions");
    sh.appendRow(["Received", "Status", "Place", "Place page", "Name", "Dog's name", "Email",
      "Permission", "Photo", "Photo file ID", "Note"]);
    sh.setFrozenRows(1);
    sh.getRange("A1:K1").setFontWeight("bold");
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(["New", "Approve", "Added", "Reject"], true).build();
    sh.getRange("B2:B1000").setDataValidation(rule);
    DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(props.getProperty("FOLDER_ID")));
    props.setProperty("SHEET_ID", ss.getId());
  }
  // Touch MailApp so authorization covers sending mail.
  Logger.log("Folder: https://drive.google.com/drive/folders/" + props.getProperty("FOLDER_ID"));
  Logger.log("Sheet: https://docs.google.com/spreadsheets/d/" + props.getProperty("SHEET_ID"));
  Logger.log("Mail quota left today: " + MailApp.getRemainingDailyQuota());
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return json({ ok: true, service: "Hawaiʻi Dog Map photo inbox" });
}

function underCap(kind) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), "Pacific/Honolulu", "yyyy-MM-dd");
  const key = (kind === "report" ? "REPORTS_" : "COUNT_") + today;
  const count = Number(props.getProperty(key) || 0);
  const ok = count < DAILY_CAP;
  if (ok) props.setProperty(key, String(count + 1));
  lock.releaseLock();
  return ok;
}

const REPORT_TOPICS = ["Hours", "Dog rules", "Closed or gone", "Location or address", "Something else"];

/* "Report a change" (Dec 2026): a visitor says a listing is out of date. */
function handleReport(d, clean) {
  const slug = clean(d.slug, 120).replace(/[^a-z0-9-]/g, "");
  const place = clean(d.place, 140);
  const topic = REPORT_TOPICS.indexOf(d.topic) >= 0 ? d.topic : "";
  const details = String(d.details || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, 1500);
  const email = clean(d.email, 120);
  if (!slug || !place || !topic || details.length < 3) return json({ ok: false, error: "missing" });
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "missing" });
  if (!underCap("report")) return json({ ok: false, error: "busy" });

  const props = PropertiesService.getScriptProperties();
  const ss = SpreadsheetApp.openById(props.getProperty("SHEET_ID"));
  let sh = ss.getSheetByName("Reports");
  if (!sh) {
    sh = ss.insertSheet("Reports");
    sh.appendRow(["Received", "Status", "Place", "Place page", "What changed", "Details", "Email", "Note"]);
    sh.setFrozenRows(1);
    sh.getRange("A1:H1").setFontWeight("bold");
    sh.getRange("B2:B1000").setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(["New", "Fixed", "No change"], true).build());
  }
  const pageUrl = `${SITE}/place/${slug}/`;
  sh.appendRow([new Date(), "New", place, pageUrl, topic, details, email, ""]);

  const safe = details.replace(/&/g, "&amp;").replace(/\n/g, "<br>");
  MailApp.sendEmail(Object.assign({
    to: NOTIFY,
    subject: `Dog map change report: ${place} (${topic})`,
    htmlBody:
      `<p>Someone reported a change to <a href="${pageUrl}">${place}</a>.</p>` +
      `<p><strong>${topic}</strong><br>${safe}</p>` +
      `<p>${email ? "Email: " + email : "No email left."}</p>` +
      `<p><a href="https://docs.google.com/spreadsheets/d/${props.getProperty("SHEET_ID")}">` +
      `Open the Reports tab</a> to mark it Fixed or No change.</p>`,
    name: "Hawaiʻi Dog Map"
  }, email ? { replyTo: email } : {}));
  return json({ ok: true });
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);

    // Honeypot: real visitors never fill this hidden field.
    if (d.website) return json({ ok: true });

    const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
    if (d.kind === "report") return handleReport(d, clean);

    const slug = clean(d.slug, 120).replace(/[^a-z0-9-]/g, "");
    const place = clean(d.place, 140);
    const name = clean(d.name, 60);
    const dog = clean(d.dog, 60);
    const email = clean(d.email, 120);
    if (!slug || !place || !name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return json({ ok: false, error: "missing" });
    }
    if (d.consent !== true) return json({ ok: false, error: "consent" });

    const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(d.image || ""));
    if (!m) return json({ ok: false, error: "image" });
    const bytes = Utilities.base64Decode(m[1]);
    if (bytes.length > MAX_BYTES) return json({ ok: false, error: "too_big" });

    if (!underCap("photo")) return json({ ok: false, error: "busy" });
    const props = PropertiesService.getScriptProperties();

    const stamp = Utilities.formatDate(new Date(), "Pacific/Honolulu", "yyyy-MM-dd HHmmss");
    const blob = Utilities.newBlob(bytes, "image/jpeg", `${slug} ${stamp} ${name}.jpg`);
    const file = DriveApp.getFolderById(props.getProperty("FOLDER_ID")).createFile(blob);
    const pageUrl = `${SITE}/place/${slug}/`;
    const consentText = "I took this photo, and Hawaiʻi Dog Map can post it with my name.";

    SpreadsheetApp.openById(props.getProperty("SHEET_ID")).getSheetByName("Submissions").appendRow([
      new Date(), "New", place, pageUrl, name, dog, email, consentText,
      file.getUrl(), file.getId(), ""
    ]);

    MailApp.sendEmail({
      to: NOTIFY,
      subject: `New dog map photo: ${place}`,
      htmlBody:
        `<p><strong>${name}</strong>${dog ? ` and ${dog}` : ""} sent a photo of ` +
        `<a href="${pageUrl}">${place}</a>.</p>` +
        `<p><img src="cid:photo" style="max-width:560px;width:100%;border-radius:8px"></p>` +
        `<p>Email: ${email}<br>Permission: ${consentText}</p>` +
        `<p><a href="https://docs.google.com/spreadsheets/d/${props.getProperty("SHEET_ID")}">` +
        `Open the submissions sheet</a> and set Status to <strong>Approve</strong> to put it on the site.</p>`,
      inlineImages: { photo: blob },
      replyTo: email,
      name: "Hawaiʻi Dog Map"
    });

    return json({ ok: true });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: "server" });
  }
}
