# Overview

Applies to: MyPowerLink Wi-Fi Energy Meter (Basic / Basic+ / Lite / Pro)

## 1. Ways to communicate

- **Near field:** Bluetooth (BLE, plaintext or encrypted) for setup and local settings.
- **Local network:** HTTP / HTTPS, Modbus TCP, mDNS discovery.
- **Cloud or private server:** MQTT / MQTTS.

All channels share one set of business commands (`cmd`) and one reply shape, `ok / msg / event / d`; see the [BLE business command reference](developer/ble-commands.md).

## 2. Model variants

| | Basic | Basic+ | Lite | Pro |
|--|--|--|--|--|
| Meter types | SPM / SDM | SDM01 | SPM / SDM | SDM01 Gen2 |
| Bluetooth | Plaintext (`A002`) | Plaintext (`A002`) | Encrypted (`A003`) | Encrypted (`A003`) |
| TLS over Wi-Fi | MQTTS only | MQTTS, Modbus TLS etc., 1 at a time | MQTTS only | MQTTS, HTTPS, Modbus TLS etc., 2 at a time |

To tell them apart: BLE service `A002` means Basic / Basic+, `A003` means Lite / Pro. The firmware version is in MQTT `/mdata` `fwVer`, telemetry `FWVersion`, HTTP `/snapshot` or Modbus register 997. Query enabled features with `{"cmd":"getFunctionMap"}`.

## 3. Channel capabilities

| Channel | Basic | Basic+ | Lite | Pro |
|---------|:--:|:--:|:--:|:--:|
| MQTT / MQTTS | ✓ | ✓ | ✓ | ✓ |
| HTTP (80) | ✓ on by default | ✓ on by default | ✓ off by default | ✓ off by default |
| HTTPS (443) | — | — | — | ✓ |
| Modbus TCP (502) | ✓ | ✓ | ✓ | ✓ |
| Modbus TCP over TLS | — | ✓ | — | ✓ |
| Modbus TCP concurrent connections | 2 | 1 | 2 | 2 |
| mDNS discovery | ✓ | ✓ | ✓ | ✓ |
| Readings in encrypted BLE advertising | — | — | ✓ | ✓ |

HTTP factory state: Basic and Basic+ turn it on at every boot; on Lite and Pro it is off until you enable it from the setup page or with `enablehttp`. Once HTTPS is on (Pro), the API on port 80 answers 403.

### 3.1 TLS connection limit

When more TLS services are enabled than there are slots, they start in the order MQTTS > HTTPS > others > Modbus TLS; Modbus TLS without a slot falls back to plaintext.

## 4. Choosing a channel

| You want to | Channel | Document |
|-------------|---------|----------|
| Stream data to a server and send commands | MQTT / MQTTS | [MQTT](03-mqtt.md) |
| Poll and configure from a LAN gateway | HTTP (HTTPS on Pro) | [HTTP](04-http.md) |
| PLC, industrial gateway, EMS | Modbus TCP | [Modbus TCP](05-modbus-tcp.md) |
| Find meters on the LAN | mDNS | [mDNS](06-mdns.md) |
| Set up and configure nearby | Bluetooth | [Quick start](01-quick-start.md) |

## 5. Documents

| Document | Content |
|----------|---------|
| [Quick start](01-quick-start.md) | Setup steps |
| [MQTT](03-mqtt.md) | Topics, commands, MQTTS |
| [HTTP / HTTPS](04-http.md) | Endpoints, sign-in |
| [Modbus TCP](05-modbus-tcp.md) | Register map |
| [mDNS](06-mdns.md) | LAN discovery |
| [Data format](07-data-format.md) | Telemetry JSON fields |
| [Error codes](08-error-codes.md) | The `code` of failure replies |
| [Security and firmware update](09-security-and-update.md) | Read before deployment |
| Developer documents | [Business commands](developer/ble-commands.md), [Plaintext BLE](developer/ble-plaintext.md), [Secured BLE](developer/ble-secured.md), [Crypto protocol](developer/ble-crypto-protocol.md), [Encrypted advertising](developer/ble-advertising.md) |
