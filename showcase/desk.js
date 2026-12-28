const $ = (s) => document.querySelector(s);
const rows = [
  ["BD1", 42, "Emergency bed", true, false],
  ["LS1", 58, "Temporary unit", true, true],
  ["LS6", 64, "Temporary unit", false, true],
  ["HX1", 78, "Family unit", true, true],
];
let provider = false,
  hold = null,
  expires = 0,
  status = "";
const view = $("article"),
  agencyBtn = $("#agency"),
  providerBtn = $("#provider");
function render() {
  agencyBtn.setAttribute("aria-pressed", !provider);
  providerBtn.setAttribute("aria-pressed", provider);
  $("aside").hidden = provider;
  $(".grid").classList.toggle("wide", provider);
  if (hold) {
    let active = status === "Held",
      done = status === "Confirmed";
    view.innerHTML =
      "<small>" +
      (provider ? "PROVIDER　 /　 INCOMING HOLD" : "AGENCY　 /　 MY HOLD") +
      '</small><div class="ticket"><b>' +
      hold[0] +
      "　 ·　 £" +
      hold[1] +
      " per night</b><h2>" +
      status +
      (active ? '　<span id="clock"></span>' : "") +
      "</h2>Case reference　 /　 VL-8042" +
      (active
        ? (provider
            ? '<p>Confirm to share the provider switchboard with the requesting agency.</p><button class="primary" id="confirm">Confirm placement</button>'
            : '<p>One unit reserved. Contact details stay hidden until the provider confirms.</p><button id="review" class="primary">Review as provider →</button>') +
          '<button id="release">Release hold</button>'
        : done
          ? provider
            ? '<p>Confirmation sent. The agency can now see the switchboard.</p><button id="back" class="primary">View as agency →</button>'
            : '<p class="green">North Street Housing　 /　 duty@example.invalid　 /　 020 7946 0124</p><p>Contact the provider to complete placement offline.</p>'
          : "<p>The unit is available again.</p>") +
      (!active ? '<button id="again">Start again</button>' : "") +
      "</div>";
    tick();
    return;
  }
  if (provider) {
    view.innerHTML =
      '<small>PROVIDER　 /　 INCOMING HOLDS</small><h2>No holds yet</h2><p>Place a hold as an agency to review it here.</p><button id="back">Open agency desk</button>';
    return;
  }
  let matches = rows.filter(
    ([district, price, , access, pets]) =>
      district !== $("#exclude").value &&
      price <= Number($("#budget").value) &&
      (!$("#access").checked || access) &&
      (!$("#pets").checked || pets),
  );
  view.innerHTML =
    "<small>02　 " +
    matches.length +
    " MATCHING LISTING" +
    (matches.length === 1 ? "" : "S") +
    "　 /　 CONTACT HIDDEN</small>" +
    matches
      .map(
        (r) =>
          '<div class="row"><b>' +
          r[0] +
          "</b><div><strong>" +
          r[2] +
          "</strong><span>" +
          [r[3] ? "Wheelchair access" : "", r[4] ? "Pets allowed" : ""]
            .filter(Boolean)
            .join(" · ") +
          "</span></div><strong>£" +
          r[1] +
          ' / night</strong><button class="primary" data-id="' +
          rows.indexOf(r) +
          '">Hold for 30 min</button></div>',
      )
      .join("") +
    (matches.length
      ? ""
      : "<p>No matches. Adjust the rate or district to broaden the search.</p>");
}
function tick() {
  if (status !== "Held") return;
  const sec = Math.ceil((expires - Date.now()) / 1000);
  if (sec <= 0) {
    status = "Expired";
    render();
    return;
  }
  $("#clock").textContent =
    Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
}
setInterval(tick, 500);
$("aside").onchange = render;
$("#desk").onclick = (e) => {
  const t = e.target;
  if (t.tagName !== "BUTTON" || t.id === "walk") return;
  if (t.dataset.id !== undefined) {
    hold = rows[Number(t.dataset.id)];
    expires = Date.now() + 1800000;
    status = "Held";
  }
  if (["review", "provider"].includes(t.id)) provider = true;
  if (["back", "agency"].includes(t.id)) provider = false;
  if (["confirm", "release"].includes(t.id) && status === "Held")
    status =
      Date.now() >= expires
        ? "Expired"
        : t.id === "confirm"
          ? "Confirmed"
          : "Released";
  if (["reset", "again"].includes(t.id)) {
    provider = false;
    hold = null;
    status = "";
    document.querySelectorAll("select").forEach((s) => (s.selectedIndex = 0));
    $("#access").checked = $("#pets").checked = false;
  }
  render();
};
const player = $("video"),
  dialog = $("dialog");
for (const id of ["film", "walk"])
  $("#" + id).onclick = () => {
    player.src = id + ".mp4";
    dialog.showModal();
    player.play().catch(() => {});
  };
dialog.onclose = () => player.pause();
render();
