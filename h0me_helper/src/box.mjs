// The Pi's own lock for the phone's reports (where the phone is, its Wi-Fi, its charger). The phone locks each
// report with this key's public half; only this helper can open it. H0me carries the locked report and can't read it.
//
// The public half reaches the phone through H0me, so the phone shows its code ("Pi code") and this helper's page in
// Home Assistant shows the same code: if they match, H0me didn't swap in a key of its own.
//
// A report: the phone makes a one-time P-256 key, agrees a secret with this key (ECDH), turns it into an AES-256 key
// (HKDF-SHA256, salt = the one-time public key, info "h0me-report-v1") and locks the JSON with AES-256-GCM.
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";

const BOX_FILE = process.env.BOX_FILE ?? "/data/box.json";
const CODE_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const INFO = Buffer.from("h0me-report-v1");

export class Box {
  constructor() {
    let saved = null;
    try {
      saved = JSON.parse(readFileSync(BOX_FILE, "utf8"));
    } catch {
      // first start: made below
    }
    if (saved?.private) {
      this.private = createPrivateKey({ key: Buffer.from(saved.private, "base64"), format: "der", type: "pkcs8" });
    } else {
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      this.private = privateKey;
      const tmp = `${BOX_FILE}.tmp`;
      writeFileSync(tmp, JSON.stringify({ private: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64") }), { mode: 0o600 });
      renameSync(tmp, BOX_FILE);
    }
    this.publicDer = createPublicKey(this.private).export({ format: "der", type: "spki" });
  }

  /** The public half (SPKI, base64): sent up to H0me for the phone. */
  get publicKey() {
    return this.publicDer.toString("base64");
  }

  /** "Pi code", e.g. "4MP-K7Q": the phone works out the same from the key it got. */
  get code() {
    const h = createHash("sha256").update(this.publicDer).digest();
    let code = "";
    for (let i = 0; i < 6; i++) code += CODE_LETTERS[h[i] % 32];
    return `${code.slice(0, 3)}-${code.slice(3)}`;
  }

  /**
   * Opens a locked report { x: one-time public key (SPKI b64), i: 12-byte IV (b64), c: locked bytes + 16-byte tag (b64) }.
   * Returns the parsed JSON, or null when it isn't one of ours.
   */
  open(sealed) {
    try {
      if (typeof sealed?.x !== "string" || typeof sealed.i !== "string" || typeof sealed.c !== "string") return null;
      if (sealed.x.length > 200 || sealed.i.length > 40 || sealed.c.length > 2000) return null;
      const oneTimeDer = Buffer.from(sealed.x, "base64");
      const oneTime = createPublicKey({ key: oneTimeDer, format: "der", type: "spki" });
      if (oneTime.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
      const secret = diffieHellman({ privateKey: this.private, publicKey: oneTime });
      const key = Buffer.from(hkdfSync("sha256", secret, oneTimeDer, INFO, 32));
      const iv = Buffer.from(sealed.i, "base64");
      const all = Buffer.from(sealed.c, "base64");
      if (iv.length !== 12 || all.length < 17) return null;
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(all.subarray(all.length - 16));
      const plain = Buffer.concat([decipher.update(all.subarray(0, all.length - 16)), decipher.final()]);
      return JSON.parse(plain.toString("utf8"));
    } catch {
      return null;
    }
  }
}
