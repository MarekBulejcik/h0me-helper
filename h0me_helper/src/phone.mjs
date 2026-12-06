// The phone's reports (plan 11 step 2): where it is (a zone made in the House app, "home" or "not_home"), its Wi-Fi
// and its charger. They come locked (box.mjs) and signed by an approved phone (keys.mjs); this file only checks what
// is inside and writes it to Home Assistant, in place of the Home Assistant phone app's sensors:
// - input_text.h0me_phone_zone: home / not_home / the zone's name, and input_number.h0me_phone_battery (a template
//   device tracker in configuration.yaml, device_tracker.h0me_phone_location, shows them as a tracker);
// - input_text.h0me_phone_wifi: the Wi-Fi's name, or "<not connected>" (same as the phone app's sensor);
// - input_text.h0me_phone_charger: none / ac / usb / wireless (same as the phone app's sensor).
import { log, warn } from "./log.mjs";

export const WIFI = "input_text.h0me_phone_wifi";
export const CHARGER = "input_text.h0me_phone_charger";
export const ZONE = "input_text.h0me_phone_zone";
export const BATTERY = "input_number.h0me_phone_battery";
const CHARGERS = new Set(["none", "ac", "usb", "wireless"]);

/** A zone's or network's name: letters, digits and a few signs, short. */
const clean = (v, max) => (typeof v === "string" ? v.replace(/[^\p{L}\p{N} .,'()_&+-]/gu, "").trim().slice(0, max) : "");

/** Checks a report's contents. Returns { at, zone, wifi, charger, battery } or null. */
export function readReport(r) {
  if (r?.v !== 1 || typeof r.at !== "number") return null;
  const zone = r.z === "home" || r.z === "not_home" ? r.z : clean(r.z, 40);
  if (!zone) return null;
  const wifi = clean(r.w, 64) || "<not connected>";
  const charger = CHARGERS.has(r.c) ? r.c : null;
  if (!charger) return null;
  const battery = Number.isInteger(r.b) && r.b >= 0 && r.b <= 100 ? r.b : undefined;
  return { at: r.at, zone, wifi, charger, battery };
}

export class Phone {
  /** @param {import("./home-assistant.mjs").HomeAssistant} ha */
  constructor(ha) {
    this.ha = ha;
    /** the newest report's time: an older one arriving late is ignored */
    this.lastAt = 0;
    this.missing = new Set();
  }

  /** Writes one checked report. Returns true when Home Assistant took it. */
  async write(report, phoneName) {
    if (report.at < this.lastAt) return true; // older than what's there: nothing to do
    this.lastAt = report.at;
    const set = async (entityId, value) => {
      if (!this.ha.states.has(entityId)) {
        if (!this.missing.has(entityId)) warn(`${entityId} isn't in Home Assistant (add it to configuration.yaml); skipped`);
        this.missing.add(entityId);
        return true;
      }
      const domain = entityId.split(".")[0];
      if (this.ha.states.get(entityId)?.state === (domain === "input_number" ? String(Number(value).toFixed(1)) : value)) return true;
      return this.ha.call({ domain, service: "set_value", entityId, data: { value } });
    };
    const text = set;
    const seen = await set(ZONE, report.zone);
    if (report.battery !== undefined) await set(BATTERY, report.battery);
    const wifi = await text(WIFI, report.wifi);
    const charger = await text(CHARGER, report.charger);
    log(`Phone (${phoneName}): ${report.zone === "not_home" ? "away" : report.zone}, charger ${report.charger}${seen && wifi && charger ? "" : " (Home Assistant refused part of it)"}`);
    return seen && wifi && charger;
  }
}
