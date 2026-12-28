"use client";
import { useState, useEffect, type ReactNode } from "react";
import type { OrgRole } from "@/lib/token";
type Summary = {
  orgId: string;
  stock: {
    id: string;
    postcode_district: string;
    tier: string;
    verified_at: string | null;
    fresh: boolean;
    available_units: number;
    total_units: number;
    rate_pence: number;
    rate_period: string;
  }[];
  own: { id: string; postcode_district: string }[];
  links: {
    id: string;
    status: string;
    name: string;
    verified: boolean;
    changed_at: string;
  }[];
  metrics: {
    name: string;
    confirmed: number;
    total: number;
    expired: number;
    released: number;
    minutes: string | null;
  }[];
  events: {
    kind: string;
    actor: string | null;
    occurred_at: string;
    subject: string;
  }[];
};
type Preview = {
  postcodeDistrict: string;
  tier: string;
  availableUnits: number;
  totalUnits: number;
  ratePence: number;
  ratePeriod: string;
};
const when = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  });
export function Workspace({
  role,
  children,
}: {
  role: OrgRole;
  children: ReactNode;
}) {
  const agency = role === "AGENCY";
  const tabs =
    role === "ADMIN"
      ? ["Organisations", "Audit events"]
      : [
          agency ? "Find a unit" : "Provider desk",
          "My inventory",
          "Partners",
          "Reliability",
        ];
  const [tab, select] = useState(0),
    [data, set] = useState<Summary>(),
    [message, msg] = useState(""),
    [busy, wait] = useState(false),
    [partner, update] = useState(""),
    [csv, file] = useState(""),
    [rows, preview] = useState<Preview[]>([]);
  async function load() {
    const r = await fetch("/api/desk", { cache: "no-store" });
    if (!r.ok) {
      set(undefined);
      if (r.status === 401 || r.status === 403) location.replace("/login");
      throw Error("Session unavailable. Please sign in again.");
    }
    set(await r.json());
  }
  useEffect(() => {
    if (!tab) return;
    const refresh = () => load().catch((e) => msg(e.message));
    void refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [tab]);
  async function send(op: string, extra: Record<string, unknown> = {}) {
    if (busy) return;
    wait(true);
    msg("");
    try {
      const r = await fetch("/api/desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...extra }),
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.error || "Check your permissions.");
      if (body.rows) {
        preview(body.rows);
        return;
      }
      if (op === "import") {
        file("");
        preview([]);
      }
      msg(
        op === "import"
          ? body.count + " listings imported."
          : op === "invite"
            ? "Invitation is waiting in the provider’s Partners tab."
            : "Saved.",
      );
      await load();
    } catch (e) {
      msg(
        e instanceof Error
          ? e.message
          : "Connection lost. Check the desk before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <nav className="workbar" aria-label="Workspace">
        {tabs.map((t, i) => (
          <button
            key={t}
            disabled={busy}
            aria-pressed={tab === i}
            onClick={() => {
              select(i);
              msg("");
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {tab === 0 ? (
        children
      ) : (
        <main className="workpane">
          <div className="flex items-center justify-between">
            <h2>{tabs[tab]}</h2>
            <button onClick={() => load().catch((e) => msg(e.message))}>
              Refresh
            </button>
          </div>
          <p role="status">{message || (!data ? "Loading…" : "")}</p>
          {data && (
            <fieldset disabled={busy}>
              {role === "ADMIN" ? (
                <>
                  <p>
                    Latest 100 events · UK time · short identifiers. A dash
                    indicates no recorded operator.
                  </p>
                  {data.events.map((e, i) => (
                    <section key={i}>
                      <time>{when(e.occurred_at)}</time>
                      <strong>{e.kind}</strong>
                      <span>Operator　{e.actor?.slice(0, 8) || "—"}</span>
                      <span>Record　{e.subject?.slice(0, 8) || "—"}</span>
                    </section>
                  ))}
                </>
              ) : tab === 1 ? (
                <>
                  <p>
                    {agency
                      ? "Only your organisation can see these units. Confirm internal holds here."
                      : "Approved agency partners can search your verified inventory."}{" "}
                    Verification expires after 24 hours. Exclude confidential
                    accommodation.
                  </p>
                  {data.own.map((h) => (
                    <section key={h.id}>
                      <b>
                        {h.postcode_district} · Internal hold {h.id.slice(0, 8)}
                      </b>
                      <button onClick={() => send("confirm", { id: h.id })}>
                        Confirm internal placement
                      </button>
                    </section>
                  ))}
                  <details open={!data.stock.length}>
                    <summary>Add units from CSV</summary>
                    <p>
                      Use the{" "}
                      <a href="/inventory.csv" download>
                        CSV template
                      </a>{" "}
                      for one or more listings. Up to 80 rows and 14,000 bytes.
                      No names, addresses or case information. Replace the
                      example before importing.
                    </p>
                    <input
                      aria-label="Inventory CSV"
                      type="file"
                      accept=".csv"
                      onChange={async (e) => {
                        const f = e.currentTarget.files?.[0];
                        file("");
                        preview([]);
                        if (!f) return;
                        if (f.size > 14000) {
                          msg("CSV exceeds 14,000 bytes.");
                          return;
                        }
                        const content = await f.text();
                        file(content);
                        await send("preview", { csv: content });
                      }}
                    />
                    {rows.length > 0 && (
                      <>
                        {rows.map((r, i) => (
                          <p key={i}>
                            {r.postcodeDistrict} · {r.tier} · {r.availableUnits}{" "}
                            of {r.totalUnits} · £
                            {(r.ratePence / 100).toFixed(2)}{" "}
                            {r.ratePeriod.toLowerCase()}
                          </p>
                        ))}
                        <button onClick={() => send("import", { csv })}>
                          Verify and import {rows.length} listings
                        </button>
                      </>
                    )}
                  </details>
                  {data.stock.map((r) => (
                    <section key={r.id}>
                      <div>
                        <strong>
                          {r.postcode_district} · {r.tier.replaceAll("_", " ")}
                        </strong>
                        <p>
                          £{(r.rate_pence / 100).toFixed(2)}{" "}
                          {r.rate_period.toLowerCase()} · {r.id.slice(0, 8)}
                        </p>
                        <p>
                          {r.fresh ? "Verified" : "Hidden"}{" "}
                          {r.verified_at && " · " + when(r.verified_at)}
                        </p>
                      </div>
                      <div>
                        <button
                          aria-label="Remove available unit"
                          onClick={() =>
                            send("adjust", { id: r.id, delta: -1 })
                          }
                        >
                          −
                        </button>
                        　{r.available_units} / {r.total_units}　
                        <button
                          aria-label="Add available unit"
                          onClick={() => send("adjust", { id: r.id, delta: 1 })}
                        >
                          +
                        </button>
                      </div>
                      <button onClick={() => send("verify", { id: r.id })}>
                        Verify for 24h
                      </button>
                      {r.fresh && (
                        <button onClick={() => send("suspend", { id: r.id })}>
                          Hide
                        </button>
                      )}
                    </section>
                  ))}
                </>
              ) : tab === 2 ? (
                <>
                  {agency ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send("invite", { id: partner.trim() });
                      }}
                    >
                      <p>
                        Ask a verified provider for its organisation ID.
                        Invitations expire after seven days.
                      </p>
                      <input
                        required
                        aria-label="Provider organisation ID"
                        placeholder="Provider organisation ID"
                        value={partner}
                        onChange={(e) => update(e.target.value)}
                      />
                      <button>Invite provider</button>
                    </form>
                  ) : (
                    <>
                      <p>
                        Share your organisation ID with an approved agency.
                        Accepting gives that agency access to all your verified
                        listings.
                      </p>
                      <code>{data.orgId}</code>
                    </>
                  )}
                  {!data.links.length && (
                    <p>No partners yet. Your inventory stays private.</p>
                  )}
                  {data.links.map((l) => (
                    <section key={l.id}>
                      <strong>{l.name}</strong>
                      <span>
                        {l.verified ? l.status : "DISABLED"} ·{" "}
                        {when(l.changed_at)}
                      </span>
                      {!agency && l.status === "PENDING" && l.verified && (
                        <button onClick={() => send("accept", { id: l.id })}>
                          Accept sharing
                        </button>
                      )}
                      <button onClick={() => send("revoke", { id: l.id })}>
                        {l.status === "ACTIVE"
                          ? "Stop sharing"
                          : "Cancel invitation"}
                      </button>
                    </section>
                  ))}
                </>
              ) : (
                <>
                  <p>
                    Last 30 days · Closed holds only. Releases include agency
                    cancellations. Confirmation time is the mean for confirmed
                    holds.
                  </p>
                  {!data.metrics.length && <p>No closed holds yet.</p>}
                  {data.metrics.map((r, i) => (
                    <section key={i}>
                      <b>{r.name}</b>
                      <strong>
                        {r.confirmed} / {r.total} confirmed
                      </strong>
                      <span>{r.expired} expired</span>
                      <span>{r.released} released</span>
                      <span>
                        {r.minutes === null
                          ? "No confirmations"
                          : r.minutes + " min to confirm"}
                      </span>
                    </section>
                  ))}
                </>
              )}
            </fieldset>
          )}
        </main>
      )}
    </>
  );
}
