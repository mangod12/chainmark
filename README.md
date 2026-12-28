# Chainmark

A verifiable handoff for files. Drop what you are sending, get a manifest that
commits to every file and to the order you sent them in. The person receiving it
drops the same files plus the manifest and finds out in one second whether
anything changed on the way.

Live: https://mangod12.github.io/chainmark/

Built for Syntax Hacks 2026. Every line was written during the hackathon window.

## The problem

Handing files to someone is the least verifiable thing professionals do all day.
An agency sends a build, a designer sends assets, a student submits work, a
freelancer sends the thing they were paid for. The recipient opens the folder and
has no way to answer the only question that matters later: *is this exactly what
was sent?*

Zip archives do not help: they carry no claim about their own contents, and a
zip can be rebuilt silently. A screenshot of a checksum proves nothing. A
manifest of hashes helps until someone drops a file from the middle of the list
and the rest still verify.

## What it does

Chainmark hashes each file in the browser and links the hashes into a chain:

```
entry(n) = { path, size, sha256, prev = link(n-1) }
link(n)  = sha256( prev + "\n" + path + "\n" + size + "\n" + sha256 )
head     = link(last entry)
```

Every entry commits to the one before it, so the head hash is a claim about the
whole set *and its order*. Verification recomputes the chain from the files the
recipient actually has and reports one line per file:

- `intact` - the bytes match and the chain link recomputes
- `changed` - same path, different bytes or size
- `missing` - in the manifest, not in the folder
- `unlisted` - in the folder, not in the manifest
- `chain-broken` - the manifest's own links do not recompute

## Why it runs in the browser

The files never leave the tab. No upload, no server, no account, no third party
that could log the contents. That is not a marketing point, it is the only
version of this tool worth using: the whole value is being able to hand a
confidential deliverable to a stranger and still prove what you sent.

It also means the tool works offline, and there is nothing to keep running.

## Run it

```bash
python3 -m http.server 8080     # then open http://localhost:8080
node --test test/chain.test.mjs # 9 tests over the chain logic
```

No build step, no dependencies. `index.html`, `app.js`, `chain.js`, and a test
file. ES modules, WebCrypto, nothing else.

## What is proved, and what is not

Proved by the tests:

- the same set of files always produces the same head, whatever order they are
  dropped in
- a single changed byte is caught and named, with the rest still verifying
- a missing file, an extra file, a reordered manifest and a forged entry hash
  each fail, with a reason
- a document that is not a manifest is refused rather than half-read

Not proved, and the UI does not pretend otherwise:

- **This is integrity, not identity.** A manifest says the files match the
  manifest. It does not say who made it. Anyone can build a manifest for any
  files. Turning this into "who sent it" needs a signature over the head hash,
  which is the next thing to build.
- **The hash is SHA-256.** It is the right default. It is not a proof against a
  determined attacker who can also rewrite the manifest and get you to accept
  the new head; that is the signature problem again.
- **Very large folders are slow**, because everything is hashed in one pass in
  the main thread. A worker-based version is the obvious next step.

## What is next

- A signature over the head hash (WebAuthn or a pasted public key), so a
  manifest can be attributed and not just checked.
- A shareable verification page: paste a head hash and a file, get a verdict,
  with no manifest to carry around.
- Streaming hashes in a Web Worker for folders in the thousands of files.
