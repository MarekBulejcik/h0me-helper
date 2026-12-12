// The helper's own list of safe actions. H0me checks its list first; this is the second check,
// on the Pi, so even someone in control of H0me's server could do nothing else.
// An action passes only if its device is in the "Devices" setting AND the action is in this table
// AND every detail it carries is listed here and in range.

const int = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const num = (min, max) => (v) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const oneOf = (...values) => (v) => typeof v === "string" && values.includes(v);
// two numbers, each in its range (a colour's hue 0–360 and saturation 0–100)
const pair = (a, b) => (v) => Array.isArray(v) && v.length === 2 && num(...a)(v[0]) && num(...b)(v[1]);

/** domain → action → the details it may carry, each with its check. */
const SAFE = {
  // brightness, and a colour: one of H0me's quick colour names, any hue and saturation, or a white's warmth in kelvin
  light: {
    turn_on: {
      brightness_pct: int(1, 100),
      color_name: oneOf("red", "orange", "yellow", "lime", "cyan", "blue", "purple", "deeppink"),
      hs_color: pair([0, 360], [0, 100]),
      color_temp_kelvin: int(2000, 6500),
    },
    turn_off: {},
  },
  switch: { turn_on: {}, turn_off: {} },
  // the TV: on / off, play / pause, volume up / down (no apps); the soundbar: its volume, at most 70 %
  media_player: { turn_on: {}, turn_off: {}, media_play_pause: {}, volume_up: {}, volume_down: {}, volume_set: { volume_level: num(0, 0.7) } },
  // the room's on / off settings (security mode, auto security, presence, manual override…)
  input_boolean: { turn_on: {}, turn_off: {} },
  // the room's control mode
  input_select: { select_option: { option: oneOf("Auto", "Sleep") } },
  // the empty-room delay, in minutes
  input_number: { set_value: { value: int(1, 30) } },
  // the camera's picture mode
  select: { select_option: { option: oneOf("auto", "color", "blackwhite") } },
  humidifier: { turn_on: {}, turn_off: {} },
  scene: { turn_on: {} },
  climate: { turn_on: {}, turn_off: {}, set_temperature: { temperature: num(16, 30) } },
  // scripts only get a scene name (the room's "Set Scene" script), a timer length (the AC / humidifier timers), a TV app or the PC's shut-down minutes
  script: {
    turn_on: {
      scene_name: oneOf("Off", "Normal", "Mood", "Sleep", "Night Path"),
      duration: oneOf("00:30:00", "01:00:00", "02:00:00", "04:00:00"),
      // minutes until the PC shuts down (script.my_room_pc_shut_down_in)
      minutes: int(1, 480),
      // the TV app to open (script.my_room_tv_open_app)
      app: oneOf("com.netflix.ninja", "com.google.android.youtube.tv", "com.crunchyroll.crunchyroid", "com.disney.disneyplus", "com.amazon.amazonvideo.livingroom", "com.spotify.tv.android", "org.videolan.vlc", "com.google.android.youtube.tvmusic", "com.wbd.stream", "com.apple.atve.androidtv.appletv", "com.cleanhome.tv"),
    },
  },
};

/**
 * Actions on these need the phone's guard key (signed right after its fingerprint or PIN): anything that changes
 * how the room is guarded, and the PC's power. The everyday key can't do them.
 */
export const GUARDED = new Set([
  "input_boolean.my_room_security_mode",
  "input_boolean.my_room_auto_security_enabled",
  "switch.my_room_privacy_mode",
  "select.my_room_day_night_mode",
  "switch.shelf_lights_outlet",
]);

/**
 * The kill switch: while it's on, the helper cuts H0me off (main.mjs). H0me may only switch it ON, with a
 * phone's guard signature; only Home Assistant switches it off again. Never in the Devices list, never sent up.
 */
export const CUT_OFF = "input_boolean.h0me_cut_off";

/**
 * Checks a call from H0me. Returns { domain, service, entityId, data } to pass to Home Assistant,
 * or { refused: "reason" }.
 */
export function checkCall(call, entities) {
  const entityId = call?.entity_id;
  if (typeof entityId !== "string" || !entities.includes(entityId)) return { refused: "device not in this helper's list" };
  const domain = entityId.split(".")[0];
  const allowedData = Object.hasOwn(SAFE, domain) && Object.hasOwn(SAFE[domain], call.action) ? SAFE[domain][call.action] : null;
  if (!allowedData) return { refused: `action ${domain}.${call.action} not allowed` };

  const data = {};
  const given = call.data && typeof call.data === "object" ? call.data : {};
  for (const [key, value] of Object.entries(given)) {
    const check = Object.hasOwn(allowedData, key) ? allowedData[key] : null;
    if (!check) return { refused: `detail ${key} not allowed` };
    if (!check(value)) return { refused: `${key} not allowed: ${JSON.stringify(value).slice(0, 30)}` };
    data[key] = value;
  }
  // a script's details are its variables
  return { domain, service: call.action, entityId, data: domain === "script" ? { variables: data } : data };
}
