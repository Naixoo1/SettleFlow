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
  const createClient = await req("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      companyName: `Smoke Client ${unique}`,
      picName: "Smoke PIC",
      billingEmail: `smoke-${unique}@example.test`,
    }),
  });
  assert.equal(createClient.status, 201, `Client create failed: ${createClient.text}`);
  const clientId = createClient.json.id;

  try {
    const patchClient = await req(`/api/clients/${clientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName: `Smoke Client Updated ${unique}`,
        picName: "Smoke PIC 2",
        billingEmail: `smoke-${unique}@example.test`,
      }),
    });
    assert.equal(patchClient.status, 200, `Client patch failed: ${patchClient.text}`);
  } finally {
    const delClient = await req(`/api/clients/${clientId}`, { method: "DELETE" });
    assert.equal(delClient.status, 200, `Client delete failed: ${delClient.text}`);
  }
}

console.log(`SMOKE_PASSED (${BASE_URL}, readOnly=${READ_ONLY})`);
