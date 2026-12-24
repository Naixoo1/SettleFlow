"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/WorkspaceContext";

interface BusinessProfileForm {
  businessName: string;
  email: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  taxEnabled: boolean;
  taxRatePercent: number;
  address: string;
}

interface ClientRow {
  id: string;
  companyName: string;
  picName: string;
  billingEmail: string;
  phone: string;
  address: string;
  projectCount: number;
  invoiceCount: number;
}

const EMPTY_PROFILE: BusinessProfileForm = {
  businessName: "",
  email: "",
  bankName: "",
  bankAccountNumber: "",
  bankAccountHolder: "",
  invoicePrefix: "INV",
  nextInvoiceSeq: 1,
  taxEnabled: true,
  taxRatePercent: 11,
  address: "",
};

export default function SettingsPage() {
  const { refreshKey, triggerRefresh } = useWorkspace();
  const [profile, setProfile] = useState<BusinessProfileForm>(EMPTY_PROFILE);
  const [clientsList, setClientsList] = useState<ClientRow[]>([]);
  const [integrations, setIntegrations] = useState<{
    dbDriver: string;
    dbEphemeral?: boolean;
    dbUrlSource?: string | null;
    dbUrlReason?: "missing" | "placeholder" | "invalid_protocol" | null;
    supabaseConfigured: boolean;
    aiLabel: string;
    paymentLabel: string;
    emailLabel: string;
  } | null>(null);

  const reqSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [clientForm, setClientForm] = useState({
    companyName: "",
    picName: "",
    billingEmail: "",
    phone: "",
    address: "",
  });
  const [savingClient, setSavingClient] = useState(false);
  const [clientMsg, setClientMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [editingClient, setEditingClient] = useState<ClientRow | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setEditingClient(null);
        setDeleteTarget(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadAll = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!loadedOnceRef.current) setLoading(true);
    setDirError(null);
    try {
      const [profRes, cliRes, dashRes] = await Promise.all([
        fetch("/api/profile", { cache: "no-store" }),
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/dashboard", { cache: "no-store" }),
      ]);
      if (seq !== reqSeqRef.current) return;

      const loadErrors: string[] = [];

      if (profRes.ok) {
        const pData = (await profRes.json()) as { profile: BusinessProfileForm | null };
        if (seq !== reqSeqRef.current) return;
        setProfile(pData.profile || EMPTY_PROFILE);
      } else {
        const errBody = (await profRes.json().catch(() => ({}))) as { error?: string };
        if (seq !== reqSeqRef.current) return;
        setProfileMsg({
          type: "err",
          text: errBody.error || "Failed to load business profile.",
        });
      }

      if (cliRes.ok) {
        const cData = (await cliRes.json()) as { clients: ClientRow[] };
        if (seq !== reqSeqRef.current) return;
        setClientsList(cData.clients || []);
      } else {
        const errBody = (await cliRes.json().catch(() => ({}))) as { error?: string };
        if (seq !== reqSeqRef.current) return;
        loadErrors.push(errBody.error || "Failed to load client directory.");
      }

      if (dashRes.ok) {
        const dData = (await dashRes.json()) as {
          integrations?: {
            dbDriver: string;
            dbEphemeral?: boolean;
            dbUrlSource?: string | null;
            dbUrlReason?: "missing" | "placeholder" | "invalid_protocol" | null;
            supabaseConfigured: boolean;
            aiLabel: string;
            paymentLabel: string;
            emailLabel: string;
          };
        };
        if (seq !== reqSeqRef.current) return;
        if (dData.integrations) setIntegrations(dData.integrations);
      } else {
        const errBody = (await dashRes.json().catch(() => ({}))) as { error?: string };
        if (seq !== reqSeqRef.current) return;
        loadErrors.push(errBody.error || "Failed to load integration status.");
      }

      if (loadErrors.length > 0) {
        setDirError(loadErrors.join(" "));
      }
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setDirError(
          err instanceof Error ? err.message : "Failed to load settings data."
        );
      }
    } finally {
      if (seq === reqSeqRef.current) {
        loadedOnceRef.current = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [refreshKey, loadAll]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to save profile.");
      setProfileMsg({ type: "ok", text: "Business profile saved." });
      triggerRefresh();
    } catch (err) {
      setProfileMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save profile.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddClient(e: React.FormEvent, allowDuplicate = false) {
    e.preventDefault();
    setSavingClient(true);
    setClientMsg(null);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...clientForm, allowDuplicate }),
      });
      const data = (await res.json()) as { error?: string; client?: ClientRow };
      if (!res.ok) throw new Error(data.error || "Failed to create client.");
      if (data.client) {
        const created: ClientRow = {
          ...data.client,
          phone: data.client.phone ?? "",
          address: data.client.address ?? "",
          projectCount: data.client.projectCount ?? 0,
          invoiceCount: data.client.invoiceCount ?? 0,
        };
        setClientsList((prev) => [
          created,
          ...prev.filter((c) => c.id !== created.id),
        ]);
        const q = clientSearch.trim().toLowerCase();
        if (
          q &&
          !created.companyName.toLowerCase().includes(q) &&
          !created.picName.toLowerCase().includes(q) &&
          !created.billingEmail.toLowerCase().includes(q)
        ) {
          setClientSearch("");
        }
      }
      setClientForm({
        companyName: "",
        picName: "",
        billingEmail: "",
        phone: "",
        address: "",
      });
      setClientMsg({ type: "ok", text: "Client added to directory." });
      triggerRefresh();
    } catch (err) {
      setClientMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to add client.",
      });
    } finally {
      setSavingClient(false);
    }
  }

  async function handleUpdateClient(e: React.FormEvent) {
    e.preventDefault();
    if (!editingClient) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/clients/${editingClient.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: editingClient.companyName,
          picName: editingClient.picName,
          billingEmail: editingClient.billingEmail,
          phone: editingClient.phone,
          address: editingClient.address,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to update client.");
      const updated = editingClient;
      setClientsList((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
      );
      setEditingClient(null);
      triggerRefresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update client.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleConfirmDeleteClient() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDirError(null);
    try {
      const res = await fetch(`/api/clients/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to delete client.");
      const deletedId = deleteTarget.id;
      setClientsList((prev) => prev.filter((c) => c.id !== deletedId));
      setDeleteTarget(null);
      triggerRefresh();
    } catch (err) {
      setDirError(err instanceof Error ? err.message : "Failed to delete client.");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const filteredClients = clientsList.filter((c) => {
    if (!clientSearch.trim()) return true;
    const q = clientSearch.trim().toLowerCase();
    return (
      c.companyName.toLowerCase().includes(q) ||
      c.picName.toLowerCase().includes(q) ||
      c.billingEmail.toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <div
        role="status"
        className="h-64 animate-pulse rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)]"
      >
        <span className="sr-only">Loading settings and client directory...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--sf-navy)] sm:text-3xl">
          Clients &amp; Business Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--sf-ink-secondary)]">
          Configure your SME billing profile, manage clients, and inspect active
          integrations
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
            SME / Freelancer Billing Profile
          </h2>
          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Business / Studio Name
                </span>
                <input
                  type="text"
                  required
                  value={profile.businessName}
                  onChange={(e) =>
                    setProfile({ ...profile, businessName: e.target.value })
                  }
                  placeholder="Your business or studio name"
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Business Email
                </span>
                <input
                  type="email"
                  required
                  value={profile.email}
                  onChange={(e) =>
                    setProfile({ ...profile, email: e.target.value })
                  }
                  placeholder="billing@yourstudio.com"
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Bank Name
                </span>
                <input
                  type="text"
                  required
                  value={profile.bankName}
                  onChange={(e) =>
                    setProfile({ ...profile, bankName: e.target.value })
                  }
                  placeholder="BCA / Mandiri / BRI"
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Bank Account Number
                </span>
                <input
                  type="text"
                  required
                  value={profile.bankAccountNumber}
                  onChange={(e) =>
                    setProfile({ ...profile, bankAccountNumber: e.target.value })
                  }
                  placeholder="Account digits"
                  className="font-mono-code mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Account Holder Name
                </span>
                <input
                  type="text"
                  required
                  value={profile.bankAccountHolder}
                  onChange={(e) =>
                    setProfile({ ...profile, bankAccountHolder: e.target.value })
                  }
                  placeholder="Account holder"
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Invoice Prefix
                </span>
                <input
                  type="text"
                  required
                  value={profile.invoicePrefix}
                  onChange={(e) =>
                    setProfile({ ...profile, invoicePrefix: e.target.value })
                  }
                  className="font-mono-code mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Next Invoice Sequence
                </span>
                <input
                  type="number"
                  min={1}
                  required
                  value={profile.nextInvoiceSeq}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      nextInvoiceSeq: Number(e.target.value) || 1,
                    })
                  }
                  className="tabular-nums mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  PPN Tax Rate (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={profile.taxRatePercent}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      taxRatePercent: Number(e.target.value) || 0,
                    })
                  }
                  className="tabular-nums mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
            </div>

            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">
                Business Address (Optional)
              </span>
              <input
                type="text"
                value={profile.address}
                onChange={(e) =>
                  setProfile({ ...profile, address: e.target.value })
                }
                placeholder="Street, City"
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
              />
            </label>

            {profileMsg && (
              <p
                role="alert"
                className={`rounded px-3 py-2 text-xs ${
                  profileMsg.type === "ok"
                    ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                    : "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                }`}
              >
                {profileMsg.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-[44px] rounded-[var(--sf-radius)] bg-[var(--sf-cta)] px-5 text-xs font-semibold text-[var(--sf-cta-ink)] transition-colors hover:bg-[var(--sf-cta-hover)] disabled:opacity-60"
            >
              {savingProfile ? "Saving..." : "Save Business Profile"}
            </button>
          </form>
        </section>

        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
              System &amp; Integration Status
            </h2>
            <dl className="mt-3 divide-y divide-[var(--sf-border)] text-xs">
              <div className="flex justify-between py-2">
                <dt className="text-[var(--sf-ink-secondary)]">Database Driver</dt>
                <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                  {integrations?.dbDriver === "postgres"
                    ? "PostgreSQL (Cloud)"
                    : integrations?.dbEphemeral
                      ? "Local PGlite (Ephemeral)"
                      : "Local PGlite"}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--sf-ink-secondary)]">Supabase SDK</dt>
                <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                  {integrations?.supabaseConfigured ? "Configured" : "Not Configured"}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--sf-ink-secondary)]">AI Agent Engine</dt>
                <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                  {integrations?.aiLabel || "-"}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--sf-ink-secondary)]">Payment Links</dt>
                <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                  {integrations?.paymentLabel || "-"}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[var(--sf-ink-secondary)]">Email Delivery</dt>
                <dd className="font-mono-code font-medium text-[var(--sf-ink)]">
                  {integrations?.emailLabel || "-"}
                </dd>
              </div>
            </dl>
            {integrations?.dbEphemeral && (
              <p className="mt-3 rounded-[var(--sf-radius)] border border-[var(--sf-orange-ink)] bg-[var(--sf-orange-soft)] px-3 py-2 text-xs text-[var(--sf-orange-ink)]">
                {integrations.dbUrlReason === "missing"
                  ? "Running on temporary in-memory storage because no database URL variable (DATABASE_URL or POSTGRES_URL) was found in this deployment environment. Add it with Production scope in Vercel Project Settings and redeploy."
                  : integrations.dbUrlReason === "placeholder"
                    ? "Running on temporary in-memory storage because the configured database URL still contains a placeholder like [YOUR-PASSWORD]. Replace it in Vercel Project Settings and redeploy."
                    : integrations.dbUrlReason === "invalid_protocol"
                      ? "Running on temporary in-memory storage because the configured database URL does not start with postgres:// or postgresql://. Fix it in Vercel Project Settings and redeploy."
                      : "Running on temporary in-memory storage because no cloud database URL was detected. Set DATABASE_URL or POSTGRES_URL (Production scope) in Vercel Project Settings and redeploy so records and edits persist across pages."}
              </p>
            )}
          </section>

          <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
              Add Client Manually
            </h2>
            <form onSubmit={(e) => handleAddClient(e, false)} className="mt-3 space-y-2.5 text-xs">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">
                  Company / Entity Name
                </span>
                <input
                  type="text"
                  required
                  placeholder="Client company name"
                  value={clientForm.companyName}
                  onChange={(e) =>
                    setClientForm({ ...clientForm, companyName: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-medium text-[var(--sf-ink-secondary)]">
                    PIC Name
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="Contact person"
                    value={clientForm.picName}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, picName: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-[var(--sf-ink-secondary)]">
                    Billing Email
                  </span>
                  <input
                    type="email"
                    required
                    placeholder="billing@client-domain.com"
                    value={clientForm.billingEmail}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, billingEmail: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                  />
                </label>
              </div>
              {clientMsg && (
                <p
                  role="alert"
                  className={`rounded px-3 py-2 text-xs ${
                    clientMsg.type === "ok"
                      ? "bg-[var(--sf-success-soft)] text-[var(--sf-success)]"
                      : "bg-[var(--sf-danger-soft)] text-[var(--sf-danger)]"
                  }`}
                >
                  {clientMsg.text}
                </p>
              )}
              <button
                type="submit"
                disabled={savingClient}
                className="min-h-[44px] w-full cursor-pointer rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] bg-[var(--sf-surface)] px-4 text-xs font-semibold text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
              >
                {savingClient ? "Saving..." : "Add Client"}
              </button>
            </form>
          </section>
        </div>
      </div>

      <section className="rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--sf-ink)]">
            Client Directory ({clientsList.length})
          </h2>
          <input
            type="search"
            value={clientSearch}
            onChange={(e) => setClientSearch(e.target.value)}
            placeholder="Filter clients..."
            aria-label="Filter clients"
            className="min-h-[44px] w-full rounded-[var(--sf-radius)] border border-[var(--sf-border-strong)] px-3 text-xs sm:w-60"
          />
        </div>

        {dirError && (
          <p
            role="alert"
            className="mt-3 rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-xs text-[var(--sf-danger)]"
          >
            {dirError}
          </p>
        )}

        {filteredClients.length === 0 ? (
          dirError && clientsList.length === 0 ? null : (
            <p className="mt-4 text-xs text-[var(--sf-ink-secondary)]">
              No clients registered yet. Clients are added automatically when you
              approve extracted projects or via the form above.
            </p>
          )
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--sf-border)] text-[var(--sf-ink-secondary)]">
                <tr>
                  <th className="py-2 pr-4 font-medium">Company</th>
                  <th className="py-2 pr-4 font-medium">PIC</th>
                  <th className="py-2 pr-4 font-medium">Billing Email</th>
                  <th className="py-2 pr-4 text-right font-medium">Projects</th>
                  <th className="py-2 pr-4 text-right font-medium">Invoices</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sf-border)]">
                {filteredClients.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--sf-ink)]">
                      {c.companyName}
                    </td>
                    <td className="py-2.5 pr-4 text-[var(--sf-ink)]">{c.picName}</td>
                    <td className="py-2.5 pr-4 text-[var(--sf-ink-secondary)]">
                      {c.billingEmail}
                    </td>
                    <td className="tabular-nums py-2.5 pr-4 text-right">
                      {c.projectCount}
                    </td>
                    <td className="tabular-nums py-2.5 pr-4 text-right">
                      {c.invoiceCount}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditError(null);
                          setEditingClient({ ...c });
                        }}
                        className="mr-2 min-h-[44px] rounded border border-[var(--sf-border-strong)] px-3 text-xs font-medium text-[var(--sf-ink)] hover:bg-[var(--sf-surface-subtle)]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={c.projectCount > 0}
                        title={
                          c.projectCount > 0
                            ? "Cannot delete a client with linked projects"
                            : "Delete client"
                        }
                        onClick={() => {
                          setDirError(null);
                          setDeleteTarget(c);
                        }}
                        className="min-h-[44px] rounded border border-[var(--sf-danger-border)] px-3 text-xs font-medium text-[var(--sf-danger)] hover:bg-[var(--sf-danger-soft)] disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit client"
        >
          <form
            onSubmit={handleUpdateClient}
            className="w-full max-w-md space-y-3 rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 text-xs shadow-lg"
          >
            <h3 className="text-sm font-semibold text-[var(--sf-ink)]">
              Edit Client
            </h3>
            <label className="block">
              <span className="font-medium text-[var(--sf-ink-secondary)]">Company Name</span>
              <input
                type="text"
                required
                value={editingClient.companyName}
                onChange={(e) =>
                  setEditingClient({ ...editingClient, companyName: e.target.value })
                }
                className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">PIC Name</span>
                <input
                  type="text"
                  required
                  value={editingClient.picName}
                  onChange={(e) =>
                    setEditingClient({ ...editingClient, picName: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">Billing Email</span>
                <input
                  type="email"
                  required
                  value={editingClient.billingEmail}
                  onChange={(e) =>
                    setEditingClient({ ...editingClient, billingEmail: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">Phone</span>
                <input
                  type="text"
                  value={editingClient.phone}
                  onChange={(e) =>
                    setEditingClient({ ...editingClient, phone: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-[var(--sf-ink-secondary)]">Address</span>
                <input
                  type="text"
                  value={editingClient.address}
                  onChange={(e) =>
                    setEditingClient({ ...editingClient, address: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[var(--sf-border-strong)] px-3 py-2"
                />
              </label>
            </div>
            {editError && (
              <p role="alert" className="rounded bg-[var(--sf-danger-soft)] px-3 py-2 text-[var(--sf-danger)]">
                {editError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="min-h-[44px] cursor-pointer rounded border border-[var(--sf-border-strong)] px-4 font-medium text-[var(--sf-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="min-h-[44px] cursor-pointer rounded bg-[var(--sf-accent)] px-4 font-semibold text-white disabled:opacity-60"
              >
                {editSaving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sf-scrim)] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete client confirmation"
        >
          <div className="w-full max-w-sm rounded-[var(--sf-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface)] p-5 text-xs shadow-lg">
            <h3 className="text-sm font-semibold text-[var(--sf-ink)]">
              Delete {deleteTarget.companyName}?
            </h3>
            <p className="mt-2 text-[var(--sf-ink-secondary)]">
              This removes the client record permanently from the directory.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] cursor-pointer rounded border border-[var(--sf-border-strong)] px-4 font-medium text-[var(--sf-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteClient()}
                className="min-h-[44px] cursor-pointer rounded bg-[var(--sf-danger)] px-4 font-semibold text-white disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
