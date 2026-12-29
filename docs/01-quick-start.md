# Quick start

Applies to: MyPowerLink Wi-Fi Energy Meter (Basic / Basic+ / Lite / Pro)

## 1. Before you start

- Wire and power the meter as described in the product manual (wiring must be done by a qualified electrician).
- Use an Android phone or a computer with Bluetooth, running Chrome or Edge. iPhone / iPad do not support Web Bluetooth.
- A 2.4 GHz Wi-Fi network and its password.
- Connection credential (see the device label or the leaflet): a Bluetooth password for Basic / Basic+, an 11-digit pairing code or 8-digit PIN for Lite / Pro.

## 2. Open the setup page

Open the MyPowerLink setup page address given by your supplier or service provider (it must be HTTPS) and pick the page for your model:

| Model | Page | Bluetooth service |
|-------|------|-------------------|
| Basic / Basic+ | `ble-plain.html` | `A002` |
| Lite / Pro | `ble-secured.html` | `A003` (encrypted) |

If you are not sure, try either page; it tells you when you need the other one.

## 3. Connect

1. Enter the Bluetooth password (Basic / Basic+) or the pairing code (Lite / Pro).
2. Press "Select device and connect" and choose the device named `model-serial` in the browser dialog. If it is not listed, tick "Show all nearby Bluetooth devices".
3. Continue once the status shows connected.

**Lite / Pro:** after the first connection, complete Wi-Fi setup successfully within the same connection; only then is the pairing stored on the device. Afterwards only the phone or computer that holds the pairing record can reconnect directly; to move to another one, factory reset the meter as described in the product manual.

**Basic / Basic+:** change the factory password under "Change Bluetooth password" on first use.

## 4. Set up Wi-Fi

1. Press "Scan for Wi-Fi" and pick a network, or type its name.
2. Enter the router password and press "Send to meter".
3. Setup succeeded when the page shows an IP address.

On Lite / Pro, "Keep Bluetooth on after Wi-Fi connects" is ticked by default. If you clear it, the meter usually closes its Bluetooth connection entry once it is online, and you can no longer change settings from this page.

## 5. Connect your system (as needed)

- **MQTT:** fill in host, port, client ID, credentials and interval under "MQTT settings", then press "Save and restart". All seven fields are required. See [MQTT](03-mqtt.md).
- **HTTP:** enable HTTP under "Device actions" and restart. See [HTTP](04-http.md).
- **Modbus TCP:** enable Modbus TCP and restart. See [Modbus TCP](05-modbus-tcp.md).

## 6. Check the data

- Press "Read" under "Readings".
- MQTT: subscribe to `{Model}/{SN}/data`; by default one message arrives about every 5 seconds.

## 7. Troubleshooting

| Symptom | What to do |
|---------|------------|
| Meter not listed | Move closer; tick "Show all nearby Bluetooth devices"; make sure no other phone or page is connected; a Lite / Pro meter that joined Wi-Fi without keeping Bluetooth needs a factory reset |
| Unlock failed | Check the Bluetooth password |
| Secure pairing failed | Check the pairing code or PIN |
| Already paired with another phone or computer | Factory reset as described in the product manual, then retry |
| No IP after 30 seconds | Check the Wi-Fi password; use 2.4 GHz; move closer to the router |
| MQTT not connected | Check host, port and credentials; for TLS, make sure the CA certificate has been uploaded |

## 8. Security and updates

Read [Security and firmware update](09-security-and-update.md) before handing over an installation.
