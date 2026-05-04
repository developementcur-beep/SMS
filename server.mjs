/**
 * Device dashboard pairing + sync API (in-memory).
 * Run: npm install && npm start
 * Default port 8765. Set PORT for hosting (e.g. Render).
 * Point both phones at the same URL (https://your-host/ or http://LAN-IP:8765/).
 */
import cors from "cors";
import express from "express";
import { randomUUID } from "crypto";

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" }));

/** @type {Map<string, Map<string, any>>} */
const registry = new Map();
/** @type {Map<string, { ownerKey: string, deviceId: string }>} */
const sessions = new Map();

function normalizeOwnerKey(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (!d) return "000000";
  if (d.length >= 6) return d.slice(-6);
  return d.padStart(6, "0");
}

function ownerMap(ownerKey) {
  const k = normalizeOwnerKey(ownerKey);
  if (!registry.has(k)) registry.set(k, new Map());
  return registry.get(k);
}

app.post("/v1/devices/register", (req, res) => {
  try {
    const deviceName = req.body?.deviceName || "Android";
    const ownerKey = normalizeOwnerKey(req.body?.ownerKey);
    const clientStableId = req.body?.clientStableId || null;
    const m = ownerMap(ownerKey);
    if (clientStableId) {
      for (const [id, d] of [...m.entries()]) {
        if (d.clientStableId === clientStableId) {
          m.delete(id);
          for (const [t, s] of [...sessions.entries()]) {
            if (s.deviceId === id) sessions.delete(t);
          }
        }
      }
    }
    const deviceId = randomUUID();
    const bearerToken = randomUUID();
    sessions.set(bearerToken, { ownerKey, deviceId });
    m.set(deviceId, {
      deviceId,
      deviceName,
      clientStableId,
      lastSeenMs: Date.now(),
      latest: {
        deviceId,
        battery: [],
        sim: [],
        location: [],
        callLogs: [],
        photos: [],
      },
    });
    res.json({
      deviceId,
      bearerToken,
      ownerId: ownerKey,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message) });
  }
});

app.get("/v1/account/devices", (req, res) => {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const sess = sessions.get(token);
  if (!sess) return res.status(401).json({ error: "unauthorized" });
  const m = ownerMap(sess.ownerKey);
  const devices = [...m.values()].map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    lastSeenMs: d.lastSeenMs,
    latest: d.latest,
  }));
  res.json({ ownerId: sess.ownerKey, devices });
});

app.get("/v1/account/devices/:deviceId/latest", (req, res) => {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const sess = sessions.get(token);
  if (!sess) return res.status(401).json({ error: "unauthorized" });
  const m = ownerMap(sess.ownerKey);
  const d = m.get(req.params.deviceId);
  if (!d) return res.status(404).json({ error: "not found" });
  res.json({ deviceId: d.deviceId, latest: d.latest });
});

app.post("/v1/samples/batch", (req, res) => {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const sess = sessions.get(token);
  if (!sess) return res.status(401).json({ error: "unauthorized" });
  const body = req.body || {};
  const m = ownerMap(sess.ownerKey);
  const d = m.get(body.deviceId);
  if (d) {
    d.lastSeenMs = Date.now();
    d.latest = { ...body };
  }
  res.json({ receivedAtMs: Date.now() });
});

app.get("/v1/network/public-ip", (req, res) => {
  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "0.0.0.0";
  res.json({ ip });
});

app.post("/v1/audio/chunk", (_req, res) => {
  res.json({ receivedAtMs: Date.now() });
});

app.get("/v1/audio/chunks", (_req, res) => {
  res.json({ chunks: [] });
});

app.get("/health", (_req, res) => res.json({ ok: true }));

const PORT = Number(process.env.PORT) || 8765;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Device dashboard API listening on http://0.0.0.0:${PORT}`);
});
