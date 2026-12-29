# MQTT API

Applies to: all MyPowerLink Wi-Fi Energy Meter variants (Basic / Basic+ / Lite / Pro)

The meter can connect to your own MQTT broker: it publishes telemetry periodically, subscribes to a command topic, and publishes each result to a response topic. The commands are the same set as on BLE and HTTP. This page covers only what is specific to MQTT: topics, connection behavior and MQTTS setup.

## 1. Introduction

- The meter is an MQTT **client**. You provide the broker.
- Command and response structure: [Business Command Reference](developer/ble-commands.md). Telemetry fields: [Telemetry Payload](07-data-format.md). Error codes: [Error Codes](08-error-codes.md).
- An inbound command JSON must not exceed **1024 bytes**. A message that is too long or fails to parse is dropped and **gets no response**.
- No usable broker is configured at the factory. The device starts connecting once a broker address is written from the Bluetooth setup page or with the BLE `mqtt` / `mqtr` command.
- Commands are answered in the unified `ok/msg/event/d` structure.

## 2. Topics

The default topic is `{Model}/{SerialNumber}/{suffix}`; the serial number is 12 uppercase hex characters.

| Suffix | Direction | Content | QoS | Retain |
|--------|-----------|---------|-----|--------|
| `/data` | Device → server | Periodic telemetry | 0 | No |
| `/cmd` | Server → device | Commands | 0 | No |
| `/cdata` | Device → server | Command responses | 0 | No |
| `/mdata` | Device → server | Device metadata, published every time the broker connection is made | 0 | **Yes** |

Example (model `SPM02`, serial `AABBCCDDEEFF`): `SPM02/AABBCCDDEEFF/data`, `SPM02/AABBCCDDEEFF/cmd`.

Notes:

- The device subscribes to `/cmd` at QoS 0, so the broker delivers to it at QoS 0. You may publish commands at QoS 1, but the last hop to the device is not retransmitted.
- The model comes from the device (for example `SPM01`, `SPM02`, `SDM01_1PN`, `SDM01_3PN`, `SDM02`). The exact string for a batch is whatever the device reports in `/mdata` or the `model` response.
- All four topics can be changed. Use `topic1` (`topic_post`, `topic_set`) and `topic2` (`topic_response`, `topic_metadata`); each topic is at most 63 characters. Restart afterwards so the new `/cmd` is subscribed. Read the current values with `mqttdata`; `TP/TC/TR/TM` are the full `/data`, `/cmd`, `/cdata`, `/mdata` topics in that order.
- The topics returned by `mqttdata` are authoritative.
- The device sets no Last Will. To detect it going offline, watch whether `/data` keeps updating (use `Post` and `Time`).

## 3. Telemetry (`/data`)

At each MQTT report period the device publishes one JSON to `/data`. Fields, per-model differences and examples are on the [Telemetry Payload](07-data-format.md) page. Only the MQTT-specific parts are here:

- The period is set by the fifth segment of the `mqtt` command (in **seconds**, minimum 1 s). `MI` in the `model` response is in **milliseconds**. The factory default is about 5 s; trust the `MI` you read from the device.
- It is published only while connected to the broker; data from an offline period is **not replayed**.

## 4. Metadata (`/mdata`)

Every time the device connects (including reconnects) it publishes one retained message to `/mdata`, so a new subscriber gets it immediately.

```json
{
  "product": "EnergySensor-SPM01-AABBCCDDEEFF",
  "Serialnumber": "AABBCCDDEEFF",
  "fwVer": "1.0.0",
  "wifiname": "MyRouter"
}
```

| Field | Description |
|-------|-------------|
| `product` | Product name, usually `EnergySensor-Model-Serial` |
| `Serialnumber` | Serial number |
| `fwVer` | Wi-Fi module firmware version |
| `wifiname` | SSID of the connected router (absent on some firmware) |

## 5. Commands and responses

### 5.1 Message format

Publish a JSON object with at least `cmd` to `/cmd`:

```json
{"cmd":"location"}
```

The device publishes the response to `/cdata`:

```json
{"ok":true,"msg":"location received","event":"location"}
```

| Field | Description |
|-------|-------------|
| `ok` | `true` on success |
| `msg` | Result text or the original error text |
| `event` | Echo of the command name; use it to pair a request with its response |
| `d` | Optional returned data |
| `code` | Only on failure; see [Error Codes](08-error-codes.md) (on MQTT it is `3000 + subcode`) |

There is no `seq`, so send one command at a time and match the response by `event`.

### 5.2 Which commands are available

Apart from the BLE-only handshake commands (`pass`, `auth`, the secured handshake and so on), all BLE business commands can be sent over MQTT in the same format. The common ones:

| Command | Purpose |
|---------|---------|
| `getFunctionMap` / `model` / `mqttdata` | Read the capability bitmap, device configuration, MQTT topics and connection status |
| `location` | Flash or beep for 15 s to find the device |
| `zero` | Reset energy counters; **irreversible** |
| `restart` | Reboot |
| `wifi` | Configure Wi-Fi (a wrong value drops the device and MQTT cannot fix it) |
| `mqtt` / `mqtr` | Configure the broker; `mqtr` saves then reboots; see Section 7.1 |
| `enablehttp` and others | Turn other channels on or off; restart afterwards |

The full commands, parameters and responses are in the [Business Command Reference](developer/ble-commands.md). Differences on MQTT:

- MQTT needs no `pass` / `auth`. **Anyone who can publish to `/cmd` controls the device.** Protect it with broker accounts and TLS; see Section 7.3.
- A command the model does not support returns a failure; see the business command reference.

## 6. Connection behavior

These behaviors explain most "why did the device drop" questions:

1. **It connects only once enabled.** The device tries to connect only after a broker is configured. A successful `mqtt` / `mqtr` also sets the MQTT bit (bit 9) in the function map, so no separate `enable*` is needed.
2. **Automatic reconnect.** Every 5 s the device checks the link and, if it is down, reconnects with the saved address, ClientId and account. After connecting it re-subscribes `/cmd` and republishes `/mdata`.
3. **Repeated failures cause a reboot.** After 11 consecutive failed connections, and with no phone connected over BLE, the device restarts. In weak-signal mode with TLS the threshold is 1. It also restarts when there is not enough memory to set up TLS.
4. **ClientId.** The default is `{Model}-{SerialNumber}`. A broker allows only one connection per ClientId, so do not let two devices or a test script share one, or they will kick each other off.
5. **Report cadence.** When the period timer fires the device publishes if connected.
6. **During an upgrade.** MQTT handling pauses while firmware is being upgraded.
7. **Restart after changes.** `mqtt` saves without restarting. `mqtr` restarts after saving; for others you send `restart` yourself.

## 7. Configuring the broker and MQTTS

### 7.1 Configure with a command

Fill in "MQTT settings" on the Bluetooth setup page, or send the command over BLE or any channel that already works:

```json
{"cmd":"mqtr","data":"broker.example.com|dev01|1|8883|30|user|pwd"}
```

The seven `data` segments are `host｜clientid｜ssl｜port｜interval｜username｜password`. `ssl` is `1` for TLS and `0` for plaintext. `interval` is in seconds; 0 or non-numeric becomes 5 s. A `port` of 0 or non-numeric becomes 1883. A successful response has `msg` `MQTT successfully`. `mqtt` only saves; `mqtr` saves and reboots. Each segment must be 1 to 63 characters; an **empty segment** or a too-long one returns `Error length!`, so username and password cannot be left blank either.

### 7.2 MQTTS (TLS)

The device supports TLS 1.2 / 1.3 and verifies the server with the broker's root certificate.

1. **Turn TLS on.** Put `1` in the third segment of the `mqtt` command; the port is usually 8883.
2. **Write the CA certificate.** It must be PEM (`.pem` or `.crt`).
   - Upload over HTTP: enable HTTP (`enablehttp`), restart, then `POST /upload` (`multipart/form-data`) on port 80; see [HTTP](04-http.md).
   - Without an uploaded certificate the device uses the root certificate built into the firmware, which only works for brokers signed by that root. A self-hosted broker or another cloud needs its own CA uploaded.
3. **Restart.** Save with `mqtr`, or send `restart`, for the TLS settings to apply.
4. **Check.** `d.MF` in the `model` response is `true` once connected; `MF` in `mqttdata` is a number where `0` means connected.

TLS uses one of the device's TLS slots (Basic+ one, Pro two). MQTTS has the highest priority; see [Overview Section 3.1](02-overview.md).

### 7.3 Security advice

- Give each device its own broker account and ClientId, and use ACLs so it can publish only `{Model}/{SerialNumber}/data`, `/cdata`, `/mdata` and subscribe only to its own `/cmd`.
- Only your control backend may publish to `/cmd`.
- Use MQTTS in production and upload the matching CA.
- Do not send a Wi-Fi password in `/cmd` unless the link is TLS.
- `zero`, `restart`, `wifi` and `reset` have a large effect; add a confirmation step in the backend.

## 8. Debugging examples

With the Mosquitto command line (replace the address and account with yours):

```bash
# Subscribe to every topic of one device
mosquitto_sub -h broker.example.com -p 1883 -u user -P pwd -t "SPM02/AABBCCDDEEFF/#" -v

# Make the device flash
mosquitto_pub -h broker.example.com -p 1883 -u user -P pwd -t "SPM02/AABBCCDDEEFF/cmd" -m '{"cmd":"location"}'
```
