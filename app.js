import { buildManifest, verifyManifest, sha256Hex, shortHead } from "./chain.js";

const $ = (id) => document.getElementById(id);

async function fileToEntry(file) {
  const buffer = await file.arrayBuffer();
  return {
    path: file.webkitRelativePath || file.name,
    size: file.size,
    sha256: await sha256Hex(buffer),
    file,
  };
}

function humanBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function wireDrop(el, input, handler) {
  el.addEventListener("click", () => input.click());
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("hot"); });
  el.addEventListener("dragleave", () => el.classList.remove("hot"));
  el.addEventListener("drop", async (e) => {
    e.preventDefault();
    el.classList.remove("hot");
    const files = [...e.dataTransfer.files];
    if (files.length) handler(files);
  });
  input.addEventListener("change", () => {
    const files = [...input.files];
    if (files.length) handler(files);
  });
}

// ---------------------------------------------------------------- build side
let currentManifest = null;

async function build(files) {
  const entries = await Promise.all(files.map(fileToEntry));
  currentManifest = await buildManifest(entries, { label: "" });
  const tbody = $("buildTable").querySelector("tbody");
  tbody.innerHTML = "";
  for (const e of currentManifest.files) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td class="path">${escapeHtml(e.path)}</td>
                    <td>${humanBytes(e.size)}</td>
                    <td class="mono" style="font-size:11.5px">${e.sha256.slice(0, 24)}…</td>`;
    tbody.appendChild(tr);
  }
  $("buildTable").hidden = false;
  $("headLine").hidden = false;
  $("headValue").textContent = `${currentManifest.head}  (${currentManifest.file_count} files, ${humanBytes(currentManifest.total_bytes)})`;
  $("download").disabled = false;
  $("copyHead").disabled = false;
}

$("download").addEventListener("click", () => {
  if (!currentManifest) return;
  const blob = new Blob([JSON.stringify(currentManifest, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `chainmark-${shortHead(currentManifest)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

$("copyHead").addEventListener("click", async () => {
  if (!currentManifest) return;
  await navigator.clipboard.writeText(currentManifest.head);
  $("copyHead").textContent = "Copied";
  setTimeout(() => ($("copyHead").textContent = "Copy head hash"), 1200);
});

$("pickFiles").addEventListener("click", () => $("buildInput").click());
$("pickDir").addEventListener("click", () => $("buildDir").click());
wireDrop($("buildDrop"), $("buildInput"), build);
$("buildDir").addEventListener("change", () => build([...$("buildDir").files]));
$("buildInput").addEventListener("change", () => build([...$("buildInput").files]));

// --------------------------------------------------------------- verify side
let verifyFiles = [];

function loadManifest(text) {
  $("manifestText").value = text.trim().slice(0, 200000);
  try {
    JSON.parse(text);
    $("manifestText").style.borderColor = "#2f3948";
  } catch {
    $("manifestText").style.borderColor = "#5a2c2c";
  }
}

async function verify() {
  let manifest;
  try {
    manifest = JSON.parse($("manifestText").value);
  } catch {
    showVerdict(false, "That is not valid JSON, so there is nothing to verify.");
    return;
  }
  const entries = await Promise.all(verifyFiles.map(async (f) => ({
    path: f.webkitRelativePath || f.name,
    size: f.size,
    sha256: await sha256Hex(await f.arrayBuffer()),
  })));
  const result = await verifyManifest(manifest, entries);
  showVerdict(result.ok, result.ok
    ? `Intact. ${result.files.length} file${result.files.length === 1 ? "" : "s"} match the manifest and the chain recomputes to the head hash.`
    : `${result.reason}.`);
  const tbody = $("verifyTable").querySelector("tbody");
  tbody.innerHTML = "";
  for (const f of result.files) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td class="path">${escapeHtml(f.path)}</td>
                    <td><span class="pill ${f.status}">${f.status}</span></td>
                    <td style="color:var(--dim)">${escapeHtml(f.detail || "")}</td>`;
    tbody.appendChild(tr);
  }
  $("verifyTable").hidden = false;
}

function showVerdict(ok, message) {
  const el = $("verdict");
  el.hidden = false;
  el.className = `verdict ${ok ? "ok" : "bad"}`;
  el.textContent = message;
}

wireDrop($("verifyDrop"), $("verifyInput"), async (files) => {
  const json = files.find((f) => f.name.toLowerCase().endsWith(".json"));
  if (json) loadManifest(await json.text());
  verifyFiles = files.filter((f) => f !== json);
  if (verifyFiles.length) {
    showVerdict(true, `${verifyFiles.length} file${verifyFiles.length === 1 ? "" : "s"} loaded. Press Verify.`);
    $("verdict").className = "verdict";
  }
});

$("verifyBtn").addEventListener("click", verify);
$("clearVerify").addEventListener("click", () => {
  $("manifestText").value = "";
  verifyFiles = [];
  $("verifyTable").hidden = true;
  $("verdict").hidden = true;
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
