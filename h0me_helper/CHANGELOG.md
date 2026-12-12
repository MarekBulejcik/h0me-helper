# Changelog

## 0.9.12

- The PC can be shut down after a number of minutes (script.my_room_pc_shut_down_in takes `minutes`, 1-480).

## 0.9.11
- Approving a phone that is already approved under an older code (a new fingerprint key) replaces the old entry
  and keeps its location report key.

## 0.9.10
- Fix: the phone's home / away (`input_text.h0me_phone_zone`) and battery are written again. They were never
  watched, so every report said "isn't in Home Assistant; skipped" and security never armed from the House app.

## 0.9.9
- The TV's home screen can be opened (House's small Home button: `com.cleanhome.tv` in the open-app list; Home Assistant
  presses the TV's Home key).

## 0.9.8
- The soundbar's volume can be set (`media_player.volume_set`, at most 70 %). New default device: `media_player.bedroom`
  (the Bose in My room; the TV sends its sound there, so the TV itself has no volume to show).
- Up to 90 actions a minute (was 30: a burst of volume taps used them up and every action was refused for a minute).

## 0.9.7
- The TV's volume can go up and down (`media_player.volume_up` / `volume_down`), like its remote.
- The TV's apps can be opened (`script.my_room_tv_open_app`, only a fixed list of apps). New default device:
  `script.my_room_tv_open_app`.

## 0.9.6
- A changed Devices list really applies without a restart now (0.9.5 waited for a settings file Home Assistant
  only writes at start). The helper reads its own saved list every 10 s, which needs the lowest Supervisor
  access ("hassio_api", this app's own info only). New default devices: `script.my_room_tv_turn_on`, `sensor.tv_last_watched`, `script.my_room_tv_resume` (resume the last video).

## 0.9.5
- A changed Devices list applies at once, no restart needed (the helper re-reads its settings when they're saved).

## 0.9.4
- The TV can be paused and resumed (`media_player.media_play_pause`). New default devices:
  `sensor.tv_playback` (what the TV plays) and `input_boolean.tv_lights_follow_video` (the TV dimming switch).
- Shown as "Essentials helper" (the keys page: "Essentials keys"). Same app underneath: settings, approved
  phones and keys stay.

## 0.9.3
- No more `device_tracker.see` (Home Assistant stops it in 2027.5). Where the phone is goes to
  `input_text.h0me_phone_zone`, its battery to `input_number.h0me_phone_battery`; a template device
  tracker in configuration.yaml (`device_tracker.h0me_phone_location`) shows them as a tracker.

## 0.9.2
- **One camera picture** for the House phone app's camera pop-up: fetched once and sent, nothing streams.
  With a phone approved, only when that phone signs it right after a fingerprint.

## 0.9.1
- **The TV** can be switched on and off (only that: no apps, no volume). Add
  `media_player.my_room_mark_tv` to **Devices** in the Configuration tab.

## 0.9.0
- **Home / away from the House app**, in place of the Home Assistant phone app. The House app sends
  where the phone is (Home, Away, or a place you made in the app), its Wi-Fi and its charger. Each
  report is locked with this helper's own key, so H0me carries it but can't read it, and signed by
  an approved phone. The helper writes `device_tracker.h0me_phone`, `input_text.h0me_phone_wifi`
  and `input_text.h0me_phone_charger` (add the two text helpers in configuration.yaml).
- The **H0me keys** page shows the **Pi code**: the House app shows the same code before it trusts
  this helper's key.
- A phone adds a separate report key (it works while the phone is locked, and can only sign reports).

## 0.8.0
- **Phone-signed orders.** The House app signs every order with a key kept on the phone. Approve the
  phone once on the new **H0me keys** page (Home Assistant sidebar; admins only): the code there must
  match the one in the House app. From then on the helper does only orders signed by an approved
  phone; anything else (Claude, the website, a hacked H0me) is refused. H0me can't approve or remove
  phones. Security, camera privacy and picture mode, and the PC's power need the phone's fingerprint
  key. Each signed order works once and only within a minute.
- **Kill switch.** Make a toggle helper named "H0me cut off" (`input_boolean.h0me_cut_off`). While
  it's on, the helper disconnects from H0me and does nothing for it. The House app can switch it on
  (with the fingerprint); only Home Assistant switches it off.
- Once a phone is approved, the camera's picture is sent only when that phone asks.

## 0.7.0
- Camera live view: while someone has House's camera open, H0me asks every few seconds and the
  helper sends snapshots (about three a second) of a camera in its "Devices" list. It stops 20 s
  after H0me stops asking, or at once when the connection ends. Nothing is stored.

## 0.6.0
- Security and the room's own settings: on / off for the room's switches (security mode, auto
  security, presence, manual override, phone sleep override), the control mode (Auto, Sleep), the
  empty-room delay (1–30 min), the camera's picture mode and the AC / humidifier timers (30 min,
  1, 2 or 4 h). Each still only for devices in "Devices".
- The default device list has all of them.

## 0.5.0
- Any light colour: a hue (0–360) and saturation (0–100), both checked here too.

## 0.4.0
- Light colours: one of H0me's offered colour names (red, orange, yellow, lime, cyan, blue,
  purple, deeppink) or a white between 2000 and 6500 K. Nothing else.
- The default device list adds the room's security mode (shown only, never switched).

## 0.3.0
- More safe actions for the Home app: outlets and the humidifier (on, off), scenes (turn on),
  the AC (on, off, temperature 16–30 °C) and the room’s "Set Scene" script (only the scene names
  Off, Normal, Mood, Sleep, Night Path).
- The default device list now has the whole room (for new installs; an existing setup keeps its own).

## 0.2.0
- Actions: H0me can ask to switch a listed device. The helper checks every request against its
  own list first (`src/actions.mjs`): the device must be in "Devices", the action in its table
  (lights: on, off, brightness 1–100 %; switches: on, off), and at most 30 actions a minute.
  Anything else is refused and written to the log.

## 0.1.0
- First version (H0me plan 5, step 1): one connection out to H0me, the listed devices' states
  passed up, online / offline. Takes no commands from H0me yet.
