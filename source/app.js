const $ = (id) => document.getElementById(id);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder();

export const t = (en) => en;

const TEXT = {
  appTitle: "MyPowerLink Wi-Fi Energy Meter Setup",
  subPlain: "For Basic / Basic+ models (Bluetooth service A002)",
  subSecured: "For Lite / Pro models (Bluetooth service A003, encrypted)",
  hConnect: "Connect",
  lblBlePass: "Bluetooth password",
  phBlePass: "Factory password: see the leaflet",
  lblPin: "Pairing code (11 digits) or PIN (8 digits)",
  phPin: "See the device label",
  hintPin: "Needed for the first connection. Paired devices resume automatically.",
  lblSn: "Serial number (optional, read from the Bluetooth name)",
  lblShowAll: "Show all nearby Bluetooth devices (if the meter is not listed)",
  lblAutoRe: "Reconnect automatically after the device restarts",
  btnConnect: "Select device and connect",
  btnDisconnect: "Disconnect",
  btnForget: "Forget saved pairings",
  hStatus: "Device status",
  sName: "Name",
  sSn: "Serial number",
  sBle: "Bluetooth",
  sWifi: "Wi-Fi / IP",
  sFeat: "Enabled features",
  btnRefresh: "Refresh",
  hWifi: "Wi-Fi setup",
  hintWifi: "2.4 GHz networks only.",
  btnScan: "Scan for Wi-Fi",
  lblSsid: "Network name (SSID)",
  lblWifiPass: "Wi-Fi password (router password)",
  lblKeepBle: "Keep Bluetooth on after Wi-Fi connects (needed to change settings later from this page)",
  btnWifi: "Send to meter",
  hMqtt: "MQTT settings",
  hintMqtt: "All seven fields are required, 1–63 bytes each, without the | character. If the broker needs no login, enter any non-empty user name and password.",
  lblMqttHost: "Broker host",
  lblMqttPort: "Port",
  lblMqttTls: "Use TLS (MQTTS)",
  lblMqttCid: "Client ID",
  lblMqttUser: "User name",
  lblMqttPass: "Password",
  lblMqttInterval: "Publish interval (seconds)",
  hintCa: "For a broker with a private certificate, first upload its CA certificate over the device HTTP interface; see the MQTT guide.",
  btnMqttRead: "Read current settings",
  btnMqttSave: "Save only",
  btnMqttReboot: "Save and restart",
  hActions: "Device actions",
  btnLocate: "Locate (blink LED)",
  btnHttpOn: "Enable HTTP",
  btnHttpOff: "Disable HTTP",
  btnModbusTcp: "Enable Modbus TCP",
  btnRestart: "Restart",
  btnReset: "Factory reset",
  hintActions: "Restart the device after enabling a feature.",
  hBlePw: "Change Bluetooth password",
  hintBlePw: "Change the factory password on first use. Up to 16 characters.",
  lblOldPw: "Current password",
  lblNewPw: "New password",
  lblNewPw2: "Repeat new password",
  btnBlePw: "Change password",
  hModbus: "Modbus RTU (RS485)",
  lblBaud: "Baud rate",
  lblParity: "Parity / stop bits",
  lblAddr: "Slave address (1–247)",
  btnModbus: "Apply RS485 settings",
  hMeter: "Readings",
  btnMeter: "Read",
  noData: "No data yet",
  hAdvanced: "Advanced: custom command and log",
  hintCustom: "Enter one JSON command. See the developer documentation for the command list.",
  btnSend: "Send",
  btnClear: "Clear log",
  switchPage: "Open the page for other models",
};

const METER_LABELS = {
  IP: "IP / Wi-Fi state", RSSI: "Signal dBm", FW: "Firmware",
  SN: "Serial number", TP: "Product type", V: "Voltage V", I: "Current A",
  P: "Active power kW", PF: "Power factor", F: "Frequency Hz",
  FE: "Forward energy kWh", RE: "Reverse energy kWh",
};
const PHASE_BASE = { V: "Voltage V", I: "Current A", P: "Power kW", PF: "Power factor", FE: "Forward energy kWh", RE: "Reverse energy kWh" };
const TP_NAMES = { 1: "Single-phase SPM01", 2: "Single-phase SDM01_1PN", 3: "Three-phase SPM02", 4: "Three-phase SDM01_3PN", 5: "Two-channel SDM02" };
const FEATURE_BITS = [[7, "HTTP"], [9, "MQTT"], [15, "Modbus TCP"], [14, "TLS"], [11, "WebSocket"]];
const MQTT_STATE = {
  "-4": "Timeout", "-3": "Connection lost", "-2": "TCP/TLS failed",
  "-1": "Disconnected or not enabled", 0: "Connected", 1: "Protocol rejected",
  2: "Client ID rejected", 3: "Broker unavailable", 4: "Bad user name or password", 5: "Not authorized",
};

export function wifiStatus(ip) {
  const s = String(ip ?? "");
  if (s.includes(".")) return t("Online ") + s;
  const map = {
    "-1": "Connecting", 0: "Idle", 1: "Network not found", 3: "Associated, waiting for IP",
    4: "Connect failed (check password)", 5: "Connection lost", 6: "Disconnected",
  };
  if (map[s]) return map[s];
  return s ? t("State ") + s : "—";
}

const SECRET_KEYS = new Set(["pas", "pass", "old", "new", "newpas", "password", "MPS", "auth"]);
export function redact(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(redact);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEYS.has(k) && v !== "") out[k] = "******";
    else if (k === "data" && typeof v === "string" && /^(mqtt|mqtr)$/.test(obj.cmd || "")) {
      const parts = v.split("|");
      if (parts.length >= 7) parts.splice(6, parts.length - 6, "******");
      out[k] = parts.join("|");
    } else out[k] = redact(v);
  }
  return out;
}

export function log(msg, cls) {
  const box = $("log");
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${typeof msg === "string" ? msg : JSON.stringify(redact(msg))}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

export function startApp(transport) {
  const secured = transport.kind === "secured";
  const state = { device: null, ready: false, busy: false, reconnecting: false, name: "", sn: "", ble: "Not connected", ip: null, ssid: "", features: null, snapshot: null, mqtt: null };
  let queue = Promise.resolve();
  let notice = null;

  function showNotice(en, cls, link) {
    notice = { en, cls, link };
    paintNotice();
  }
  function paintNotice() {
    const el = $("notice");
    el.textContent = "";
    el.hidden = !notice;
    if (!notice) return;
    el.className = "notice " + (notice.cls || "");
    el.append(notice.en);
    if (notice.link) {
      const a = document.createElement("a");
      a.href = notice.link;
      a.textContent = " " + TEXT.switchPage;
      el.append(a);
    }
  }

  function applyLang() {
    document.documentElement.lang = "en";
    document.title = TEXT.appTitle;
    document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = TEXT[el.dataset.t]; });
    document.querySelectorAll("[data-ph]").forEach((el) => { el.placeholder = TEXT[el.dataset.ph]; });
    paintStatus();
    paintMeter();
    paintMqttState();
    paintNotice();
  }

  function paintStatus() {
    $("sName").textContent = state.name || "—";
    $("sSn").textContent = state.sn || "—";
    $("sBle").textContent = state.ble;
    $("sBle").className = state.ready ? "ok" : "";
    const wifi = state.ip == null ? "—" : wifiStatus(state.ip);
    $("sWifi").textContent = state.ssid ? `${wifi} · ${state.ssid}` : wifi;
    let feat = "—";
    if (state.features != null) {
      const on = FEATURE_BITS.filter(([bit]) => (state.features >> bit) & 1).map(([, n]) => n);
      feat = on.length ? on.join(", ") : "None";
    }
    $("sFeat").textContent = feat;
  }

  function paintMeter() {
    const body = $("meterRows");
    body.textContent = "";
    const doc = state.snapshot;
    if (!doc) {
      const tr = body.insertRow();
      const td = tr.insertCell();
      td.colSpan = 2;
      td.className = "muted";
      td.textContent = TEXT.noData;
      return;
    }
    for (const [k, v] of Object.entries(doc)) {
      if (typeof v === "object") continue;
      const phase = /^(PF|FE|RE|V|I|P)([XYZ])$/.exec(k);
      let label = k;
      if (METER_LABELS[k]) label = METER_LABELS[k];
      else if (phase) label = `${PHASE_BASE[phase[1]]} (${phase[2]})`;
      let value = String(v);
      if (k === "IP") value = wifiStatus(value);
      if (k === "TP" && TP_NAMES[value]) value = TP_NAMES[value];
      const tr = body.insertRow();
      tr.insertCell().textContent = label;
      tr.insertCell().textContent = value;
    }
  }

  function paintMqttState() {
    const el = $("mqttState");
    el.textContent = "";
    if (!state.mqtt) return;
    const d = state.mqtt;
    const lines = [];
    if (d.MF !== undefined && MQTT_STATE[String(d.MF)]) lines.push(t("State: ") + MQTT_STATE[String(d.MF)]);
    [["TP", "Data topic"], ["TC", "Command topic"], ["TR", "Response topic"], ["TM", "Metadata topic"]]
      .forEach(([k, en]) => { if (d[k]) lines.push(en + ": " + d[k]); });
    el.textContent = lines.join("\n");
  }

  function setEnabled() {
    const active = state.ready && !state.busy;
    document.querySelectorAll("[data-need]").forEach((b) => { b.disabled = !active; });
    $("btnConnect").disabled = state.busy || !!state.device?.gatt?.connected;
    $("btnDisconnect").disabled = !state.device?.gatt?.connected && !state.reconnecting;
  }

  // Device commands must be strictly serial: every user action goes through this queue.
  function run(fn) {
    queue = queue.then(async () => {
      state.busy = true;
      setEnabled();
      try {
        await fn();
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        log(msg, "bad");
        showNotice("Failed: " + msg, "bad");
      } finally {
        state.busy = false;
        setEnabled();
      }
    });
    return queue;
  }

  async function rpc(obj, timeoutMs) {
    log("→ " + JSON.stringify(redact(obj)));
    const r = await transport.rpc(obj, timeoutMs);
    log("← " + JSON.stringify(redact(r)), r.ok ? "ok" : "bad");
    if (r.event === "pas") {
      state.ble = "Connected, locked";
      paintStatus();
      throw new Error(t("Device is locked. Disconnect and reconnect with the correct Bluetooth password."));
    }
    return r;
  }

  function check(r) {
    if (!r.ok) throw new Error(t("Device replied: ") + (r.msg || "") + (r.code ? ` (${r.code})` : ""));
    return r;
  }

  async function readSnapshot() {
    check(await rpc(transport.readCommand, 8000));
    const doc = await transport.read();
    log("read " + JSON.stringify(redact(doc)));
    if (doc.ok === false) throw new Error(doc.msg || "read failed");
    state.snapshot = doc;
    if (doc.SN) state.sn = String(doc.SN);
    if (doc.IP !== undefined) state.ip = doc.IP;
    paintStatus();
    paintMeter();
    return doc;
  }

  async function readMqtt(fill) {
    const model = check(await rpc({ cmd: "model", type: 1 })).d || {};
    const mqtt = check(await rpc({ cmd: "mqttdata" })).d || {};
    state.mqtt = mqtt;
    if (model.WN) state.ssid = String(model.WN);
    if (model.MAD) {
      const m = /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*([NEO]8[12])/.exec(model.MAD);
      if (m) {
        $("mbAddr").value = m[1];
        $("mbBaud").value = m[2];
        $("mbParity").value = String({ N81: 0, E81: 1, O81: 2, N82: 3 }[m[3]]);
      }
    }
    if (fill || model.MH) {
      if (model.MH) {
        $("mqttHost").value = model.MH;
        $("mqttTls").checked = !!model.MS;
        if (model.MP) $("mqttPort").value = model.MP;
        if (model.MI) $("mqttInterval").value = Math.max(1, Math.round(model.MI / 1000));
        $("mqttUser").value = mqtt.MU || "";
      }
      if (model.MC) $("mqttCid").value = model.MC;
    }
    if (!$("mqttCid").value) $("mqttCid").value = state.name;
    paintStatus();
    paintMqttState();
  }

  async function refreshAll() {
    const fm = await rpc({ cmd: "getFunctionMap" });
    if (fm.ok) state.features = Number((fm.d || {}).functionMap);
    await readMqtt(false);
    await readSnapshot();
  }

  async function open() {
    state.ble = "Connecting…";
    paintStatus();
    await transport.open(state.device, {
      password: $("blePass") ? $("blePass").value : "",
      pin: $("pin") ? $("pin").value : "",
      sn: $("sn") ? $("sn").value : "",
    });
    state.ready = true;
    state.ble = secured ? "Connected (encrypted)" : "Connected, unlocked";
    notice = null;
    paintNotice();
    paintStatus();
  }

  function markDisconnected() {
    state.ready = false;
    state.ble = "Disconnected";
    paintStatus();
    setEnabled();
  }

  let wantLink = false;
  async function reconnect() {
    if (state.reconnecting) return;
    state.reconnecting = true;
    setEnabled();
    for (let i = 1; i <= 12 && wantLink && $("autoRe").checked; i++) {
      await sleep(i === 1 ? 4000 : 2500);
      if (!wantLink) break;
      log(t("Reconnecting ") + i + "/12");
      let done = false;
      await (queue = queue.then(async () => {
        try {
          state.busy = true;
          await open();
          done = true;
          await refreshAll();
          showNotice("Reconnected.", "ok");
        } catch (e) {
          log(String(e.message || e), "bad");
          if (!done) markDisconnected();
        } finally {
          state.busy = false;
          setEnabled();
        }
      }));
      if (done) break;
    }
    state.reconnecting = false;
    if (!state.ready && wantLink) showNotice("Could not reconnect. Use “Select device and connect”.", "warn");
    setEnabled();
  }

  function onDisconnected() {
    transport.reset();
    const was = state.ready;
    markDisconnected();
    log(t("Bluetooth disconnected"), "bad");
    if (was && wantLink && $("autoRe").checked) reconnect();
  }

  async function connect() {
    if (!navigator.bluetooth) throw new Error(t("This browser does not support Web Bluetooth."));
    let device;
    try {
      device = await navigator.bluetooth.requestDevice($("showAll").checked
        ? { acceptAllDevices: true, optionalServices: [transport.service] }
        : { filters: [{ namePrefix: "SDM" }, { namePrefix: "SPM" }], optionalServices: [transport.service] });
    } catch (e) {
      if (e.name === "NotFoundError") { log(t("No device selected")); return; }
      throw e;
    }
    if (state.device && state.device !== device) state.device.removeEventListener("gattserverdisconnected", onDisconnected);
    Object.assign(state, { device, name: device.name || "", sn: "", ip: null, ssid: "", features: null, snapshot: null, mqtt: null });
    ["ssid", "wifiPass", "mqttHost", "mqttCid", "mqttUser", "mqttPass"].forEach((id) => { $(id).value = ""; });
    $("wifiList").textContent = "";
    paintMeter();
    paintMqttState();
    device.removeEventListener("gattserverdisconnected", onDisconnected);
    device.addEventListener("gattserverdisconnected", onDisconnected);
    wantLink = false;
    try {
      await open();
    } catch (e) {
      try { device.gatt.disconnect(); } catch { /* already gone */ }
      markDisconnected();
      if (e.wrongService) {
        showNotice("This device is not a model supported by this page.", "warn", transport.otherPage);
        return;
      }
      throw e;
    }
    wantLink = true;
    await refreshAll();
  }

  function disconnect() {
    wantLink = false;
    if (state.device?.gatt?.connected) state.device.gatt.disconnect();
    transport.reset();
    markDisconnected();
  }

  function mqttData() {
    const fields = [
      ["mqttHost", TEXT.lblMqttHost], ["mqttCid", TEXT.lblMqttCid], null, ["mqttPort", TEXT.lblMqttPort],
      ["mqttInterval", TEXT.lblMqttInterval], ["mqttUser", TEXT.lblMqttUser], ["mqttPass", TEXT.lblMqttPass],
    ];
    const values = fields.map((f) => {
      if (!f) return $("mqttTls").checked ? "1" : "0";
      const [id, label] = f;
      const v = id === "mqttPass" ? $(id).value : $(id).value.trim();
      const bytes = enc.encode(v).length;
      if (bytes < 1 || bytes > 63 || v.includes("|")) {
        throw new Error(`"${label}" must be 1-63 bytes without |`);
      }
      return v;
    });
    const port = Number(values[3]);
    if (!/^\d+$/.test(values[3]) || port < 1 || port > 65535) throw new Error(t("Port must be 1–65535"));
    if (!/^\d+$/.test(values[4]) || Number(values[4]) < 1) throw new Error(t("Interval must be a whole number of seconds, at least 1"));
    return values.join("|");
  }

  async function saveMqtt(cmd) {
    const obj = { cmd, data: mqttData() };
    if (transport.wireSize(obj) > 512) {
      throw new Error(t("Settings are too long for one Bluetooth write (512 bytes). Shorten the host, client ID or credentials."));
    }
    check(await rpc(obj, 15000));
    if (cmd === "mqtr") showNotice("MQTT settings saved. The device is restarting.", "ok");
    else showNotice("MQTT settings saved. Restart the device to apply.", "ok");
  }

  async function sendWifi() {
    const ssid = $("ssid").value;
    const pass = $("wifiPass").value;
    if (!ssid) throw new Error(t("Enter the network name"));
    if (enc.encode(ssid).length > 64 || enc.encode(pass).length > 64) throw new Error(t("SSID and password are limited to 64 bytes"));
    const obj = { cmd: "wifi", ssid, pass };
    if (secured) obj.enableble = $("keepBle").checked;
    check(await rpc(obj, 25000));
    state.ssid = ssid;
    showNotice("Accepted. The meter is joining the router…");
    for (let i = 0; i < 15; i++) {
      await sleep(2000);
      const doc = await readSnapshot();
      if (String(doc.IP).includes(".")) {
        showNotice("Connected. Device IP: " + doc.IP, "ok");
        return;
      }
    }
    showNotice("No IP after 30 seconds. Check the password and signal (2.4 GHz only) and try again.", "warn");
  }

  async function scanWifi() {
    check(await rpc({ cmd: "wifiscan" }));
    let r;
    for (let i = 0; i < 4; i++) {
      await sleep(i ? 2500 : 4000);
      r = await rpc({ cmd: "getwifilist" });
      if (r.ok || r.code !== 1044) break;
    }
    check(r);
    const list = $("wifiList");
    list.textContent = "";
    String((r.d || {}).list || "").split(",").filter(Boolean).forEach((item) => {
      const i = item.lastIndexOf("|");
      const name = i < 0 ? item : item.slice(0, i);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wifi-item";
      const label = document.createElement("span");
      label.textContent = name;
      const rssi = document.createElement("span");
      rssi.className = "muted";
      rssi.textContent = i < 0 ? "" : item.slice(i + 1) + " dBm";
      b.append(label, rssi);
      b.onclick = () => { $("ssid").value = name; };
      list.append(b);
    });
  }

  async function simple(obj, en) {
    check(await rpc(obj));
    showNotice(en, "ok");
  }

  async function changeBlePassword() {
    const old = $("oldPw").value;
    const next = $("newPw").value;
    if (!old || !next) throw new Error(t("Enter the current and new password"));
    if (next !== $("newPw2").value) throw new Error(t("The new passwords do not match"));
    if (enc.encode(next).length > 16) throw new Error(t("New password is limited to 16 characters"));
    check(await rpc({ cmd: "blepassword", old, new: next }));
    $("blePass").value = next;
    ["oldPw", "newPw", "newPw2"].forEach((id) => { $(id).value = ""; });
    showNotice("Bluetooth password changed. Keep a record of it.", "ok");
  }

  async function sendCustom() {
    let obj;
    try { obj = JSON.parse($("custom").value); } catch { throw new Error(t("Not valid JSON")); }
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || typeof obj.cmd !== "string") throw new Error(t("A JSON object with cmd is required"));
    if (obj.cmd === "checkota" || (obj.cmd === "startota" && !String(obj.url || "").trim())) {
      throw new Error(t("Use startota with the firmware url provided by your supplier."));
    }
    if (transport.wireSize(obj) > 512) throw new Error(t("Command exceeds 512 bytes"));
    await rpc(obj, 25000);
  }

  $("btnConnect").onclick = () => run(connect);
  $("btnDisconnect").onclick = disconnect;
  if (secured) {
    $("btnForget").onclick = () => {
      transport.forget();
      showNotice("Saved pairings removed from this browser.", "ok");
    };
  } else {
    $("btnBlePw").onclick = () => run(changeBlePassword);
  }
  $("btnRefresh").onclick = () => run(refreshAll);
  $("btnScan").onclick = () => run(scanWifi);
  $("btnWifi").onclick = () => run(sendWifi);
  $("btnMqttRead").onclick = () => run(() => readMqtt(true));
  $("btnMqttSave").onclick = () => run(() => saveMqtt("mqtt"));
  $("btnMqttReboot").onclick = () => run(() => saveMqtt("mqtr"));
  $("mqttTls").onchange = () => {
    const port = $("mqttPort");
    if ($("mqttTls").checked && port.value === "1883") port.value = "8883";
    else if (!$("mqttTls").checked && port.value === "8883") port.value = "1883";
  };
  $("btnLocate").onclick = () => run(() => simple({ cmd: "location" }, "The LED is blinking."));
  $("btnHttpOn").onclick = () => run(() => simple({ cmd: "enablehttp", enable: true }, "HTTP enabled. Restart to apply."));
  $("btnHttpOff").onclick = () => run(() => simple({ cmd: "enablehttp", enable: false }, "HTTP disabled."));
  $("btnModbusTcp").onclick = () => run(() => simple({ cmd: "enablemodbustcp", enable: true }, "Modbus TCP enabled. Restart to apply."));
  $("btnRestart").onclick = () => run(() => simple({ cmd: "restart" }, "The device is restarting."));
  $("btnReset").onclick = () => {
    if (!confirm(t("Factory reset erases all settings and restarts. Continue?"))) return;
    run(async () => {
      await simple({ cmd: "reset" }, "Factory reset done. The device is restarting.");
      wantLink = false;
      if (secured) transport.forget(state.sn);
    });
  };
  $("btnModbus").onclick = () => run(() => {
    const baud = Number($("mbBaud").value);
    const address = Number($("mbAddr").value);
    const parityStop = Number($("mbParity").value);
    if (!Number.isInteger(address) || address < 1 || address > 247) throw new Error(t("Address must be 1–247"));
    return simple({ cmd: "modbus", baud, parityStop, address }, "RS485 settings applied.");
  });
  $("btnMeter").onclick = () => run(readSnapshot);
  $("btnSend").onclick = () => run(sendCustom);
  $("btnClear").onclick = () => { $("log").textContent = ""; };
  if (!window.isSecureContext) showNotice("Open this page over HTTPS (or localhost); the browser blocks Bluetooth otherwise.", "warn");
  else if (!navigator.bluetooth) showNotice("Web Bluetooth is not available. Use Chrome or Edge on Android or a computer.", "warn");
  applyLang();
  setEnabled();
}
