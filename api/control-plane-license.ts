import { createHash, timingSafeEqual } from "node:crypto";
import { getOne, putIfVersion } from "./_db.js";
import { ApiError, clientIp, rateLimit, safeEqual, sendError } from "./_security.js";

function constantTimeMatch(a: string, b: string) {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}
function text(value: unknown, max = 180) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function licenseRef(license: any) {
  return text(license?.id || license?.licenseId || license?.license_id, 160) || (license?.licenseKey ? "lic_" + createHash("sha256").update(String(license.licenseKey).trim().toUpperCase()).digest("hex").slice(0, 32) : "");
}
function tenantRef(license: any) {
  return text(license?.tenant || license?.tenantId || license?.tenant_id, 160);
}
function isSuspended(license: any) {
  const status = text(license?.status || license?.state, 40).toLowerCase();
  return license?.active === false || license?.suspended === true ||
    ["suspended", "disabled", "blocked", "موقوف", "معلق", "معلق مؤقتاً", "معلق مؤقتا", "غير نشط"].includes(status);
}
function isExpired(license: any) {
  const raw = license?.expiresAt || license?.expiryDate || license?.expiry ||
    license?.endDate || license?.validUntil;
  if (!raw) return false;
  const timestamp = Date.parse(String(raw));
  return Number.isFinite(timestamp) && timestamp < Date.now();
}
function safeSummary(license: any, ref: string, tenant: string) {
  return {
    licenseRef: ref,
    tenantRef: tenant,
    shopName: text(license?.shopName || license?.name || license?.businessName || license?.storeName, 180),
    ownerName: text(license?.ownerName || license?.owner || license?.managerName, 180),
    city: text(license?.city || license?.governorate, 100),
    plan: text(license?.planName || license?.plan || license?.packageName, 100),
    status: isSuspended(license) ? "suspended" : isExpired(license) ? "expired" : "active",
    expiry: text(license?.expiresAt || license?.expiryDate || license?.expiry || license?.endDate || license?.validUntil, 50),
  };
}

export default async function handler(req: any, res: any) {
  try {
    rateLimit(`central-bridge:${clientIp(req)}`, 20, 10 * 60_000);
    const expected = process.env.MALVIA_CONTROL_PLANE_TOKEN || "";
    const supplied = String(req.headers["x-malvia-control-plane-token"] || "");
    if (!expected || !safeEqual(supplied, expected)) throw new ApiError("ADMIN_UNAUTHORIZED");
    if (req.method === "GET") {
      const current = await getOne("_registry", "licenses");
      const licenses = Array.isArray(current?.data) ? current!.data as any[] : [];
      return res.status(200).json({
        ok: true,
        version: Number(current?.version || 0),
        licenses: licenses.map((license) => {
          const ref = licenseRef(license);
          const tenant = tenantRef(license);
          return ref && tenant ? safeSummary(license, ref, tenant) : null;
        }).filter(Boolean),
      });
    }
    if (req.method !== "POST") throw new ApiError("METHOD_NOT_ALLOWED");

    const action = text(req.body?.action, 20);
    const licenseKey = text(req.body?.licenseKey, 512).toUpperCase();
    const ref = text(req.body?.licenseRef, 160);
    const fingerprint = text(req.body?.fingerprint, 128);
    const centralOwnerId = text(req.body?.centralOwnerId, 160);
    const centralCustomerId = text(req.body?.centralCustomerId, 160);
    const idempotencyKey = text(req.body?.idempotencyKey, 160);
    if (action === "validate" && !licenseKey) throw new ApiError("LICENSE_REQUIRED");
    if (action === "claim" && (!ref || !fingerprint || !centralOwnerId || !centralCustomerId || !idempotencyKey))
      throw new ApiError("INVALID_BODY");
    if (action !== "validate" && action !== "claim") throw new ApiError("INVALID_BODY");

    const current = await getOne("_registry", "licenses");
    const licenses = Array.isArray(current?.data) ? current!.data as any[] : [];
    const license = action === "validate"
      ? licenses.find((item) => constantTimeMatch(text(item?.licenseKey, 512).toUpperCase(), licenseKey))
      : licenses.find((item) => licenseRef(item) === ref);
    if (!license) throw new ApiError(action === "validate" ? "LICENSE_INVALID" : "LICENSE_INVALID");

    const actualRef = licenseRef(license);
    const tenant = tenantRef(license);
    if (!actualRef || !tenant) throw new ApiError("LICENSE_INVALID");
    if (isSuspended(license) || isExpired(license)) throw new ApiError("LICENSE_SUSPENDED");

    const actualFingerprint = createHash("sha256").update(text(license.licenseKey, 512).toUpperCase()).digest("hex");
    if (action === "validate") {
      const existing = license.centralBinding;
      return res.status(200).json({
        ok: true,
        action: "validated",
        alreadyBound: Boolean(existing),
        boundToThisOwner: false,
        summary: safeSummary(license, actualRef, tenant),
        fingerprint: actualFingerprint,
      });
    }

    if (!constantTimeMatch(actualFingerprint, fingerprint)) throw new ApiError("LICENSE_INVALID");
    const binding = license.centralBinding;
    if (binding?.centralOwnerId && (binding.centralOwnerId !== centralOwnerId || binding.centralCustomerId !== centralCustomerId)) {
      return res.status(409).json({ ok: false, code: "LICENSE_ALREADY_BOUND" });
    }
    if (binding?.idempotencyKey === idempotencyKey) {
      return res.status(200).json({ ok: true, action: "claimed", idempotentReplay: true, summary: safeSummary(license, actualRef, tenant) });
    }

    const updated = licenses.map((item) => licenseRef(item) !== actualRef ? item : {
      ...item,
      centralBinding: {
        centralOwnerId,
        centralCustomerId,
        idempotencyKey,
        boundAt: binding?.boundAt || new Date().toISOString(),
      },
    });
    const nextVersion = await putIfVersion("_registry", "licenses", updated, Number(current?.version || 0));
    if (nextVersion === null) return res.status(409).json({ ok: false, code: "REGISTRY_VERSION_CONFLICT" });
    return res.status(200).json({ ok: true, action: "claimed", summary: safeSummary(license, actualRef, tenant) });
  } catch (error) {
    return sendError(res, error);
  }
}
