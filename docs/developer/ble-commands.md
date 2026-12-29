# MyPowerLink Energy Meter BLE Business Command Reference (shared by plaintext and secured channels)

Applies to: plaintext BLE (service `A002`, Basic / Basic+) and secured BLE (service `A003`, Lite / Pro)

**This page is the single source of truth for the business JSON**: provisioning and device commands, snapshot fields, and business error codes. After the transport layer is removed, the business JSON of both BLE channels is **identical**, so it is maintained only here. The transport layer (UUIDs, unlock / handshake, encrypted envelope, reconnect) lives in each channel document.

| Your device | Read first (transport) | Then (business layer) |
|-------------|------------------------|-----------------------|
| Basic / Basic+ (service `A002`) | [Plaintext BLE API](ble-plaintext.md) | this page |
| Lite / Pro (service `A003`) | [Secured BLE API](ble-secured.md) | this page |

For system integrators and developers. Command names, field names and device `msg` strings are kept in English exactly as the device returns them.

---

## 1. Conventions

### 1.1 Requests and responses

A request is one JSON object. `cmd` is required on every request; other fields depend on the command. Response:

| Field | Type | Meaning |
|-------|------|---------|
| `ok` | boolean | success or not |
| `msg` | string | English text, compare verbatim |
| `event` | string | normally equals the request `cmd` |
| `code` | integer | **failures only**, see Section 6 |
| `d` | object | only on query commands |

Match rule: a reply is yours and successful when `resp.event == cmd` and `resp.ok == true`. Each channel has one kind of "reply that is not for your command" you must recognise: `event == "pas"` on plaintext (not unlocked) and `event == "secure"` on secured (envelope-layer failure). See each channel document for handling.

**Commands are strictly serial**: write one, wait for its reply, then write the next. Suggested timeouts: 8–15 s for most commands; 20 s for `wifi`; 25 s for `startota`.

### 1.2 Differences between the two channels (this is all of them)

| Item | Plaintext BLE (`A002`) | Secured BLE (`A003`) |
|------|------------------------|----------------------|
| Gate | `cmd=pass` + BLE password | `ble-crypto-*` handshake (PIN + SN) |
| Write | JSON written directly to `C303` | same JSON encrypted into `{nonce,ct,tag}` and written to `C313` |
| Reply | `C305` notification, plaintext | `C315` notification, envelope; **after decryption** identical to plaintext |
| Snapshot read | `C304` GATT Read, plaintext | `C314` GATT Read, may be an envelope; decrypt, then parse |
| Trigger snapshot | `{"cmd":"read","continue":true}` | `{"cmd":"read"}` |
| Channel-only commands | `pass`, `blepassword`, `resetauth` | `ble-crypto-ver`, `ble-crypto-reset`, `ble-crypto-jpake-round1`, `ble-crypto-jpake-round2`, `ble-crypto-session-nonce` |
| After reboot / disconnect | `pass` again | `step=2`: resume with LTK; otherwise J-PAKE again |

Apart from this table, every command, field, value and error code on this page is the same for both channels.

### 1.3 Model differences

Models do not support exactly the same commands; an unsupported command fails — some reply `unsupported`, some `unknow cmd` (1015). For example, a model without LAN TLS has no `enablehttps`. **Clients must act on `ok` / `msg` and must not assume every device has every command.** Product identity comes from the advertised name and `TP` / `SN` in the snapshot.

---

## 2. Wi-Fi provisioning (business commands)

A meter usually has no router credentials out of the box. First complete **unlock (plaintext) or the secure handshake (secured)** for your channel, then send the **2.4 GHz** SSID and router password. Once joined, HTTP / MQTT / Modbus TCP etc. become available.

The commands below are identical on both channels (on the secured channel, wrap the JSON in the encrypted envelope first).

### 2.1 (Optional) scan for nearby Wi-Fi

```json
{"cmd":"wifiscan"}
```

Success: `msg=scan started`. If a scan is already running: `scan busy` / 1043, try again in a few seconds. Wait **3–8 seconds**, then:

```json
{"cmd":"getwifilist"}
```

```json
{"ok":true,"msg":"","event":"getwifilist","d":{"list":"OfficeWiFi|-45,Home|-72"}}
```

`d.list`: comma-separated, each item is `ssid|rssi` (integer dBm, closer to 0 is stronger), at most 10 items, sorted by strength, duplicate names keep only the strongest. If not ready: `scan not ready` / 1044, wait 2–3 s and retry.

### 2.2 Send SSID and password

```json
{"cmd":"wifi","ssid":"OfficeWiFi","pass":"router-password"}
```

| Field | Limit |
|-------|-------|
| `ssid` | Required, ≤ 64 |
| `pass` | ≤ 64; an empty string for open networks |
| `enableble` | Optional boolean. Meaningful only on firmware with secured BLE (Lite / Pro): when on, the device **keeps** the application GATT service and the service UUID in advertising after Wi-Fi is connected; when off, the device withdraws the application GATT once Wi-Fi is up. Persisted across power cycles, cleared by factory reset; omit to keep the stored value |
| `enablehttps` | Optional boolean. **Pro only**: persistently enables LAN HTTPS (443) after provisioning, effective after a restart; omit to keep the stored value; ignored on non-Pro |

Success: `{"ok":true,"msg":"WIFI successfully","event":"wifi"}`. This means the meter **accepted the credentials and started connecting to the router**; it does not mean an IP has been obtained yet. Missing fields: 1018; too long: 1019.

### 2.3 Confirm it is online

```json
{"cmd":"read"}
```

On the plaintext channel send `{"cmd":"read","continue":true}`. After `ok=true`, GATT Read the snapshot characteristic (`C304` on plaintext; `C314` on secured, decrypt first) and look at `IP`:

| `IP` | Meaning |
|------|---------|
| An IPv4 address such as `192.168.x.x` | **Online, provisioning succeeded** |
| `-1` | Just sent, state unknown |
| `0` | Idle |
| `1` | SSID not found (wrong name, not 2.4 GHz, too far away) |
| `3` | Associated (normally becomes an IPv4 address very soon) |
| `4` / `5` / `6` | Failed / lost / disconnected (a wrong password is the most common cause) |

After provisioning, read every 2 s for about 30 s at most.

Steps:

1. `wifiscan`; the reply is `scan started`.
2. Wait 3–8 s, send `getwifilist` and pick a network from `d.list`.
3. Send `wifi` with SSID and password; the reply is `WIFI successfully`.
4. Every 2 s send `read` and read the snapshot characteristic, for about 30 s at most, until `IP` is an IPv4 address.

### 2.4 Suggested UI copy

Title "Connect meter to Wi-Fi"; SSID field "2.4 GHz network name"; password field "Router password (not the BLE password / PIN)"; primary button "Send to meter"; secondary button "Scan nearby Wi-Fi" (only after unlock / secure handshake).

---

## 3. Command reference

Send once the channel is ready (plaintext: `pass` done; secured: `step=3`). `event` equals `cmd` by default.

### 3.1 Device control

| cmd | Request | Success `msg` | Note |
|-----|---------|---------------|------|
| `restart` | `{"cmd":"restart"}` | `restart received` | GATT then drops; reconnect per [plaintext 4.5](ble-plaintext.md) / [secured 4.10](ble-secured.md) |
| `location` | `{"cmd":"location"}` | `location received` | The LED blinks at about 4 Hz for 15 s so you can find the meter on site |
| `zero` | `{"cmd":"zero"}` | `zero received` | **Clears accumulated energy, cannot be undone** |
| `reset` | `{"cmd":"reset"}` | `reset received` | Clears the configuration and restarts |
| `deviceName` | `{"cmd":"deviceName","name":"RoomMeter01"}` | `deviceName yes` | `name` ≤ 30; longer returns 1027 |

### 3.2 Queries

**`model`**, configuration snapshot:

```json
{"cmd":"model","type":1}
```

```json
{"ok":true,"msg":"","event":"model","d":{"WN":"OfficeWiFi","WPN":"EnergySensor-SDM01_3PN_01-AABBCCDDEEFF","MH":"","MF":false,"MP":0,"MC":"","MI":5000,"MS":false,"LSM":0,"UI":5000,"MAD":"5 / 9600 / N81"}}
```

See Appendix C for the short keys. The set of keys differs slightly between models: handle them by "does the key exist".

**`getFunctionMap`**, enabled communication features:

```json
{"cmd":"getFunctionMap"}
```

```json
{"ok":true,"msg":"","event":"getFunctionMap","d":{"functionMap":32896}}
```

`32896` = `32768 + 128`, meaning Modbus TCP (bit 15) and HTTP (bit 7) are enabled. See Appendix B for the bits.

**`mqttdata`**:

```json
{"ok":true,"msg":"","event":"mqttdata","d":{"TP":"SDM01_3PN/AABBCCDDEEFF/data","TC":"SDM01_3PN/AABBCCDDEEFF/cmd","TR":"SDM01_3PN/AABBCCDDEEFF/cdata","TM":"SDM01_3PN/AABBCCDDEEFF/mdata","MU":"","MPS":""}}
```

`TP/TC/TR/TM` are the four topics (the defaults contain the model and serial number); `MU` / `MPS` are the MQTT credentials. The response above is from a device with MQTT not enabled, and **it has no `MF` key**; only devices with MQTT enabled add `MF`, for example `"MF":0`. Handle it by "does the key exist".

`MF` (when MQTT is enabled): `-4` timeout, `-3` connection lost, `-2` TCP/TLS failure, `-1` disconnected, `0` connected, `1` protocol rejected, `2` ClientId rejected, `3` broker unavailable, `4` bad credentials, `5` not authorized. Some firmware returns `-1` when MQTT is not enabled, others omit `MF` entirely, so also check whether MQTT has been configured. **Note: `MF` in `model` is a boolean; do not mix it up with the numeric status code here.**

### 3.3 LAN protocol switches

| cmd | Purpose | Success `msg` |
|-----|---------|---------------|
| `enablehttp` | Plain HTTP on `:80`. `enable` omitted or `true` = on, `false` = off | `http yes` / `http off` |
| `enablewebsocket` | WebSocket switch. Use it only to turn WebSocket off: `{"cmd":"enablewebsocket","enable":false}` | `websocket yes` |
| `enablemodbustcp` | Modbus TCP | `modbus tcp yes` |
| `enabletls` | TLS feature bit | `tls yes` |
| `enablehttps` | LAN HTTPS (some models only) | `https yes` / `https off` |

```json
{"cmd":"enablehttp","enable":true}
```

These commands **only save the configuration**. They do not drop BLE and do not restart the device by themselves. The device has limited memory, and toggling communication channels repeatedly fragments it, so:

- **After changing the switches, send a single `{"cmd":"restart"}`** and reconnect per [plaintext 4.5](ble-plaintext.md) / [secured 4.10](ble-secured.md);
- After `enablehttp` is turned on, `:80` only starts listening after a restart; turning it off stops it immediately;
- Do not toggle channels frequently at run time, and do not enable several memory-hungry channels at once (see `functionMap error` below).

Use the `enable*` commands above to switch features; exceeding the number of channels that may be on returns `functionMap error` (1014).

### 3.4 MQTT

```json
{"cmd":"mqtt","data":"broker.example.com|dev01|1|8883|5|user|pwd"}
```

`data` = `host|clientid|ssl|port|interval|username|password`. `ssl`: `1` TLS, `0` plaintext. `interval` is in **seconds**; after saving it appears in `model` as `MI` in **milliseconds**. Success: `MQTT successfully`.

- `mqtt`: saves only, **no restart**.
- `mqtr`: same parameters, saves and then **restarts**.
- Empty `data`: `Error mqtt data empty!` / 1021.

```json
{"cmd":"topic1","topic_post":"dev/up","topic_set":"dev/down"}
{"cmd":"topic2","topic_response":"dev/resp","topic_metadata":"dev/meta"}
```

To use your own CA certificate for MQTT, see the MQTTS section of [MQTT](../03-mqtt.md).

### 3.5 Modbus 485 and firmware update

```json
{"cmd":"modbus","baud":9600,"parityStop":0,"address":1}
```

Success: `modbus yes`. `parityStop`: `0` = N81, `1` = E81, `2` = O81, `3` = N82 (no parity, 2 stop bits). The current RS485 settings are in `model.d.MAD`, for example `"5 / 9600 / N81"` (address / baud / parity).

**Firmware update** (manual, with a `url` from your supplier):

| cmd | Request | Description |
|-----|---------|-------------|
| `startota` | `{"cmd":"startota","url":"<firmware URL>"}` | Starts the update and returns at once. `url` is required and comes from your supplier; `reboot` is optional (default `1`), with `0` the device does not restart afterwards |
| `otaprogress` | `{"cmd":"otaprogress"}` | Query progress, read-only |

Success reply: `{"ok":true,"msg":"startota yes","event":"startota"}`. The update runs in the background; do not cut the power.

`otaprogress` response (no update running):

```json
{"ok":true,"msg":"","event":"otaprogress","d":{"otaprogress":0,"otastatus":-1,"otastatusText":"idle","reboot":1,"version":"1.0.0"}}
```

| `otastatus` | `otastatusText` | Meaning |
|-------------|-----------------|---------|
| -1 | idle | No upgrade task (default after power-up) |
| 0 | success | Upgrade finished; it only counts as success when `otaprogress` is 100 |
| 1 | write length insufficient | Firmware data incomplete |
| 2 | verify failed | Firmware verification failed |
| 3 | set boot partition failed | Switching boot partition failed |
| 4 | ota begin failed | Upgrade initialization failed |
| 5 | no ota partition available | No usable upgrade partition |
| 6 | ota running | Upgrade in progress |
| other | — | Network / HTTP error code during download |

## 4. Command index

Business commands (both channels):

`read`, `wifi`, `wifiscan`, `getwifilist`, `restart`, `location`, `zero`, `reset`, `deviceName`, `model`, `getFunctionMap`, `enablehttp`, `enablehttps`, `enablewebsocket`, `enablemodbustcp`, `enabletls`, `mqtt`, `mqtr`, `topic1`, `topic2`, `mqttdata`, `modbus`, `getModbusTlsMuxSetupStatus`, `otaprogress`, `startota`

Channel-only commands: plaintext `pass`, `blepassword`, `resetauth` (see the [plaintext doc](ble-plaintext.md)); secured `ble-crypto-ver`, `ble-crypto-reset`, `ble-crypto-jpake-round1`, `ble-crypto-jpake-round2`, `ble-crypto-session-nonce` (see the [secured doc](ble-secured.md)).

Do not use command or field names that are not listed here.

---

## 5. Snapshot read: IP and electrical readings

The electrical / IP snapshot is obtained with a **GATT Read** (`C304` on plaintext, `C314` on secured); do not mix it with notifications. Send the `read` command first (see 1.2), then Read after the `ready` reply.

On the secured channel the bytes read back may be an envelope `{nonce,ct,tag}`; the JSON below appears **after decryption**. On the plaintext channel, reading before unlock returns `Please unlock` (1002).

Most numeric readings are **decimal strings**, not JSON numbers; convert them yourself.

### 5.1 Common fields

| Key | Type | Meaning |
|-----|------|---------|
| `IP` | string | Online = IPv4; not online = a status code, see 2.3 |
| `RSSI` | int | Downlink signal strength from router to meter (dBm) |
| `FW` | string | Firmware version |
| `SN` | string | Serial number |
| `TP` | int | Product type code |

### 5.2 Electrical keys: parse by "does the key exist"

**Do not hard-code single-phase / three-phase from `TP`.** If `VX` / `VY` / `VZ` exist, parse as multi-phase; if `V` exists, parse as single-phase. A missing key means the model does not have that item.

| Form | Keys |
|------|------|
| Single-phase | `V` `I` `P` `PF` `F` `FE` `RE` |
| Three-phase | `VX VY VZ`, `IX IY IZ`, `PX PY PZ`, `PFX PFY PFZ`, `F`, `FEX FEY FEZ`, `REX REY REZ` |
| Two-channel | Same as three-phase but only with suffixes `X` / `Y` (no `Z`) |

`TP` reference: `1` / `2` single-phase, `3` / `4` three-phase, `5` two-channel, `8` / `9` new platform (still use the single-phase or three-phase key names above).

Meaning: `V` voltage, `I` current, `P` power, `PF` power factor, `F` frequency, `FE` forward energy, `RE` reverse energy. A trailing `X/Y/Z` denotes the phase or channel.

Units: voltage **V**, current **A**, power **kW** (not W), energy **kWh**, frequency **Hz**. The strings contain digits only, no unit. Approximate decimals: voltage 1, current / power 3, power factor / frequency / energy 2.

Single-phase read-back shape (values are illustrative):

```json
{"IP":"192.168.3.60","RSSI":-58,"FW":"1.0.0","SN":"AABBCCDDEE01","TP":2,"V":"230.1","I":"1.234","P":"0.280","PF":"0.98","F":"50.00","FE":"12.34","RE":"0.01"}
```

Three-phase read-back (real SDM01_3PN, `TP` is 4):

```json
{"IP":"192.168.3.75","RSSI":-56,"FW":"1.0.0","SN":"AABBCCDDEEFF","TP":4,"VX":"225.8","VY":"225.9","VZ":"226.0","IX":"7.207","IY":"7.191","IZ":"7.212","PX":"1.627","PY":"1.625","PZ":"1.630","PFX":"1.00","PFY":"1.00","PFZ":"0.99","F":"50.00","FEX":"0.21","REX":"0.00","FEY":"0.22","REY":"0.00","FEZ":"0.17","REZ":"0.00"}
```

The values are consistent with each other: about 226 V, about 7.2 A per phase and about 1.63 kW per phase (226 × 7.2 ≈ 1.63 kW), which you can use as a unit sanity check.

---

## 6. Business error codes

On failure the notification or the read characteristic is JSON: `ok=false`, an integer `code` and an English `msg`. **Success packets have no `code`.**

For configuration failures the BLE `code` = **1000 + sub-code**, so some numbers overlap with fixed codes (especially 1002–1005). **Rely on `msg`; use `code` only as a hint.**

| code | `msg` | Meaning / action |
|------|-------|------------------|
| 1014 | functionMap error | Illegal or over-limit combination of communication features |
| 1015 | unknow cmd | Unknown command, or this model does not have it (the `msg` is spelled this way, compare it verbatim) |
| 1018 | Error wifi ssid/pass required! | SSID or password missing |
| 1019 | Error wifi length! | Wi-Fi parameter too long |
| 1021 | Error mqtt data empty! | MQTT `data` is empty |
| 1027 | Error name length! | Display name too long |
| 1043 | scan busy | A scan is in progress, try later |
| 1044 | scan not ready | Result not ready, wait 2–3 s and fetch again |

Channel gate / handshake / envelope errors are in [plaintext doc Section 8](ble-plaintext.md) and [secured doc Section 8](ble-secured.md). Less common codes: Appendix A.

### 6.1 Cases without a `code`

| Symptom | Action |
|---------|--------|
| `msg` is `illegal cmd` / `unsupported` | this model does not have the command |
| a notification is not valid JSON | log and ignore, do not crash; suspect a too-small MTU |

---

## Appendix A Less common error codes

The BLE `code` = 1000 + sub-code. Most integrators will not need these.

| code | `msg` | Meaning |
|------|-------|---------|
| 1006 | null | Not the matching model, no such data |
| 1020 | Error wifi reset in progress | Wi-Fi reset conflict |
| 1022 | Error length! | MQTT or other field too long |
| 1023 | cafile error | Certificate flow error |

## Appendix B functionMap bits

`d.functionMap` is a 16-bit integer. Bit `n` is on when `functionMap & (1<<n)` is non-zero.

| Bit | Feature |
|-----|---------|
| 15 | Modbus TCP |
| 14 | TLS (usually together with Modbus) |
| 13 | UDP |
| 11 | WebSocket |
| 10 | WebSocket TLS |
| 9 | MQTT |
| 7 | HTTP `:80` |
| others | Reserved, ignore them |

Examples: `128` = HTTP only; HTTP + MQTT = `128 + 512 = 640`; `32896` = Modbus TCP + HTTP.

## Appendix C model short keys

| Key | Meaning |
|-----|---------|
| `WN` | Wi-Fi SSID |
| `WPN` | Device display name |
| `MH` | MQTT host (empty = not configured) |
| `MF` | Whether MQTT is connected (**boolean**) |
| `MP` | MQTT port (0 = not configured) |
| `MC` | MQTT ClientId |
| `MI` | MQTT report interval, in **milliseconds** |
| `MS` | Whether MQTT uses TLS |
| `LSM` | Weak-signal mode, 0 / 1 |
| `UI` | UDP report interval, in milliseconds |
| `WI` | WebSocket push interval, in milliseconds (models without WebSocket do not have this key) |
| `TS` | Modbus TLS multiplexing state 0–5 (some models only) |
| `MAD` | 485: `address / baud rate / parity`, e.g. `5 / 9600 / N81` |
