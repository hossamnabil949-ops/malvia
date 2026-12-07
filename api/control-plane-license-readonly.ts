import { createHash, timingSafeEqual } from "node:crypto";
import { neon } from "@neondatabase/serverless";

function constantTimeMatch(a: string, b: string) {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}
function text(value: unknown, max = 180) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function licenseRef(license: any) {
  return text(license?.id || license?.licenseId || license?.license_id, 160) ||
    (license?.licenseKey ? "lic_" + createHash("sha256").update(String(license.licenseKey).trim().toUpperCase()).digest("hex").slice(0, 32) : "");
}
function tenantRef(license: any) {
  return text(license?.tenant || license?.tenantId || license?.tenant_id, 160);
}
function safeSummary(license: any, ref: string, tenant: string) {
  const status = text(license?.status || license?.state, 50).toLowerCase();
  const expiry = text(license?.expiresAt || license?.expiryDate || license?.expiry || license?.endDate || license?.validUntil, 50);
  const expiryTime = expiry ? Date.parse(expiry) : NaN;
  const suspended = license?.active === false || license?.suspended === true ||
    ["suspended", "disabled", "blocked", "موقوف", "معلق", "معلق مؤقتاً", "معلق مؤقتا", "غير نشط"].includes(status);
  return {
    licenseRef: ref,
    tenantRef: tenant,
    shopName: text(license?.shopName || license?.name || license?.businessName || license?.storeName, 180),
    ownerName: text(license?.ownerName || license?.owner || license?.managerName, 180),
    city: text(license?.city || license?.governorate, 100),
    plan: text(license?.planName || license?.plan || license?.packageName, 100),
    status: suspended ? "suspended" : Number.isFinite(expiryTime) && expiryTime < Date.now() ? "expired" : "active",
    expiry,
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED" });

  const expected = process.env.MALVIA_CONTROL_PLANE_READ_TOKEN || "";
  const supplied = String(req.headers["x-malvia-control-plane-token"] || "");
  if (!expected || !supplied || !constantTimeMatch(supplied, expected)) {
    return res.status(401).json({ ok: false, code: "BRIDGE_UNAUTHORIZED" });
  }

  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  if (!databaseUrl) return res.status(503).json({ ok: false, code: "DATABASE_NOT_CONFIGURED" });

  try {
    // Strict read-only query: no schema initialization, DDL, writes, or registry mutation.
    const sql = neon(databaseUrl);
    const rows = await sql`select data, version from malvia_docs where tenant = '_registry' and resource = 'licenses' limit 1`;
    const row = (rows as any[])[0];
    const licenses = Array.isArray(row?.data) ? row.data : [];
    const summaries = licenses.map((license: any) => {
      const ref = licenseRef(license);
      const tenant = tenantRef(license);
      return ref && tenant ? safeSummary(license, ref, tenant) : null;
    }).filter(Boolean);
    return res.status(200).json({
      ok: true,
      mode: "read-only",
      source: "production-license-registry",
      version: Number(row?.version || 0),
      licenseCount: summaries.length,
      licenses: summaries,
    });
  } catch (error) {
    console.error("license readonly bridge failed", error);
    return res.status(503).json({ ok: false, code: "REGISTRY_READ_UNAVAILABLE" });
  }
}
