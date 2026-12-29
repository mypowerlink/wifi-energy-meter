# Security and firmware update

Applies to: MyPowerLink Wi-Fi Energy Meter (Basic / Basic+ / Lite / Pro)

## 1. Checks before deployment

| Item | What it means | Recommendation |
|------|---------------|----------------|
| Web password | Not set at the factory; anyone who can reach the device IP can read data, change settings, restart or factory reset | Set a Web password (see [HTTP](04-http.md)) |
| Plain HTTP | Password and token travel unencrypted in the URL | Use on controlled LANs only; prefer HTTPS on Pro |
| MQTT password readable | HTTP `/model` and `/snapshot` return the MQTT password in clear text | Give each device its own account; set a Web password |
| Modbus TCP | No authentication; writing a control register resets energy counters | Enable only on trusted networks |
| MQTT command topic | Whoever can publish to `/cmd` controls the device | Restrict publishers with broker permissions; use MQTTS |
| Bluetooth (Basic / Basic+) | Plaintext channel; the Wi-Fi password is not encrypted during setup | Change the factory Bluetooth password; set up where nobody can listen in |
| WebSocket (port 81) | No authentication | Turn it off when unused: `{"cmd":"enablewebsocket","enable":false}`, then restart |
| Internet exposure | The device interfaces are not meant to face the internet | Do not port-forward them |

## 2. Firmware update

Update the firmware manually with the **firmware URL provided by your supplier**. Use either method (replace `<firmware URL>` with that address):

- HTTP: `GET /ota?url=<firmware URL>`. URL-encode the address if it contains special characters; add `token` if a Web password is set.
- Bluetooth (the setup page, "Advanced: custom command") or MQTT `/cmd`:

```json
{"cmd":"startota","url":"<firmware URL>"}
```

Query progress with `{"cmd":"otaprogress"}`; success is `otastatus` `0` with progress 100. See the [business command reference](developer/ble-commands.md) for the status values.

Note:

- Do not cut power during an update.
- Use only addresses and firmware provided by your supplier.
- Anyone who can publish to `/cmd` or reach the HTTP interface can also start an update; restrict access as in section 1.
