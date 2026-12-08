/* "Share your photo" on place pages.
 *
 * Resizes the photo in the browser (longest side 1600px, JPEG) so phone photos
 * of 5-10 MB upload as ~0.5 MB, then posts it to the photo inbox: a Google
 * Apps Script web app in hello@shauna.digital (source: tools/photo-inbox.gs).
 * The inbox saves it to Drive, logs it to a Sheet and emails a notification.
 * Nothing appears on the site until it's approved.
 *
 * The body is sent as text/plain on purpose: that keeps the request "simple"
 * (no CORS preflight), which Apps Script web apps can't answer.
 */
(function () {
  var INBOX = "https://script.google.com/macros/s/AKfycbwdS-X9AtD5KFnlQ7xm_WArtOMmZppbwexQalHK1nnaXeLLj-2S0zY29iqQ7FRTtYGEZQ/exec";
  var MAX_SIDE = 1600;

  var form = document.getElementById("share-form");
  if (!form) return;
  var status = document.getElementById("share-status");
  var button = form.querySelector("button[type=submit]");
  var fileInput = form.querySelector("input[type=file]");
  var preview = document.getElementById("share-preview");

  function say(msg, kind) {
    status.textContent = msg;
    status.className = "share-status" + (kind ? " is-" + kind : "");
    status.hidden = !msg;
  }

  function loadImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () {
        return createImageBitmap(file);
      });
    }
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  function toJpeg(file) {
    return loadImage(file).then(function (img) {
      var w = img.width, h = img.height;
      var scale = Math.min(1, MAX_SIDE / Math.max(w, h));
      var canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    });
  }

  fileInput.addEventListener("change", function () {
    say("");
    var f = fileInput.files && fileInput.files[0];
    if (!f) { preview.hidden = true; return; }
    toJpeg(f).then(function (dataUrl) {
      preview.src = dataUrl;
      preview.hidden = false;
    }).catch(function () {
      preview.hidden = true;
      say("That file didn't open as a photo. Try a JPEG or PNG, or take a screenshot of it.", "error");
    });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = fileInput.files && fileInput.files[0];
    if (!f) { say("Choose a photo first.", "error"); return; }
    if (!form.consent.checked) { say("Please tick the box to confirm it's your photo.", "error"); return; }

    button.disabled = true;
    say("Sending your photo…");

    toJpeg(f).then(function (image) {
      return fetch(INBOX, {
        method: "POST",
        body: JSON.stringify({
          slug: form.dataset.slug,
          place: form.dataset.place,
          name: form.name.value,
          dog: form.dog.value,
          email: form.email.value,
          consent: form.consent.checked,
          website: form.website.value,
          image: image
        })
      });
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) throw new Error(res.error || "failed");
      form.reset();
      preview.hidden = true;
      say("Mahalo! Your photo is in. We'll take a look and add it to this page soon.", "ok");
      if (window.hdmTrack) window.hdmTrack("photo-shared", { place: form.dataset.slug });
    }).catch(function (err) {
      var msg = String(err && err.message);
      say(msg === "busy"
        ? "We've had a lot of photos today. Please try again tomorrow."
        : "Something went wrong sending your photo. Please try again in a minute.", "error");
    }).then(function () { button.disabled = false; });
  });
})();
