// Essentials helper: passes the listed Home Assistant devices' states up to H0me, and does the actions
// H0me asks for, but only those on its own list (actions.mjs).
// Home Assistant → (local) → this helper → (one connection out, encrypted) → H0me.
import { readFileSync } from "node:fs";
import { checkCall, CUT_OFF, GUARDED } from "./actions.mjs";
import { Box } from "./box.mjs";
import { Camera } from "./camera.mjs";
import { H0me } from "./h0me.mjs";
import { HomeAssistant } from "./home-assistant.mjs";
import { Keys } from "./keys.mjs";
import { log, warn } from "./log.mjs";
import { CHARGER, Phone, readReport, WIFI, ZONE, BATTERY } from "./phone.mjs";
import { readOptions, savedEntities } from "./options.mjs";
import { startPanel } from "./panel.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const { options, problems } = readOptions();
if (!options) {
  for (const p of problems) warn(p);
  warn("Fix the Configuration tab and start the app again.");
  // wait a little so Home Assistant doesn't restart it in a fast loop
  setTimeout(() => process.exit(1), 30_000);
} else {
  log(`Essentials helper ${version}. Devices: ${options.entities.join(", ")}`);

  // the helper's own check: only listed devices ever leave the house, whatever Home Assistant sends
  const listed = (state) => options.entities.includes(state.entity_id);
  // a camera's state carries a short-lived picture token: it never leaves the Pi
  const clean = (state) => {
    if (!state?.attributes || !("access_token" in state.attributes || "entity_picture" in state.attributes)) return state;
    const { access_token, entity_picture, ...attributes } = state.attributes;
    return { ...state, attributes };
  };

  // the phones that may give orders (approved only on this helper's page in Home Assistant)
  const keys = new Keys(() => h0me.send({ type: "keys", ...keys.summary() }));
  // the kill switch (Home Assistant's input_boolean.h0me_cut_off): on = H0me is cut off
  const cutOff = () => ha.states.get(CUT_OFF)?.state === "on";

  // at most 30 actions a minute, whatever H0me asks
  let recent = [];
  const onCall = async (msg) => {
    // the reason tells H0me why (so the phone can say so): "not_allowed" = the helper's own list said no,
    // "not_signed" = a phone is approved, so only its signed orders count, "unknown_key" = a phone not approved here
    const answer = (ok, reason) => h0me.send({ type: "result", id: msg.id, ok, ...(reason ? { reason } : {}) });
    const refuse = (reason, why = reason) => {
      warn(`Refused an action from H0me: ${why}`);
      answer(false, reason);
    };
    if (cutOff()) return refuse("cut_off", "H0me is cut off");
    const t = Date.now();
    recent = recent.filter((at) => t - at < 60_000);
    if (recent.length >= 90) return refuse("too_many", "too many in a minute");
    recent.push(t);

    // what is done is what the phone signed, never H0me's own copy of it
    let call = msg;
    let signer = null;
    if (keys.enforced) {
      if (!msg.signed) return refuse("not_signed", "not signed by an approved phone");
      const signed = keys.check(msg.signed);
      if (signed.refused) return refuse(signed.refused, `signature: ${signed.refused}`);
      // a report key only ever signs where the phone is, never an order
      if (signed.kind === "report") return refuse("not_allowed", "a report key can't give orders");
      call = signed.call;
      signer = signed;
      if ((GUARDED.has(call.entity_id) || call.entity_id === CUT_OFF) && signed.kind !== "guard") {
        return refuse("fingerprint_required", `${call.entity_id} needs the phone's fingerprint key`);
      }
    }
    // the kill switch: a phone may switch it on (never off)
    if (call.entity_id === CUT_OFF) {
      if (!signer || call.action !== "turn_on") return refuse("not_allowed", "only an approved phone may cut H0me off");
      const ok = await ha.call({ domain: "input_boolean", service: "turn_on", entityId: CUT_OFF, data: {} });
      log(`Cut off by ${signer.phone}: ${ok ? "done" : "failed"}`);
      return answer(ok);
    }
    const checked = checkCall(call, options.entities);
    if (checked.refused) return refuse("not_allowed", checked.refused);
    const ok = await ha.call(checked);
    const details = Object.keys(checked.data).length ? ` ${JSON.stringify(checked.data)}` : "";
    log(`${checked.domain}.${checked.service} ${checked.entityId}${details}${signer ? ` (${signer.phone})` : ""}: ${ok ? "done" : "failed"}`);
    answer(ok);
  };

  // the phone's locked reports (where it is, its Wi-Fi, its charger): opened only here, written to Home Assistant
  const box = new Box();
  let phone = null;
  let recentReports = [];
  const onReport = async (msg) => {
    const answer = (ok, reason) => h0me.send({ type: "result", id: msg.id, ok, ...(reason ? { reason } : {}) });
    const refuse = (reason, why = reason) => {
      warn(`Refused a phone report: ${why}`);
      answer(false, reason);
    };
    if (cutOff()) return refuse("cut_off", "H0me is cut off");
    const t = Date.now();
    recentReports = recentReports.filter((at) => t - at < 60_000);
    if (recentReports.length >= 20) return refuse("too_many", "too many in a minute");
    recentReports.push(t);
    // only from a phone approved here
    if (!keys.enforced) return refuse("not_signed", "no phone is approved yet");
    const signed = keys.check(msg.signed);
    if (signed.refused) return refuse(signed.refused, `signature: ${signed.refused}`);
    // the phone adds its report key, signed by its everyday key (only while unlocked, in House settings)
    if (signed.call.entity_id === "phone.report_key" && signed.call.action === "add") {
      if (signed.kind !== "cmd") return refuse("not_allowed", "a report key must come signed by the phone's everyday key");
      const added = keys.addReportKey(signed.code, signed.call.data.key);
      if (added) log(`Report key added for ${signed.phone}`);
      return added ? answer(true) : refuse("not_allowed", "not a valid key");
    }
    if (signed.call.entity_id !== "phone.report" || signed.call.action !== "report") return refuse("not_allowed", "not a report");
    const report = readReport(box.open(signed.call.data));
    if (!report) return refuse("bad_report", "couldn't open it (locked for another Pi code?)");
    answer(await phone.write(report, signed.phone));
  };

  // the camera's picture, only while someone watches in House (camera.mjs)
  const camera = new Camera(options, (frame) => h0me.sendBinary(frame));

  const h0me = new H0me(options, {
    version,
    onConnected: () => {
      h0me.send({ type: "snapshot", states: ha.snapshot().filter(listed).map(clean) });
      h0me.send({ type: "keys", ...keys.summary() });
      h0me.send({ type: "box", key: box.publicKey });
    },
    onCall,
    onReport,
    onKey: (msg) => keys.offer(msg),
    onCamera: async (msg) => {
      if (msg.on !== true) return camera.stop();
      // one picture for the phone's camera pop-up: answered like an action when it can't be sent
      if (msg.once === true) {
        const fail = (reason, why = reason) => {
          warn(`Refused a camera picture: ${why}`);
          h0me.send({ type: "result", id: msg.id, ok: false, reason });
        };
        if (cutOff()) return fail("cut_off", "H0me is cut off");
        let entityId = msg.entity_id;
        if (keys.enforced) {
          const signed = keys.check(msg.signed);
          if (!msg.signed) return fail("not_signed", "not signed by an approved phone");
          if (signed.refused) return fail(signed.refused);
          if (signed.kind !== "guard") return fail("fingerprint_required", "not signed right after a fingerprint");
          if (signed.call.action !== "view") return fail("not_allowed", "not a camera view");
          entityId = signed.call.entity_id;
        }
        if (!(await camera.once(entityId))) fail("camera_unavailable", "no picture from the camera");
        return;
      }
      if (cutOff()) return;
      // once a phone is approved, the picture too only for that phone's guard key ("view" the listed camera)
      if (keys.enforced) {
        const signed = keys.check(msg.signed);
        if (signed.refused || signed.kind !== "guard" || signed.call.action !== "view") return warn("Refused the camera: not asked by an approved phone");
        return camera.want(signed.call.entity_id);
      }
      camera.want(msg.entity_id);
    },
    onClosed: () => camera.stop(),
  });
  // the kill switch decides whether H0me is connected at all
  let started = false;
  const follow = () => {
    if (cutOff()) {
      if (!h0me.paused) warn("H0me is cut off (Home Assistant: H0me cut off). Nothing goes to or comes from H0me until it's off.");
      camera.stop();
      h0me.pause();
    } else if (h0me.paused) {
      log("H0me cut off switched off: connecting again");
      h0me.resume();
    } else if (!started) h0me.start();
    started = true;
  };
  // always watched besides Devices: the kill switch and everything a phone report writes (zone and battery were
  // missing until 0.9.10, so home / away never reached Home Assistant)
  const PHONE_WATCH = [CUT_OFF, WIFI, CHARGER, ZONE, BATTERY];
  const ha = new HomeAssistant(
    options,
    {
      onSnapshot: (states) => {
        follow();
        h0me.send({ type: "snapshot", states: states.filter(listed).map(clean) });
      },
      onState: (state) => {
        if (state.entity_id === CUT_OFF) follow();
        if (listed(state)) h0me.send({ type: "state", state: clean(state) });
      },
    },
    PHONE_WATCH,
  );
  phone = new Phone(ha);

  ha.start();

  // A changed Devices list (Configuration tab, or saved through Home Assistant's API) applies within 10 s, without a
  // restart: asked from the Supervisor (the settings file is only written when the app starts), swapped in place
  // (every check reads it), and Home Assistant is subscribed again, which sends H0me the whole picture again.
  // The other settings still need a restart.
  setInterval(async () => {
    const fresh = await savedEntities();
    if (!fresh || fresh.join(",") === options.entities.join(",")) return;
    options.entities.splice(0, options.entities.length, ...fresh);
    ha.watch = [...new Set([...options.entities, ...PHONE_WATCH])];
    log(`Devices changed: ${options.entities.join(", ")}`);
    ha.ws?.close();
  }, 10_000);
  // H0me only once Home Assistant has said whether it's cut off (or after 20 s without Home Assistant)
  setTimeout(() => started || follow(), 20_000);
  const panel = startPanel({ keys, status: () => ({ cutOff: cutOff(), connected: h0me.connected, piCode: box.code }) });

  const stop = () => {
    log("Stopping");
    camera.stop();
    ha.stop();
    h0me.stop();
    panel.close();
    setTimeout(() => process.exit(0), 500);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
