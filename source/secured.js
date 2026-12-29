import {
  ProtocolError, ROUND1_CHUNK_LEN, PROTOCOL_VERSION_FALLBACK,
  EcJpakeClient, derivePinKey, deriveLtk, deriveSessionKey,
  deriveNonceBase, SessionState, encryptEnvelope, decryptEnvelope,
  randomClientNonce, inferSn, pinFromManualPairingCode, bytesToHex, hexToBytes, b64encode, b64decode,
} from "./secured-crypto.js";
import { startApp, sleep, t, log } from "./app.js";

const UUID = {
  service: "0000a003-0000-1000-8000-00805f9b34fb",
  write: "0000c313-0000-1000-8000-00805f9b34fb",
  read: "0000c314-0000-1000-8000-00805f9b34fb",
  notify: "0000c315-0000-1000-8000-00805f9b34fb",
};
const CACHE_KEY = "wemPairingsV1";
const enc = new TextEncoder();
const dec = new TextDecoder();

let writeCh = null, readCh = null, notifyCh = null;
let session = null, sn = "", queue = [];

function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; }
}
function saveLtk(key, ver, ltkHex) {
  const c = loadCache();
  c[key] = { protocol_version: ver, ltk_hex: ltkHex };
  localStorage.setItem(CACHE_KEY, JSON.stringify(c));
}
function forget(key) {
  if (!key) return localStorage.removeItem(CACHE_KEY);
  const c = loadCache();
  delete c[key];
  localStorage.setItem(CACHE_KEY, JSON.stringify(c));
}

function onNotify(ev) {
  queue.push(dec.decode(ev.target.value));
}

async function waitRaw(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!queue.length) {
    if (!writeCh) throw new Error(t("Connection lost"));
    if (Date.now() > deadline) throw new Error(t("Timed out waiting for the device"));
    await sleep(40);
  }
  return queue.shift();
}

async function writeJson(obj) {
  if (!writeCh) throw new Error(t("Not connected"));
  await writeCh.writeValueWithResponse(enc.encode(JSON.stringify(obj)));
}

async function waitEvent(eventName, { timeoutMs = 15000, allowEncrypted = true } = {}) {
  while (true) {
    const raw = await waitRaw(timeoutMs);
    let doc;
    try { doc = JSON.parse(raw); } catch { continue; }
    if (allowEncrypted && session && doc.nonce != null && doc.ct && doc.tag) {
      doc = decryptEnvelope(session, doc);
    }
    if (doc.event === "secure" && doc.ok === false) return doc;
    if (doc.event === eventName) return doc;
  }
}

async function rpcPlain(obj, timeoutMs = 12000) {
  queue.length = 0;
  await writeJson(obj);
  return waitEvent(obj.cmd, { timeoutMs, allowEncrypted: false });
}

async function rpcSecure(obj, timeoutMs = 20000) {
  if (!session) throw new ProtocolError(t("Secure session not ready"));
  queue.length = 0;
  await writeJson(encryptEnvelope(session, obj));
  const r = await waitEvent(obj.cmd, { timeoutMs, allowEncrypted: true });
  if (r.event === "secure") {
    session = null;
    forget(sn);
    throw new ProtocolError(t("Secure session rejected. Disconnect and connect again."));
  }
  return r;
}

async function sendRound1(clientNonceHex, clientRound1B64) {
  if (clientRound1B64.length <= ROUND1_CHUNK_LEN) {
    queue.length = 0;
    await writeJson({ cmd: "ble-crypto-jpake-round1", client_nonce: clientNonceHex, client_round1: clientRound1B64 });
  } else {
    const parts = [];
    for (let i = 0; i < clientRound1B64.length; i += ROUND1_CHUNK_LEN) parts.push(clientRound1B64.slice(i, i + ROUND1_CHUNK_LEN));
    queue.length = 0;
    for (let idx = 0; idx < parts.length; idx++) {
      await writeJson({
        cmd: "ble-crypto-jpake-round1",
        client_nonce: clientNonceHex,
        part_idx: idx,
        part_total: parts.length,
        client_round1_part: parts[idx],
      });
      if (idx + 1 < parts.length) {
        const ack = await waitEvent("ble-crypto-jpake-round1", { allowEncrypted: false });
        if (!ack.ok) throw new ProtocolError("round1 upload: " + (ack.msg || ""));
        if ((ack.d || {}).status !== "continue") throw new ProtocolError("unexpected round1 chunk ack");
      }
    }
  }
  const first = await waitEvent("ble-crypto-jpake-round1", { timeoutMs: 25000, allowEncrypted: false });
  if (!first.ok) throw new ProtocolError("round1 failed: " + (first.msg || ""));
  const data = first.d || {};
  const deviceNonce = String(data.device_nonce || "");
  if (!deviceNonce) throw new ProtocolError("device_nonce missing");
  if (data.server_round1) return [deviceNonce, String(data.server_round1)];
  if (!data.server_round1_part) throw new ProtocolError("unexpected round1 response");
  const parts = {};
  parts[Number(data.part_idx || 0)] = String(data.server_round1_part);
  const total = Number(data.part_total || 0);
  while (Object.keys(parts).length < total) {
    await writeJson({ cmd: "ble-crypto-jpake-round1", client_nonce: clientNonceHex, fetch_next: true });
    const chunk = await waitEvent("ble-crypto-jpake-round1", { allowEncrypted: false });
    if (!chunk.ok) throw new ProtocolError("round1 chunk fail");
    const d = chunk.d || {};
    parts[Number(d.part_idx)] = String(d.server_round1_part);
  }
  return [deviceNonce, Array.from({ length: total }, (_, i) => parts[i]).join("")];
}

function startSession(ver, ltk, deviceNonce, clientNonce) {
  session = new SessionState({
    protocolVersion: ver, sn, clientNonce, deviceNonce, ltk,
    sessionKey: deriveSessionKey(ltk, deviceNonce, clientNonce, sn, ver),
    txNonceBase: deriveNonceBase(clientNonce, deviceNonce, "ccm-rx-nonce"),
    rxNonceBase: deriveNonceBase(deviceNonce, clientNonce, "ccm-tx-nonce"),
  });
}

async function fullHandshake(pin, ver) {
  const jpake = new EcJpakeClient(derivePinKey(pin, sn, ver));
  const clientNonce = randomClientNonce();
  const [deviceNonceHex, serverR1B64] = await sendRound1(bytesToHex(clientNonce), b64encode(jpake.writeRound1()));
  jpake.readRound1(b64decode(serverR1B64));
  const r2 = b64encode(jpake.writeRound2());
  queue.length = 0;
  await writeJson({ cmd: "ble-crypto-jpake-round2", client_round2: r2 });
  const resp = await waitEvent("ble-crypto-jpake-round2", { timeoutMs: 25000, allowEncrypted: false });
  if (!resp.ok) throw new ProtocolError("round2 failed: " + (resp.msg || ""));
  const serverR2 = String((resp.d || {}).server_round2 || "");
  if (!serverR2) throw new ProtocolError("server_round2 missing");
  jpake.readRound2(b64decode(serverR2));
  const deviceNonce = hexToBytes(deviceNonceHex);
  const ltk = deriveLtk(jpake.deriveSharedKey(), deviceNonce, clientNonce, sn, ver);
  startSession(ver, ltk, deviceNonce, clientNonce);
  saveLtk(sn, ver, bytesToHex(ltk));
}

async function resumeFromLtk(ver, ltk) {
  const clientNonce = randomClientNonce();
  queue.length = 0;
  await writeJson({ cmd: "ble-crypto-session-nonce", client_nonce: bytesToHex(clientNonce) });
  const resp = await waitEvent("ble-crypto-session-nonce", { allowEncrypted: false });
  if (!resp.ok) throw new ProtocolError("session resume failed: " + (resp.msg || ""));
  const deviceNonceHex = String((resp.d || {}).device_nonce || "");
  if (!deviceNonceHex) throw new ProtocolError("device_nonce missing");
  startSession(ver, ltk, hexToBytes(deviceNonceHex), clientNonce);
}

async function openSecureChannel(pinInput) {
  const verResp = await rpcPlain({ cmd: "ble-crypto-ver" }, 15000);
  if (!verResp.ok) throw new ProtocolError("ble-crypto-ver: " + (verResp.msg || ""));
  const ver = String((verResp.d || {}).ver || PROTOCOL_VERSION_FALLBACK);
  let step = Number((verResp.d || {}).step || 0);
  log(`ver=${ver} step=${step}`);
  if (step === 1) {
    await rpcPlain({ cmd: "ble-crypto-reset" });
    const again = await rpcPlain({ cmd: "ble-crypto-ver" });
    step = Number((again.d || {}).step || 0);
  }
  if (step === 0) {
    if (!pinInput.trim()) throw new ProtocolError(t("Enter the pairing code or PIN from the device label"));
    let pin;
    try {
      pin = pinFromManualPairingCode(pinInput);
    } catch {
      throw new ProtocolError(t("Enter the 11-digit pairing code (or 8-digit PIN) exactly as on the label."));
    }
    try {
      await fullHandshake(pin, ver);
    } catch (e) {
      throw new ProtocolError(t("Secure pairing failed, check the pairing code / PIN (") + e.message + t(")"));
    }
  } else if (step === 2) {
    const cached = loadCache()[sn];
    if (!cached?.ltk_hex) {
      throw new ProtocolError(t("This meter is already paired with another phone or computer. Factory reset it as described in the product manual, then connect again."));
    }
    await resumeFromLtk(cached.protocol_version || ver, hexToBytes(cached.ltk_hex));
  } else if (step === 3) {
    throw new ProtocolError(t("The device still holds an old session. Disconnect and connect again."));
  } else {
    throw new ProtocolError("unsupported step " + step);
  }
}

const transport = {
  kind: "secured",
  service: UUID.service,
  otherPage: "ble-plain.html",
  readCommand: { cmd: "read" },
  rpc: rpcSecure,
  forget,
  wireSize(obj) {
    const plain = enc.encode(JSON.stringify(obj)).length;
    const envelope = { nonce: session ? session.txCounter : 1, ct: "A".repeat(4 * Math.ceil(plain / 3)), tag: "A".repeat(24) };
    return JSON.stringify(envelope).length;
  },
  async read() {
    const raw = await readCh.readValue();
    let doc = JSON.parse(dec.decode(raw));
    if (doc.nonce != null && doc.ct && doc.tag) doc = decryptEnvelope(session, doc);
    return doc;
  },
  reset() {
    session = null;
    writeCh = null;
    readCh = null;
    notifyCh?.removeEventListener("characteristicvaluechanged", onNotify);
    notifyCh = null;
    queue = [];
  },
  async open(device, { pin, sn: snInput }) {
    this.reset();
    const server = await device.gatt.connect();
    await sleep(400);
    let service;
    try {
      service = await server.getPrimaryService(UUID.service);
    } catch (e) {
      if (e.name === "NotFoundError") e.wrongService = true;
      throw e;
    }
    writeCh = await service.getCharacteristic(UUID.write);
    readCh = await service.getCharacteristic(UUID.read);
    notifyCh = await service.getCharacteristic(UUID.notify);
    notifyCh.addEventListener("characteristicvaluechanged", onNotify);
    await notifyCh.startNotifications();
    await sleep(300);
    queue.length = 0;
    sn = inferSn(snInput, device.name);
    await openSecureChannel(pin);
  },
};

startApp(transport);
