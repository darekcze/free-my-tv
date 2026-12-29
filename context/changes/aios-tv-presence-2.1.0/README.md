# Hospitality Android TV presence integration

## Approved scope
Use Free My TV 2.1.0 with an integrated outbound-only agent, no extra TV app or VPN. Report over HTTPS to the owner-managed AIOS instance. Heartbeat 60 seconds; server marks offline after 180 seconds. Report on/standby/unknown using Android capability; heartbeat is not proof of anyone's presence. Initial enrollment uses provisioned credentials; afterward the device reconnects automatically, no manual server approval. No remote actions in this scope, no application-usage collection, camera, audio, or guest identification.

## Implementation map
- `app/src/io/freemytv/AiosPresenceService.java`: foreground service, registration and heartbeat.
- `app/src/io/freemytv/Secrets.java`: configuration; credentials supplied privately.
- `app/src/io/freemytv/HomeActivity.java`, `HomeReceiver.java`, `app/AndroidManifest.xml`: service startup and declarations.
- Build using `build.sh`; follow `CLAUDE.md` and `tools/check.sh` compatibility gates. Never bypass safety checks for launcher switching. Install only on authorized test device, preserve original launcher recovery.
- Backend: AIOS TV activity history, 90-day history, screen and online durations, start/end sessions, CSV, read-only calendar synchronization, separate planned owner stays, owner-only alerts. A calendar mismatch is a diagnostic signal, not a guest-occupancy determination.

## Product backlog and acceptance
- [x] Existing integrated agent pilot, outbound HTTPS, heartbeat and screen reporting verified on physical Android TV.
- [x] AIOS history and Booking.com busy windows; private TV-scoped push, existing global notification policy preserved.
- [ ] Confirm restart/standby/recovery on real TV and installed build SHA.
- [ ] Confirm complete hospitality launcher implementation against accepted scope: localized guest profile, system locale, PL/EN/DE, automatic theme, local weather, installed apps and popular streaming services; no crypto.
- [ ] Verify welcome, rotatable backgrounds, clock/date/weather, premium screensaver, relaxation and family modes; owner messages, QR guide, direct booking and assistant; owner vs guest mode and checkout cleanup. Do not advertise unverified features as delivered.
- [ ] Verify TMDB and Watchmode configuration privately, region and results.
- [ ] Owner stays calendar maintenance UI; production smoke after changes.
- [ ] Remote actions only with separate approval and least privilege.

## Evidence and rollback
Original agent branch SHA 02b903b041c2a021de73c30a74d6f9dadd06540e. Production history and notification verification completed independently of the full Hospitality UX. Preserve enrollment revocation and safe return to original home screen. For defects, stop agent in settings where supported and use the existing original-launcher recovery workflow; never force-disable system startup components. No secrets or private deployment records in this repo.
