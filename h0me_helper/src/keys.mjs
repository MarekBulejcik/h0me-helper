// Phone keys: which phones may give orders. A phone sends its two public keys through H0me; they wait
// here until the owner approves them on this helper's own page inside Home Assistant (panel.mjs).
// H0me can only add waiting keys, never approve or remove one. Once any phone is approved, every
// action must carry that phone's signature (main.mjs refuses the rest).
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { warn } from "./log.mjs";

const KEYS_FILE = process.env.KEYS_FILE ?? "/data/keys.json";
const MAX_WAITING = 5;
const WAIT_FOR = 24 * 3600_000;
/** How far the phone's clock may be from the Pi's. */
const CLOCK_SLACK = 60_000;
const CODE_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

const sha256 = (...parts) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};

/** A key's id: the first 8 bytes of its public key's SHA-256, as hex (the phone works it out the same way). */
export const keyId = (spki) => sha256(spki).subarray(0, 8).toString("hex");

/** The code shown on the phone and on the approval page, e.g. "K7Q-4MP": the same only for the same two keys. */
export function pairCode(cmdSpki, guardSpki) {
  const h = sha256(cmdSpki, guardSpki);
  let code = "";
  for (let i = 0; i < 6; i++) code += CODE_LETTERS[h[i] % 32];
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

/** A P-256 public key in SPKI form (base64), or null. */
function readKey(b64) {
  if (typeof b64 !== "string" || b64.length > 400) return null;
  try {
    const der = Buffer.from(b64, "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    return { der, key };
  } catch {
    return null;
  }
}

export class Keys {
  /** @param {() => void} onChange called when the approved or waiting keys change */
  constructor(onChange) {
    this.onChange = onChange;
    /** @type {{ approved: object[], waiting: object[] }} */
    this.data = { approved: [], waiting: [] };
    try {
      const raw = JSON.parse(readFileSync(KEYS_FILE, "utf8"));
      this.data = { approved: Array.isArray(raw.approved) ? raw.approved : [], waiting: Array.isArray(raw.waiting) ? raw.waiting : [] };
    } catch {
      // no file yet: no phone approved
    }
    /** key id → { key, kind: "cmd" | "guard" | "report", name, code } (a report key signs only location reports) */
    this.byId = new Map();
    this.index();
    /** random part → when it may be forgotten */
    this.seen = new Map();
  }

  index() {
    this.byId.clear();
    for (const phone of this.data.approved) {
      for (const kind of ["cmd", "guard", "report"]) {
        const k = readKey(phone[kind]);
        if (k) this.byId.set(keyId(k.der), { key: k.key, kind, name: phone.name, code: phone.code });
      }
    }
  }

  save() {
    const tmp = `${KEYS_FILE}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, KEYS_FILE);
    this.index();
    this.onChange();
  }

  /** True once a phone is approved: from then on only signed actions are done. */
  get enforced() {
    return this.data.approved.length > 0;
  }

  waiting() {
    const t = Date.now();
    return this.data.waiting.filter((w) => t - w.at < WAIT_FOR);
  }

  /** A phone asked (through H0me) to be approved. Nothing changes until the owner approves it here. */
  offer(msg) {
    const cmd = readKey(msg?.cmd);
    const guard = readKey(msg?.guard);
    if (!cmd || !guard) return warn("H0me passed on a phone key that isn't a valid P-256 key; ignored");
    const name = typeof msg.name === "string" ? msg.name.replace(/[^\p{L}\p{N} .'()-]/gu, "").slice(0, 40) || "Phone" : "Phone";
    const code = pairCode(cmd.der, guard.der);
    if (this.data.approved.some((p) => p.code === code)) return this.onChange(); // already approved: just tell H0me again
    const waiting = this.waiting().filter((w) => w.code !== code);
    waiting.push({ cmd: msg.cmd, guard: msg.guard, name, code, at: Date.now() });
    this.data.waiting = waiting.slice(-MAX_WAITING);
    this.save();
  }

  approve(code) {
    const phone = this.waiting().find((w) => w.code === code);
    if (!phone) return false;
    this.data.waiting = this.data.waiting.filter((w) => w.code !== code);
    // the same phone again with a new fingerprint key (House 0.9.15 changed it): replaces its old entry and keeps
    // its location report key, so reports go on without setting Location up again
    const before = this.data.approved.find((p) => p.cmd === phone.cmd);
    this.data.approved = this.data.approved.filter((p) => p.cmd !== phone.cmd);
    this.data.approved.push({ ...phone, ...(before?.report ? { report: before.report } : {}), at: Date.now() });
    this.save();
    return true;
  }

  decline(code) {
    this.data.waiting = this.data.waiting.filter((w) => w.code !== code);
    this.save();
  }

  remove(code) {
    this.data.approved = this.data.approved.filter((p) => p.code !== code);
    this.save();
  }

  /**
   * An approved phone's report key (it works while the phone is locked, so it may only sign location reports). Only
   * accepted in a message signed by that phone's everyday key (main.mjs checks), so H0me can't add one.
   */
  addReportKey(code, b64) {
    const phone = this.data.approved.find((p) => p.code === code);
    if (!phone || !readKey(b64)) return false;
    if (phone.report !== b64) {
      phone.report = b64;
      this.save();
    }
    return true;
  }

  /** What H0me may know (so the phone can show "approved"): codes and names, nothing secret. */
  summary() {
    return {
      enforced: this.enforced,
      approved: this.data.approved.map((p) => p.code),
      waiting: this.waiting().map((w) => w.code),
    };
  }

  /**
   * Checks a signed action: { p: the phone's JSON line, s: its signature (base64 DER) }.
   * Returns { kind, phone, call: { entity_id, action, data } } or { refused: reason }.
   */
  check(signed) {
    const p = typeof signed?.p === "string" && signed.p.length <= 2000 ? signed.p : null;
    const s = typeof signed?.s === "string" && signed.s.length <= 200 ? signed.s : null;
    if (!p || !s) return { refused: "bad_signature" };
    let line;
    try {
      line = JSON.parse(p);
    } catch {
      return { refused: "bad_signature" };
    }
    if (line?.v !== 1 || typeof line.k !== "string" || typeof line.n !== "string" || line.n.length < 8 || line.n.length > 64) {
      return { refused: "bad_signature" };
    }
    const signer = this.byId.get(line.k);
    if (!signer) return { refused: "unknown_key" };
    if (!verify("sha256", Buffer.from(p, "utf8"), signer.key, Buffer.from(s, "base64"))) return { refused: "bad_signature" };
    const t = Date.now();
    if (typeof line.t !== "number" || Math.abs(t - line.t) > CLOCK_SLACK) return { refused: "stale" };
    for (const [n, until] of this.seen) if (until < t) this.seen.delete(n);
    if (this.seen.has(line.n)) return { refused: "replayed" };
    if (this.seen.size > 5000) return { refused: "too_many" };
    this.seen.set(line.n, t + 2 * CLOCK_SLACK);
    const data = line.d && typeof line.d === "object" && !Array.isArray(line.d) ? line.d : {};
    return { kind: signer.kind, phone: signer.name, code: signer.code, call: { entity_id: line.e, action: line.a, data } };
  }
}
