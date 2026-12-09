/* "Report a change" on place pages. Posts to the same Apps Script inbox as
 * photo-share.js (tools/photo-inbox.gs), which logs it to the Reports tab and
 * emails a notification. Sent as text/plain to avoid a CORS preflight. */
(function () {
  var INBOX = "https://script.google.com/macros/s/AKfycbwdS-X9AtD5KFnlQ7xm_WArtOMmZppbwexQalHK1nnaXeLLj-2S0zY29iqQ7FRTtYGEZQ/exec";
  var form = document.getElementById("report-form");
  if (!form) return;
  var status = document.getElementById("report-status");
  var button = form.querySelector("button[type=submit]");

  // Arriving from the map's "Report a change" link opens the form.
  if (location.hash === "#report") {
    var d = form.closest("details");
    if (d) d.open = true;
  }

  function say(msg, kind) {
    status.textContent = msg;
    status.className = "share-status" + (kind ? " is-" + kind : "");
    status.hidden = !msg;
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!form.topic.value) { say("Choose what changed.", "error"); return; }
    if (form.details.value.trim().length < 3) { say("Tell us what you saw.", "error"); return; }
    if (form.email.value && !form.email.checkValidity()) { say("That email doesn't look right.", "error"); return; }
    button.disabled = true;
    say("Sending…");
    fetch(INBOX, {
      method: "POST",
      body: JSON.stringify({
        kind: "report",
        slug: form.dataset.slug,
        place: form.dataset.place,
        topic: form.topic.value,
        details: form.details.value,
        email: form.email.value,
        website: form.website.value
      })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) throw new Error(res.error || "failed");
      form.reset();
      say("Mahalo! We'll check it and update this page.", "ok");
      if (window.hdmTrack) window.hdmTrack("change-reported", { place: form.dataset.slug });
    }).catch(function (err) {
      say(String(err && err.message) === "busy"
        ? "We've had a lot of reports today. Please try again tomorrow."
        : "Something went wrong sending your report. Please try again in a minute.", "error");
    }).then(function () { button.disabled = false; });
  });
})();
