import crypto from "node:crypto";
import fs from "node:fs";
import { promisify } from "node:util";
import { ensureDataDirs, getSecretKeyPath } from "./paths";

const scryptAsync = promisify(crypto.scrypt);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

let cachedKeySource = "";
let cachedKeyBuffer: Buffer | null = null;

function getMasterKey(): Buffer {
  const envSecret = process.env.REFBOX_SECRET_KEY?.trim();
  const secretPath = getSecretKeyPath();
  const sourceId = envSecret ? `env:${envSecret}` : `file:${secretPath}`;

  if (cachedKeyBuffer && cachedKeySource === sourceId) {
    return cachedKeyBuffer;
  }

  let rawSecret: string;
  if (envSecret) {
    rawSecret = envSecret;
  } else {
    ensureDataDirs();
    if (fs.existsSync(secretPath)) {
      rawSecret = fs.readFileSync(secretPath, "utf8").trim();
    } else {
      const generated = crypto.randomBytes(32).toString("hex");
      try {
        fs.writeFileSync(secretPath, generated + "\n", {
          encoding: "utf8",
          mode: 0o600,
          flag: "wx",
        });
        rawSecret = generated;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST") {
          rawSecret = fs.readFileSync(secretPath, "utf8").trim();
        } else {
          throw err;
        }
      }
    }
  }

  cachedKeySource = sourceId;
  cachedKeyBuffer = crypto.createHash("sha256").update(rawSecret).digest();
  return cachedKeyBuffer;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEYLEN)) as Buffer;
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const [, , , , salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }
  try {
    const expected = Buffer.from(hashHex, "hex");
    const derived = (await scryptAsync(
      password,
      salt,
      expected.length
    )) as Buffer;
    if (derived.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format");
  }
  const key = getMasterKey();
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const encrypted = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function generateInviteCode(length = 10): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(length);
  let out = "RB-";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}
