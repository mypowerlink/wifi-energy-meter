# MyPowerLink Energy Meter Secured BLE (Crypto) API

Applies to: the secured BLE channel (service `A003`, Lite / Pro). Cryptographic details are in the [protocol reference](ble-crypto-protocol.md)

Over BLE you can: **establish an application-layer secure session**, **provision 2.4 GHz Wi-Fi**, read metering / link status, configure MQTT / Modbus, toggle LAN features, locate / restart / update firmware.

- Before the secure channel is up: plaintext UTF-8 JSON.  
- After it is up: business messages use an **encrypted envelope** (`nonce` / `ct` / `tag`).  

For system integrators and developers. Command names, field names, and device `msg` strings stay in English exactly as the device returns them.

> **How the docs are split:** this page covers the **transport layer** of the secured channel — UUIDs, handshake, key-derivation summary, encrypted envelope, reconnect. Provisioning commands, device commands, snapshot fields and business error codes are in the [Business Command Reference (shared by plaintext and secured)](ble-commands.md); the decrypted business JSON is **identical** to the plaintext channel and maintained only once. The J-PAKE / ZKP binary layout is in the [protocol reference](ble-crypto-protocol.md); **if the handshake or the envelope disagrees, the protocol reference wins**. Values read from advertising without a connection are in [Encrypted business advertising](ble-advertising.md).

---

## 1. Quick start (5 minutes)

Minimal loop: **connect → subscribe notify → secure handshake → encrypted Wi-Fi → poll IP**.

| Item | Value |
|------|-------|
| Advertised name | `<model>-<serial>`, e.g. `SDM01_3PN-AABBCCDDEEFF`; filter prefixes `SDM` / `SPM` |
| Service | `0xA003` |
| Write | `0xC313` |
| Read snapshot | `0xC314` |
| Notify | `0xC315` |
| PIN | **8 digits** printed on the meter (`0-9` only) — not the plaintext password. The **11-digit pairing code** on the label converts to the 8-digit PIN, see 4.3 |
| SN | Device serial (often the 12 hex characters after `-` in the name); used in PBKDF2 / HKDF |
| Wi-Fi | **2.4 GHz only** |

### 1.1 Plaintext vs secured (mutually exclusive)

| | Plaintext BLE (Basic / Basic+) | Secured BLE (Lite / Pro, this doc) |
|--|--------------------------------|-------------------------------------|
| Service | `0xA002` | `0xA003` |
| Write / read / notify | `C303` / `C304` / `C305` | `C313` / `C314` / `C315` |
| Gate | `cmd=pass` + BLE password | EC J-PAKE (PIN + SN) |
| Business payload | Plain JSON | Encrypted envelope after handshake |

One firmware never exposes both application GATT sets. If you only see `A002`, use the [Plaintext BLE API](ble-plaintext.md) and the setup page `ble-plain.html`.

### 1.2 Try the setup page first

The bundled `ble-secured.html` implements the full handshake and encrypted setup; use it first to confirm how the device behaves.

### 1.3 Minimal flow (conceptual)

```text
1. requestDevice / scan → connect → startNotifications(C315)
2. Plain write {"cmd":"ble-crypto-ver"} → read d.ver, d.step
3. Branch on step:
   step==0: PBKDF2(PIN, SN, ver) → EC J-PAKE round1/round2 → derive LTK / session_key → step=3
   step==2: resume with cached LTK + ble-crypto-session-nonce → step=3
   step==1: ble-crypto-reset to return to step 0, or reconnect
   step==3: the device already handshook on THIS connection; if you hold the local session, just send business;
            if not, disconnect and reconnect (see 4.11)
4. Encrypt-send {"cmd":"wifi","ssid":"...","pass":"..."}
5. Encrypt-send {"cmd":"read"}, then GATT Read C314 (decrypt) until IP is IPv4
```

Key derivation and the envelope are in Section 4.

---

## 2. Setup page

The bundled `ble-secured.html` implements this protocol: secure handshake and session resume, Wi-Fi scan and setup, MQTT settings, RS485 settings, readings and custom JSON. Host it over HTTPS and open it with Chrome or Edge on Android or a computer.

## 3. Overview and scope

### 3.1 What you can do

1. Discover and connect (service `A003`)  
2. Complete the secure handshake or resume a session  
3. Send the Wi-Fi name and password in encrypted envelopes  
4. Read IP / signal / electrical readings  
5. Configure MQTT and Modbus 485, toggle LAN protocols, update firmware  

### 3.2 When to use this doc

Use it when both hold:

- the advertised name starts with `SDM` / `SPM`;  
- the GATT service `A003` is present.

Do **not** use it when:

| Situation | Note |
|-----------|------|
| Service is `A002` and there is no `nonce` / `ct` / `tag` envelope | Plaintext channel; see the [Plaintext BLE API](ble-plaintext.md) |
| You need relay / switch control | No switching commands here |
| The device has no Wi-Fi | No provisioning path |
| Only HTTP / MQTT, no BLE | See that channel's API doc |

### 3.3 Branch differences

| Firmware branch | BLE | TLS (summary) |
|-----------------|-----|---------------|
| Lite | Secured | MQTT TLS on Wi-Fi; HTTP / Modbus without TLS (see the Overview matrix) |
| Pro | Secured | Up to ~2 concurrent TLS sessions; HTTPS available (see Overview) |

Models do not support exactly the same business commands; unsupported ones fail (`unsupported` / `unknow cmd` etc.). **Clients must act on `ok` / `msg`.** Product identity comes from the advertised name and `TP` / `SN` in the snapshot.

---

## 4. GATT / session / secure handshake

### 4.1 UUIDs

Case-insensitive. The full 128-bit value is the 16-bit value combined with the standard Bluetooth base UUID:

| Role | 16-bit | 128-bit |
|------|--------|---------|
| Primary service | `0xA003` | `0000A003-0000-1000-8000-00805F9B34FB` |
| Write (client → meter) | `0xC313` | `0000C313-0000-1000-8000-00805F9B34FB` |
| Read (status snapshot) | `0xC314` | `0000C314-0000-1000-8000-00805F9B34FB` |
| Notify (meter → client) | `0xC315` | `0000C315-0000-1000-8000-00805F9B34FB` |

### 4.2 Transport rules

- UTF-8 JSON, no BOM. During the handshake: one command = one Write; one reply = one Notify.  
- **Subscribe to `C315` before the first command.**  
- **Commands are strictly serial.** Do not interleave `C314` polling with writes.  
- Normally only one BLE connection at a time; while a client is connected the meter stops advertising and new clients cannot see it.  
- **MTU:** the Base64 of Round1 is long, so the protocol supports chunking (`client_round1_part` / `fetch_next`; see the protocol reference). Business envelopes are also bounded by MTU, and one reply is a single notification, so an MTU left at the default 23 truncates replies. On Android call `requestMtu(517)` after connecting; Windows (bleak) negotiates 527 in practice; Web Bluetooth lets the browser negotiate.  
- Never use `A002` / `C303` / `C304` / `C305`.

### 4.3 Authentication material

| Material | Rule |
|----------|------|
| `PIN` | Exactly **8** digit characters (`0-9`), obtainable **only from the meter body** |
| `SN` | Unique serial; part of salt / info |
| `ver` | Literal `d.ver` returned by `ble-crypto-ver` (e.g. `BT_Crypto_V1`) |

**The 11-digit pairing code:** a manual pairing code with a Verhoeff check digit that converts to the 8-digit PIN (the protocol only knows the PIN). Verify the last digit; with `d` being the first 10 digits: `middle = d[1..5]` (a 5-digit decimal number), `end = d[6..9]` (a 4-digit decimal number), `PIN = (end << 14) | (middle & 0x3FFF)`, left-padded with zeros to 8 digits. An app that only asks for the 8-digit PIN does not need this.

### 4.4 `step`

| step | Meaning |
|------|---------|
| `0` | Waiting for `ble-crypto-jpake-round1` |
| `1` | Waiting for `ble-crypto-jpake-round2` |
| `2` | LTK present; waiting for `ble-crypto-session-nonce` |
| `3` | Channel up; encrypted business allowed |

`step=3` is valid only for the **current GATT connection**; see 4.11.

### 4.5 Key derivation summary (do not change)

From the [protocol reference](ble-crypto-protocol.md); your integration must match exactly:

1. **PBKDF2-HMAC-SHA256**: PIN as ASCII, `salt = SN || ver || "PBKDF2"` (UTF-8 concatenation), **10000** iterations, 32-byte output `s`.  
2. **EC J-PAKE**: curve `secp256r1`, SHA-256, round1/round2 payloads in **Base64**; identities `"client"` / `"server"`; the ZKP binds `s`.  
3. **Shared key** → `SHA-256(K.x)` → 32-byte `shared_key`.  
4. **HKDF-SHA256**:  
   - LTK (16): IKM = `shared_key`, `salt = device_nonce || client_nonce`, `info = SN || ver || "LTK"`  
   - session_key (16): IKM = `LTK`, same salt, `info = SN || ver || "session"`  
   - broadcast_key (16): same salt as LTK, `info = SN || ver || "broadcast"` (used for long advertising packets, see Appendix D)  
5. **GATT business CCM**: AES-128-CCM, no AAD, **8**-byte `tag`. The 12-byte CCM nonce = 8-byte HKDF base + BE32(counter). Bases:  
   - device → client: `HKDF(salt=∅, IKM=device_nonce||client_nonce, info="ccm-tx-nonce", L=8)`  
   - client → device: `HKDF(salt=∅, IKM=client_nonce||device_nonce, info="ccm-rx-nonce", L=8)`  

`client_nonce` / `device_nonce`: **8** bytes each, shown as **16** hex characters in JSON.

The ZKP / round binary layout is in [protocol reference §3.4](ble-crypto-protocol.md). **Never invent curve parameters or iteration counts.**

**Check your implementation:** ask your supplier for PBKDF2, HKDF and AES-CCM test vectors. J-PAKE uses random values and has to be verified against a real meter.

### 4.6 First-time handshake

1. Connect and subscribe to `C315`.
2. Send `ble-crypto-ver` in plaintext; get `d.ver` and `d.step=0`.
3. Send `ble-crypto-jpake-round1` (`client_nonce` + round1); the device returns `device_nonce` and `server_round1`.
4. Send `ble-crypto-jpake-round2`; the device returns `server_round2`.
5. Both sides derive LTK / session_key and reach `step=3`.
6. From now on send commands (such as `wifi`) in encrypted envelopes; read `C314` and decrypt to get `IP`.

**LTK persistence:** usable in RAM after Round2; the device persists it only after **Wi-Fi STA association succeeds within the same encrypted session**. Without that, a reboot needs J-PAKE again.

### 4.7 Resume after reboot (`step=2`)

```text
ble-crypto-ver → step=2 → ble-crypto-session-nonce(new client_nonce)
→ recompute session_key and CCM bases from the stored LTK → encrypted business
```

Clients should cache the LTK securely. A factory reset (see the product manual) clears the device-side LTK, which invalidates the client's cached copy; run J-PAKE with the PIN again.

### 4.8 Envelope shape

All business traffic after the channel is up:

```json
{
  "nonce": 1,
  "ct": "BASE64_CIPHERTEXT",
  "tag": "BASE64_TAG"
}
```

- `nonce` is a **uint32 counter** (not the hex nonce string used in the handshake).  
- Client → device: each `nonce` must be **strictly greater** than the value the device last accepted, otherwise `replay detected`.  
- Device → client: the device's send counter starts at 1 and increases.  
- The business JSON before encryption / after decryption is exactly the same as on the plaintext channel (see the [Business Command Reference](ble-commands.md)), for example:

```json
{"cmd":"wifi","ssid":"OfficeWiFi","pass":"router-password"}
```

```json
{"ok":true,"msg":"WIFI successfully","event":"wifi"}
```

If the envelope itself is rejected, the device may reply `{"ok":false,"event":"secure",...}` (plaintext, not ciphertext); clients should recognise it and prompt for a new handshake.

### 4.9 Plaintext handshake commands

| cmd | Notes |
|-----|-------|
| `ble-crypto-ver` | Returns `ver` / `step` |
| `ble-crypto-reset` | Only at step 0/1; does not erase a persisted LTK |
| `ble-crypto-jpake-round1` | `client_nonce` + `client_round1`; may be chunked |
| `ble-crypto-jpake-round2` | `client_round2` |
| `ble-crypto-session-nonce` | Only at step 2 |

Common success reply fields: `ok`, `msg`, `event`, optional `d`.

### 4.10 Disconnect / reconnect

After a successful `restart` / `reset` / `mqtr` the GATT link drops. Suggested flow:

```text
wait 4 s → rescan for the same name → connect → subscribe C315 → ble-crypto-ver
→ step=2: session-nonce; otherwise J-PAKE again (PIN needed)
→ at most ~12 retries
```

After `wifi` succeeds BLE normally stays connected so you can read the IP. **Once Wi-Fi is connected the device by default withdraws the application GATT and the service UUID from advertising** (smaller attack surface). To keep BLE usable after provisioning, include `enableble:true` in the `wifi` command; see [Business Command Reference §2.2](ble-commands.md) and [Encrypted business advertising §5](ble-advertising.md).

### 4.11 Common pitfalls

| Symptom | Cause and fix |
|---------|---------------|
| You read `step=3` right after connecting but hold no local session | This GATT connection was already secured earlier (e.g. the handshake button was pressed twice, or your client crashed and restarted while the device stayed connected). **Do not send J-PAKE again**: disconnect GATT and reconnect; the device returns to `step=0` / `step=2` |
| `ble-crypto-reset` sent at `step=3` | Has no effect; it works only at step 0/1 |
| `replay detected` | The client→device `nonce` did not strictly increase. A new session starts at 1; never go backwards or repeat within a session |
| `decrypt failed` | Wrong key, wrong nonce-base direction, or wrong counter: device→client uses the `ccm-tx-nonce` base, client→device uses `ccm-rx-nonce`; do not swap them |
| Handshake worked but after provisioning and reboot the device is back at step=0 | Wi-Fi never associated, so the LTK was never persisted — expected; run J-PAKE again |
| Meter not visible | Another client (phone app, another browser tab) holds the connection; or Wi-Fi is up without `enableble`, so the device no longer exposes the application GATT |

---

## 5. Wi-Fi provisioning (secured channel)

A meter usually has no router credentials out of the box. The phone or computer first completes the **secure handshake**, then sends the 2.4 GHz SSID and router password in **encrypted envelopes**.

### 5.1 User view

1. Turn Bluetooth on and stand near the meter.  
2. Pick `model-serial` from the list, connect and enter the **pairing code** (11 digits on the device label, or the 8-digit PIN).  
3. Complete the secure handshake (the setup page does this automatically).  
4. Optional: scan nearby Wi-Fi.  
5. Enter the **router password** (not the PIN) and send it to the meter.  
6. Read status; `IP` becoming `192.168.x.x` means success — only then should the LTK be persisted.

### 5.2 Protocol steps

**A. Handshake** see 4.6 / 4.7.

**B–D. Scan, send SSID / password, confirm online, UI copy:** the business-layer commands are identical to the plaintext channel; see [Business Command Reference, Section 2](ble-commands.md). The only differences: every JSON is encrypted into an envelope before being written to `C313`, and what you read from `C314` must be decrypted first if it is an envelope.

1. The handshake is done (`step=3`).
2. Send `wifi` encrypted; the decrypted reply is `WIFI successfully`.
3. Send `read` encrypted, then every 2 s read and decrypt `C314`, for about 30 s at most, until you get an IPv4 address.

---

## 6. Command reference

Send encrypted envelopes after the channel is up (**step=3 and the client holds the session_key**). `event` equals `cmd` by default.

### 6.1 Business commands

All business commands (Wi-Fi, `restart` / `location` / `zero` / `reset` / `deviceName`, `model` / `getFunctionMap` / `mqttdata`, LAN switches, MQTT, Modbus 485, firmware update) are in [Business Command Reference, Section 3](ble-commands.md); the command index is in [Section 4](ble-commands.md).

What differs on the secured channel:

- **Never** send `pass` / `blepassword` / `resetauth` (they belong to the plaintext gate).  
- Write `read` as `{"cmd":"read"}`; no `continue` field.  
- After a successful `restart` / `reset` / `mqtr` the GATT link drops; reconnect per 4.10 and resume the session.  
- Allow ≥ 25 s for firmware update commands.

### 6.2 Command index (channel-only part)

Handshake: `ble-crypto-ver`, `ble-crypto-reset`, `ble-crypto-jpake-round1`, `ble-crypto-jpake-round2`, `ble-crypto-session-nonce` (see 4.9)

Business commands: see the [shared command index](ble-commands.md). Do not use command names that appear in no document.

---

## 7. Read characteristic C314: IP and electrical readings

The electrical / IP snapshot comes from a **GATT Read of `C314`**. After the channel is up the bytes may be an encrypted envelope: if the JSON has `nonce` + `ct` + `tag`, decrypt it, then parse the fields (`IP` / `RSSI` / `FW` / `SN` / `TP`, electrical keys, units) per [Business Command Reference, Section 5](ble-commands.md).

Send the encrypted `{"cmd":"read"}` first and read after the `ready` reply.

---

## 8. Error codes

### 8.1 Handshake / security layer (common `msg` values)

Rely on the device's English `msg` (from [protocol reference §10](ble-crypto-protocol.md)):

| `msg` | Meaning |
|-------|---------|
| `connection key must be 8 digits` | PIN is not 8 digits |
| `invalid step` | That handshake command is not allowed at the current step |
| `invalid round1` / `invalid round2` | Malformed payload |
| `round1 verify failed` / `round2 verify failed` | ZKP failed, PIN mismatch, etc. |
| `replay detected` | Business envelope counter did not strictly increase |
| `decrypt failed` | CCM authenticated decryption failed |
| `device locked` / `version required` | See the failure conditions in the protocol reference |

For envelope errors the firmware may use `event":"secure"` with `ok=false`; clients should recognise it and prompt for a new handshake.

### 8.2 Business error codes

Same table as the plaintext channel; see [Business Command Reference, Section 6](ble-commands.md), less common codes in its Appendix A.

### 8.3 Transport

| code | `msg` | Action |
|------|-------|--------|
| 1050 | payload too large | Write was too long: shorten the JSON or raise the MTU |

---

## 9. Developer checklist

### 9.1 Hard rules

1. Use only `A003 / C313 / C314 / C315`.  
2. Subscribe to `C315` first; handshake in plaintext, business encrypted.  
3. PBKDF2 10000 iterations; PIN 8 digits; curve secp256r1.  
4. Serial commands; match decrypted replies by `event`.  
5. Provisioning loop: handshake → encrypted `wifi` → read IP; understand when the LTK is persisted.  
6. Never invent fields; do not print full session keys to default logs.  
7. If `step=3` but you have no local session, disconnect and reconnect — never send J-PAKE again.  

### 9.2 Suggested modules

`scan` → `connect` + notify → `handshake` (ver / jpake or session-nonce) → `secureRpc` (encrypt + serialise) → `provisionWifi` → `readSnapshot` → `reconnect`.

### 9.3 Acceptance checklist

- [ ] Nearby meters are listed (prefix filter)  
- [ ] `C315` is subscribed after connecting  
- [ ] `ble-crypto-ver` yields `ver` / `step`  
- [ ] A wrong PIN makes round verification fail and is never treated as success  
- [ ] After the handshake, an encrypted `wifi` returns a decrypted `WIFI successfully`  
- [ ] After decryption, `IP` read from `C314` becomes IPv4  
- [ ] Commands are serial; sending business before the channel is up is detected as a failure  
- [ ] `step=3` without a local session prompts a reconnect instead of looping the handshake  
- [ ] After a reboot, step=2 resumes with the cached LTK (if provisioning had succeeded)  
- [ ] The UI / docs never mix in `A002`  

### 9.4 Platform notes

| Platform | Note |
|----------|------|
| Android | `requestMtu(517)`; one GATT at a time |
| iOS | Core Bluetooth; Web Bluetooth is unavailable (Safari does not support it) |
| Browser | Chrome / Edge (desktop, Android) Web Bluetooth over HTTPS or localhost. **`watchAdvertisements` (listening to business advertising) is usually unavailable in Chrome on Windows** |

---

## 10. Security notes

- The PIN comes from the meter body; keep it according to your product policy and never write an example PIN into field configuration.  
- Pre-handshake JSON is plaintext and can be sniffed nearby; after the channel is up, business payloads are CCM ciphertext, but you still depend on physical proximity and PIN secrecy.  
- LTK / session_key / broadcast_key are key material: do not print them in full to default logs; protect cached client keys.  
- The Wi-Fi password is sent inside the encrypted envelope; security beyond the link still depends on BLE range and device custody.  
- When remote confidentiality is required, use HTTPS / MQTTS over the network once provisioning has succeeded.

---

## Appendix

Appendix A (less common error codes), B (`functionMap` bits) and C (`model` short keys) are shared by both channels; see the [Business Command Reference](ble-commands.md).

## Appendix D Advertising manufacturer data (optional)

To read electrical values from advertising without a GATT connection, see [Encrypted business advertising](ble-advertising.md). The GATT envelope and the advertising AES-CCM do not share parameters. Skip that page if you only provision and use the characteristics.
