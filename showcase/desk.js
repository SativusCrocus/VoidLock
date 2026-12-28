const $ = (s) => document.querySelector(s);
const rows = [
  {
    district: "BD1",
    price: 42,
    tier: "Emergency bed",
    access: true,
    pets: false,
    policy: "MALE_ONLY",
    lha: false,
    guarantee: "required",
  },
  {
    district: "LS1",
    price: 58,
    tier: "Temporary unit",
    access: true,
    pets: true,
    policy: "FEMALE_ONLY",
    lha: true,
    guarantee: "optional",
  },
  {
    district: "LS6",
    price: 64,
    tier: "Temporary unit",
    access: false,
    pets: true,
    policy: "FEMALE_ONLY",
    lha: true,
    guarantee: "unknown",
  },
  {
    district: "HX1",
    price: 78,
    tier: "Family unit",
    access: true,
    pets: true,
    policy: "NONE",
    lha: true,
    guarantee: "required",
  },
];
let provider = false,
  hold = null,
  reference = "",
  expires = 0,
  status = "";
const view = $("article"),
  agencyBtn = $("#agency"),
  providerBtn = $("#provider");
function render() {
  agencyBtn.setAttribute("aria-pressed", !provider);
  providerBtn.setAttribute("aria-pressed", provider);
  $("aside").hidden = provider;
  const excluded = new Set(
    [...document.querySelectorAll("#exclude input:checked")].map(
      (input) => input.value,
    ),
  );
  $("#count").textContent = excluded.size;
  document
    .querySelectorAll("aside input, aside select")
    .forEach((el) => (el.disabled = Boolean(hold)));
  $(".grid").classList.toggle("wide", provider);
  if (hold) {
    let active = status === "Held",
      done = status === "Confirmed";
    view.innerHTML =
      "<small>" +
      (provider ? "PROVIDER　 /　 INCOMING HOLD" : "AGENCY　 /　 MY HOLD") +
      '</small><div class="ticket"><b>' +
      hold.district +
      "　 ·　 £" +
      hold.price +
      " per night</b><h2>" +
      status +
      (active ? '　<span id="clock"></span>' : "") +
      "</h2>" + (provider ? "Incoming hold" : "Placement reference　 /　 " + reference) +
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
    ({ district, price, access, pets, policy, lha, guarantee }) =>
      !excluded.has(district) &&
      (!$("#policy").value || policy === $("#policy").value) &&
      (!$("#lha").checked || lha) &&
      (!$("#guarantee").checked || guarantee !== "unknown") &&
      (!$("#optional").checked || guarantee !== "required") &&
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
          r.district +
          "</b><div><strong>" +
          r.tier +
          "</strong><span>" +
          [
            r.policy === "FEMALE_ONLY"
              ? "Female only"
              : r.policy === "MALE_ONLY"
                ? "Male only"
                : "",
            r.access ? "Wheelchair access" : "",
            r.pets ? "Pets allowed" : "",
          ]
            .filter(Boolean)
            .join(" · ") +
          "</span><span>" +
          (r.lha ? "LHA accepted" : "No LHA") +
          " · " +
          {
            required: "Guarantee required",
            optional: "Guarantee optional",
            unknown: "Guarantee acceptance unconfirmed",
          }[r.guarantee] +
          "</span></div><strong>£" +
          r.price +
          ' / night</strong><button class="primary" data-id="' +
          rows.indexOf(r) +
          '">Hold for 30 min</button></div>',
      )
      .join("") +
    (matches.length
      ? ""
      : "<p>No listings meet all selected criteria. Your exclusions are still applied.</p>");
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
    reference = "VL-" + crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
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
    document
      .querySelectorAll("aside input")
      .forEach((el) => (el.checked = false));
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
