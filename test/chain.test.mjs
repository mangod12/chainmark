import { test } from "node:test";
import assert from "node:assert/strict";
import { buildManifest, verifyManifest, sha256Text, linkInput } from "../chain.js";

const enc = new TextEncoder();

async function file(path, content) {
  const bytes = enc.encode(content);
  return { path, size: bytes.byteLength, sha256: await sha256Text(content) };
}

test("a manifest verifies against the same files", async () => {
  const files = [await file("a.txt", "alpha"), await file("b.txt", "beta")];
  const manifest = await buildManifest(files);
  const result = await verifyManifest(manifest, files);
  assert.equal(result.ok, true);
  assert.equal(result.files.length, 2);
  assert.deepEqual(result.files.map((f) => f.status), ["intact", "intact"]);
});

test("entries are ordered, so the same set builds the same head", async () => {
  const a = await file("b.txt", "beta");
  const b = await file("a.txt", "alpha");
  const one = await buildManifest([a, b], { now: "2026-01-01T00:00:00Z" });
  const two = await buildManifest([b, a], { now: "2026-01-01T00:00:00Z" });
  assert.equal(one.head, two.head);
  assert.deepEqual(one.files.map((f) => f.path), ["a.txt", "b.txt"]);
});

test("a changed byte is caught and named", async () => {
  const files = [await file("a.txt", "alpha"), await file("b.txt", "beta")];
  const manifest = await buildManifest(files);
  const tampered = [files[0], await file("b.txt", "beta ")];
  const result = await verifyManifest(manifest, tampered);
  assert.equal(result.ok, false);
  const bad = result.files.find((f) => f.path === "b.txt");
  assert.equal(bad.status, "changed");
  assert.equal(result.files.find((f) => f.path === "a.txt").status, "intact");
});

test("a missing file is reported as missing, not as intact", async () => {
  const files = [await file("a.txt", "alpha"), await file("b.txt", "beta")];
  const manifest = await buildManifest(files);
  const result = await verifyManifest(manifest, [files[0]]);
  assert.equal(result.ok, false);
  assert.equal(result.files.find((f) => f.path === "b.txt").status, "missing");
});

test("an extra file the manifest never listed is flagged", async () => {
  const files = [await file("a.txt", "alpha")];
  const manifest = await buildManifest(files);
  const result = await verifyManifest(manifest, [...files, await file("sneaky.txt", "extra")]);
  assert.equal(result.ok, false);
  assert.equal(result.files.find((f) => f.path === "sneaky.txt").status, "unlisted");
});

test("reordering the manifest breaks the chain", async () => {
  const files = [await file("a.txt", "alpha"), await file("b.txt", "beta")];
  const manifest = await buildManifest(files);
  const swapped = { ...manifest, files: [manifest.files[1], manifest.files[0]] };
  const result = await verifyManifest(swapped, files);
  assert.equal(result.ok, false);
  assert.equal(result.head_ok, false);
  assert.equal(result.chain_ok, false);
});

test("editing an entry's own hash breaks its link", async () => {
  const files = [await file("a.txt", "alpha"), await file("b.txt", "beta")];
  const manifest = await buildManifest(files);
  const forged = structuredClone(manifest);
  forged.files[1].sha256 = "0".repeat(64);
  const result = await verifyManifest(forged, files);
  assert.equal(result.chain_ok, false);
  assert.equal(result.ok, false);
});

test("a truncated or foreign document is refused with a reason", async () => {
  assert.equal((await verifyManifest({}, [])).ok, false);
  assert.equal((await verifyManifest(null, [])).ok, false);
  const wrongVersion = await verifyManifest({ version: 99, files: [] }, []);
  assert.match(wrongVersion.reason, /not a Chainmark manifest/);
});

test("the link input is stable across implementations", async () => {
  const entry = { path: "x/y.txt", size: 3, sha256: "a".repeat(64) };
  const prev = "0".repeat(64);
  assert.equal(linkInput(prev, entry), `${prev}\nx/y.txt\n3\n${"a".repeat(64)}`);
});
