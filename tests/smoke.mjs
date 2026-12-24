import assert from "node:assert/strict";

const BASE_URL = (process.env.BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const READ_ONLY = process.env.SMOKE_READ_ONLY === "1";

async function req(urlPath, init) {
  const res = await fetch(`${BASE_URL}${urlPath}`, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

const health = await req("/api/health");
assert.equal(health.status, 200, `Health check failed: ${health.text}`);
assert.equal(health.json?.ok, true);

for (const pagePath of ["/", "/privacy", "/terms", "/robots.txt", "/sitemap.xml", "/icon", "/opengraph-image"]) {
  const res = await req(pagePath);
  assert.equal(res.status, 200, `Expected 200 for ${pagePath}, got ${res.status}`);
}

const notFound = await req("/this-route-does-not-exist-smoke");
assert.equal(notFound.status, 404, `Expected 404 for unknown route, got ${notFound.status}`);

const badUuid = await req("/api/agent/run", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prompt: "smoke check", clientRunId: "not-a-uuid" }),
});
assert.equal(badUuid.status, 400, "Expected 400 for invalid clientRunId");

const hugePrompt = await req("/api/agent/run", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prompt: "x".repeat(4500) }),
});
assert.equal(hugePrompt.status, 400, "Expected 400 for oversized prompt");

const hugeCsv = await req("/api/transactions/upload-csv", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ csvText: "a".repeat(1024 * 1024 + 100), reconcile: false }),
});
assert.equal(hugeCsv.status, 400, "Expected 400 for oversized CSV");

if (!READ_ONLY) {
  const unique = Date.now();
  const wsACookie = "settleflow_workspace=11111111-1111-4111-8111-111111111112";
  const wsBCookie = "settleflow_workspace=22222222-2222-4222-8222-222222222223";

  try {
    const createClient = await req("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: wsACookie },
      body: JSON.stringify({
        companyName: `Smoke Client ${unique}`,
        picName: "Smoke PIC",
        billingEmail: `smoke-${unique}@example.test`,
      }),
    });
    assert.equal(createClient.status, 201, `Client create failed: ${createClient.text}`);
    assert.ok(createClient.json?.client?.id, "Expected full client payload on POST /api/clients");
    const clientId = createClient.json.id;

    const listA = await req("/api/clients", { headers: { Cookie: wsACookie } });
    assert.equal(listA.status, 200, `Client list A failed: ${listA.text}`);
    assert.ok(
      (listA.headers.get("cache-control") || "").includes("no-store"),
      "Expected Cache-Control: no-store on GET /api/clients"
    );
    assert.ok(
      listA.json.clients.some((c) => c.id === clientId),
      "Expected newly created client in workspace A list"
    );

    const listB = await req("/api/clients", { headers: { Cookie: wsBCookie } });
    assert.equal(listB.status, 200, `Client list B failed: ${listB.text}`);
    assert.equal(
      listB.json.clients.some((c) => c.id === clientId),
      false,
      "Workspace B must not see workspace A client"
    );

    const crossPatch = await req(`/api/clients/${clientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: wsBCookie },
      body: JSON.stringify({
        companyName: `Cross Patch ${unique}`,
        picName: "PIC B",
        billingEmail: `cross-${unique}@example.test`,
      }),
    });
    assert.equal(crossPatch.status, 404, "Workspace B PATCH on workspace A client must return 404");

    const patchClient = await req(`/api/clients/${clientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: wsACookie },
      body: JSON.stringify({
        companyName: `Smoke Client Updated ${unique}`,
        picName: "Smoke PIC 2",
        billingEmail: `smoke-${unique}@example.test`,
      }),
    });
    assert.equal(patchClient.status, 200, `Client patch failed: ${patchClient.text}`);

    const csvPayload = [
      "date,sender_name,description,amount,reference",
      `2026-12-24,Smoke Sender,Smoke CSV ${unique},125000,SMOKE-REF-${unique}`,
    ].join("\n");
    const csvA = await req("/api/transactions/upload-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: wsACookie },
      body: JSON.stringify({ csvText: csvPayload, reconcile: false }),
    });
    assert.equal(csvA.status, 200, `CSV A failed: ${csvA.text}`);
    assert.equal(csvA.json?.insertedCount, 1, "Expected 1 inserted row for workspace A");

    const csvB = await req("/api/transactions/upload-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: wsBCookie },
      body: JSON.stringify({ csvText: csvPayload, reconcile: false }),
    });
    assert.equal(csvB.status, 200, `CSV B failed: ${csvB.text}`);
    assert.equal(csvB.json?.insertedCount, 1, "Expected 1 inserted row for workspace B");

    const manualInv = await req("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: wsACookie },
      body: JSON.stringify({
        clientId,
        title: `Smoke Manual Invoice ${unique}`,
        dueDate: "2027-03-15",
        items: [{ name: "Smoke Item", quantity: 1, unit: "unit", unitPrice: 250000 }],
        discountAmount: 0,
        taxRatePercent: 11,
      }),
    });
    assert.equal(manualInv.status, 201, `Manual invoice failed: ${manualInv.text}`);
    const token = manualInv.json?.clientAccessToken;
    assert.ok(token, "Expected clientAccessToken on POST /api/invoices");

    const portalGet = await req(`/api/client/${token}`);
    assert.equal(portalGet.status, 200, `Client portal GET failed: ${portalGet.text}`);
    assert.equal(portalGet.json?.invoice?.clientConfirmationStatus, "UNCONFIRMED");

    const portalConfirm = await req(`/api/client/${token}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ACCEPT" }),
    });
    assert.equal(portalConfirm.status, 200, `Client confirm failed: ${portalConfirm.text}`);
    assert.equal(portalConfirm.json?.clientConfirmationStatus, "ACCEPTED");

    const delClient = await req(`/api/clients/${clientId}`, {
      method: "DELETE",
      headers: { Cookie: wsACookie },
    });
    assert.equal(delClient.status, 422, "Deleting a client with a linked invoice/project should return 422");
  } finally {
    await req("/api/workspace/clear", { method: "POST", headers: { Cookie: wsACookie } });
    await req("/api/workspace/clear", { method: "POST", headers: { Cookie: wsBCookie } });
  }
}

console.log(`SMOKE_PASSED (${BASE_URL}, readOnly=${READ_ONLY})`);
