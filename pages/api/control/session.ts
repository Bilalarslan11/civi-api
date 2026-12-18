import type { NextApiRequest, NextApiResponse } from "next";
import { acceptsKey, createSession, SESSION_COOKIE, SESSION_SECONDS } from "../../../lib/controlCenter";

export const config = { api: { bodyParser: { sizeLimit: "2kb" } } };

export default function handler(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "DELETE") {
        res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/api/control; HttpOnly; Secure; SameSite=Strict; Max-Age=0");
        return res.status(204).end();
    }
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST, DELETE");
        return res.status(405).end();
    }
    if (typeof req.headers["content-type"] !== "string" || !/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
    const key = process.env.CONTROL_VIEW_KEY;
    if (!key || key.length < 32) return res.status(503).json({ error: "Control center is not configured" });
    if (!acceptsKey(req.body?.key, key)) return res.status(401).json({ error: "Invalid access key" });
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + createSession(key) + "; Path=/api/control; HttpOnly; Secure; SameSite=Strict; Max-Age=" + SESSION_SECONDS);
    return res.status(204).end();
}
