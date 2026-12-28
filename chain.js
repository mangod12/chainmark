/**
 * Chainmark - the part that has to be correct.
 *
 * A manifest is a list of files, each with its own SHA-256, linked into a
 * chain: every entry commits to the entry before it, so removing, reordering
 * or editing a file anywhere in the list changes the head hash. Verification
 * recomputes the chain from the files the recipient actually has and says
 * exactly which file broke it.
 *
 * Kept free of DOM code so it can be tested in node and reasoned about alone.
 */

export const MANIFEST_VERSION = 1;

/** Hex SHA-256 of an ArrayBuffer, via WebCrypto (browser) or node:crypto. */
export async function sha256Hex(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(Buffer.from(buffer)).digest("hex");
}

/** SHA-256 over a UTF-8 string, used for the chain links. */
export async function sha256Text(text) {
  const bytes = new TextEncoder().encode(text);
  return sha256Hex(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** The canonical string an entry commits to. Field order is fixed on purpose:
 *  two implementations that agree on this string agree on the chain. */
export function linkInput(prev, entry) {
  return [prev, entry.path, String(entry.size), entry.sha256].join("\n");
}

/** Build a manifest from already-hashed files. Deterministic given the order. */
export async function buildManifest(files, { label = "", now = null } = {}) {
  const ordered = [...files].sort((a, b) => a.path.localeCompare(b.path));
  let prev = "0".repeat(64);
  const entries = [];
  for (const file of ordered) {
    const link = await sha256Text(linkInput(prev, file));
    entries.push({ path: file.path, size: file.size, sha256: file.sha256, prev, link });
    prev = link;
  }
  return {
    version: MANIFEST_VERSION,
    label,
    created_at: now ?? new Date().toISOString(),
    files: entries,
    head: prev,
    file_count: entries.length,
    total_bytes: entries.reduce((n, e) => n + e.size, 0),
  };
}

/**
 * Verify a manifest against the files the recipient actually has.
 * Returns per-file status plus a verdict for the manifest as a whole.
 */
export async function verifyManifest(manifest, files) {
  if (!manifest || manifest.version !== MANIFEST_VERSION || !Array.isArray(manifest.files)) {
    return { ok: false, reason: "not a Chainmark manifest", files: [] };
  }
  const byPath = new Map(files.map((f) => [f.path, f]));
  const results = [];
  let prev = "0".repeat(64);
  let chainOk = true;

  for (const entry of manifest.files) {
    const actual = byPath.get(entry.path);
    const expectedLink = await sha256Text(linkInput(prev, entry));
    const linkOk = expectedLink === entry.link && entry.prev === prev;
    if (!linkOk) chainOk = false;

    let status;
    let detail = "";
    if (!actual) {
      status = "missing";
    } else if (actual.sha256 !== entry.sha256) {
      status = "changed";
      detail = `sha256 ${actual.sha256.slice(0, 12)}… vs ${entry.sha256.slice(0, 12)}…`;
    } else if (actual.size !== entry.size) {
      status = "changed";
      detail = `size ${actual.size} vs ${entry.size}`;
    } else {
      status = linkOk ? "intact" : "chain-broken";
    }
    if (!linkOk && status === "intact") status = "chain-broken";
    results.push({ path: entry.path, status, detail, link_ok: linkOk });
    prev = entry.link;
  }

  const listed = new Set(manifest.files.map((e) => e.path));
  const extra = files.map((f) => f.path).filter((p) => !listed.has(p));
  for (const path of extra) {
    results.push({ path, status: "unlisted", detail: "file is not in the manifest", link_ok: true });
  }

  const headOk = prev === manifest.head;
  const anyBad = results.some((r) => r.status !== "intact");
  return {
    ok: chainOk && headOk && !anyBad,
    reason: headOk
      ? chainOk
        ? anyBad
          ? "manifest intact, files differ"
          : "every file matches the manifest"
        : "the manifest's chain does not recompute"
      : "head hash does not match the chain",
    files: results,
    head_ok: headOk,
    chain_ok: chainOk,
  };
}

/** A one-line summary a person can paste next to a deliverable. */
export function shortHead(manifest) {
  return manifest.head.slice(0, 16);
}
