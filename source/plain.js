import { startApp, sleep, t, log } from "./app.js";

const SERVICE = "0000a002-0000-1000-8000-00805f9b34fb";
const WRITE = "0000c303-0000-1000-8000-00805f9b34fb";
const READ = "0000c304-0000-1000-8000-00805f9b34fb";
const NOTIFY = "0000c305-0000-1000-8000-00805f9b34fb";
const enc = new TextEncoder();
const dec = new TextDecoder();

let writeCh = null, readCh = null, notifyCh = null, pending = [];

function onNotify(ev) {
  const text = dec.decode(ev.target.value);
  try { pending.push(JSON.parse(text)); } catch { log("notify: non-JSON data ignored", "bad"); }
}

async function rpc(obj, timeoutMs = 12000) {
  if (!writeCh) throw new Error(t("Not connected"));
  pending = [];
  await writeCh.writeValueWithResponse(enc.encode(JSON.stringify(obj)));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const i = pending.findIndex((p) => p.event === obj.cmd || p.event === "pas");
    if (i >= 0) return pending.splice(i, 1)[0];
    if (!writeCh) throw new Error(t("Connection lost"));
    await sleep(60);
  }
  throw new Error(t("Timed out waiting for: ") + obj.cmd);
}

const transport = {
  kind: "plain",
  service: SERVICE,
  otherPage: "ble-secured.html",
  readCommand: { cmd: "read", continue: true },
  rpc,
  wireSize: (obj) => enc.encode(JSON.stringify(obj)).length,
  async read() {
    return JSON.parse(dec.decode(await readCh.readValue()));
  },
  reset() {
    writeCh = null;
    readCh = null;
    notifyCh?.removeEventListener("characteristicvaluechanged", onNotify);
    notifyCh = null;
  },
  async open(device, { password }) {
    if (!password) throw new Error(t("Enter the Bluetooth password"));
    this.reset();
    const server = await device.gatt.connect();
    let service;
    try {
      service = await server.getPrimaryService(SERVICE);
    } catch (e) {
      if (e.name === "NotFoundError") e.wrongService = true;
      throw e;
    }
    writeCh = await service.getCharacteristic(WRITE);
    readCh = await service.getCharacteristic(READ);
    notifyCh = await service.getCharacteristic(NOTIFY);
    notifyCh.addEventListener("characteristicvaluechanged", onNotify);
    await notifyCh.startNotifications();
    const r = await rpc({ cmd: "pass", pas: password, continue: true }, 8000);
    if (!r.ok) throw new Error(t("Unlock failed, check the Bluetooth password (") + (r.msg || "") + t(")"));
  },
};

startApp(transport);
