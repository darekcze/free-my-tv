# AIOS LG presence bridge (experimental, opt-in)

Free My TV is a regular webOS app on LG, not a guaranteed always-running system launcher. A page heartbeat would stop when webOS suspends the app (including while watching another app or HDMI), and must not be interpreted as TV power. This optional owner-hosted observer uses the existing paired DC4I TV driver instead. It does not wake, launch, install, pair with, or change the TV. It does not alter the launcher package.

## Contract

On a Mac with the reviewed and paired `dc4i-tv` driver, poll its read-only `status --tv ALIAS` JSON. Only an authenticated SSAP result with a recognized awake power state authorizes an outbound Commander v1 device session. Screen Off and Screen Saver are awake. Explicit standby and lost/uncertain transport are distinguished locally; both stop the lease rather than inventing a heartbeat. A dedicated device UUID and credential identify the TV observation, not the host. The bridge advertises no execution capabilities, accepts no inbound commands, transmits no foreground application, pairing key, network inventory or fabricated resource telemetry, and stops the session on uncertainty. The refresh interval is 15 seconds after each bounded probe.

Commander documents the 45-second lease in [Fleet read API](https://github.com/darekcze/dc4i-commander/blob/main/docs/FLEET-READ-API.md); the existing [AIOS poller](https://github.com/darekcze/AIOS/blob/main/docs/architecture/device-telemetry.md) reads it every 60 seconds. A successful local observation does not prove server authentication or dashboard visibility. Use the authenticated fleet readback as evidence.

**Do not deploy to production yet.** Current Commander classifies a device without Android capabilities as desktop; AIOS accepts only android/desktop in the device-state constraint and may alert on normal TV standby. Before enabling this observer, add a non-alarming TV/accessory device class (including database migration and dashboard changes as needed) and distinguish stale/unreachable from confirmed standby in the dashboard. Agree the single controller owner to prevent duplicate sessions. An app-native presence transport is a separate possible extension, only if webOS background lifecycle and network access are verified. No fake device rows or manual DB heartbeat writes.

## Local provisioning (owner-controlled)

Requires Node.js 22+ and the existing paired DC4I TV driver. Do not copy or regenerate existing SSAP keys. Choose a dedicated UUID, enroll its own high-entropy device token using the existing Commander provisioning process, and keep the raw token only in a local owner-readable file (0600); never use an MCP, fleet-reader, server, Mac or other device credential. The endpoint must be the approved `/device` WebSocket relay, with TLS for any non-loopback address. Do not expose an additional network listener. Use the current reviewed driver hash, not a hash blindly accepted after an update.

Save an owner-only (0600) JSON configuration **outside the repository**. Example (synthetic values; replace them locally):

```json
{
  "deviceId": "00000000-0000-4000-8000-000000000001",
  "deviceName": "LG TV",
  "driver": "/path/to/reviewed/dc4i-tv",
  "driverSha256": "REPLACE_WITH_REVIEWED_SHA256",
  "tvAlias": "livingroom",
  "endpoint": "ws://127.0.0.1:8788/device",
  "tokenFile": "/private/path/to/tv-device-token"
}
```

The endpoint is an example, not a discovery result. Verify the actual relay route and token enrollment first. The driver and path must be owner-controlled and not writable by group/others. The local probe does not read the token, modify the TV or contact Commander:

```sh
node integrations/aios-presence/presence.mjs /private/path/to/presence.json --probe-only
node --test integrations/aios-presence/presence.test.mjs
```

After the fleet/accessory changes, security review and successful single-probe validation, run without `--probe-only` in a controlled foreground session. Verify active → standby → active and lost-pairing/network cases with physical state and AIOS fleet observations. Stop via Ctrl+C, and disable any later supervised job to roll back; revoke only the dedicated TV identity if needed. Do not remove or modify current device enrollments. No operating-system auto-start is configured by this code.
