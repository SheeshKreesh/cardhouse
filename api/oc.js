// Small proxy to openCaselist. Passwords are forwarded once and never stored or logged.
const crypto = require("crypto");
const API = "https://api.opencaselist.com/v1";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const fail = (code, message) => res.status(code).json({ message });
  try {
    const url = new URL(API + String(req.query.p || ""));
    const path = url.pathname.replace("/v1", "");

    if (path === "/login" && req.method === "POST") {
      const { username, password } = req.body || {};
      const r = await fetch(API + "/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, remember: false }),
      });
      const token = (r.headers.get("set-cookie") || "").match(/caselist_token=([^;]+)/);
      if (!r.ok || !token) return fail(401, "Sign-in failed");
      const flags = "Path=/; HttpOnly; Secure; SameSite=Strict";
      const cookies = [`caselist_token=${token[1]}; ${flags}`];
      // The coach also gets a signed, 12-hour pass for the AI helper.
      const { COACH_EMAIL, GEMINI_API_KEY } = process.env;
      let coach = "";
      if (COACH_EMAIL && GEMINI_API_KEY && String(username).trim().toLowerCase() === COACH_EMAIL.trim().toLowerCase()) {
        const until = String(Date.now() + 12 * 3600 * 1000);
        coach = until + "." + crypto.createHmac("sha256", GEMINI_API_KEY).update(until).digest("hex");
      }
      cookies.push(`coach=${coach}; ${flags}${coach ? "" : "; Max-Age=0"}`);
      res.setHeader("Set-Cookie", cookies);
      return res.status(200).json({ ok: true });
    }

    const allowed = url.origin === "https://api.opencaselist.com" &&
      (/^\/caselists(\/|$)/.test(path) || path === "/search" || path === "/download") &&
      !path.endsWith("/downloads") && !(url.searchParams.get("path") || "").includes("weekly");
    if (req.method !== "GET" || !allowed) return fail(404, "Not available");

    const token = (req.headers.cookie || "").match(/caselist_token=([^;]+)/);
    if (!token) return fail(401, "Please sign in");
    const r = await fetch(url, { headers: { Cookie: `caselist_token=${token[1]}` } });
    if (!r.ok) return fail(r.status, `openCaselist returned ${r.status}`);
    res.setHeader("Content-Type", r.headers.get("content-type") || "application/octet-stream");
    res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    fail(500, "Could not reach openCaselist");
  }
};
