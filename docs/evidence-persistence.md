# Evidence persistence and failure recovery

The evidence API is a prototype JSON metadata store at `process.cwd()/evidence.json`.
It does not persist uploaded file contents. Supported text analysis is awaited inside the upload request, not a durable job queue.
The response is withheld until analysis and its status-write attempts finish. Binary
metadata stays unprocessed because content extraction is not implemented.

## Mutation contract

- An absent file with no seal file starts an empty store. Unreadable files, invalid JSON, malformed
  entries, and duplicate IDs produce an error instead of being silently replaced.
- Upload and delete return success only after the metadata replacement succeeds.
  Replacement writes a unique, exclusive temporary file in the same directory,
  with owner-only permissions (0600), then renames it over the destination. Write or rename failures preserve the
  previous destination bytes and return HTTP 500. Temporary-file cleanup is
  attempted; cleanup failures are logged without hiding the original error.
- File-valued metadata fields and text supplied instead of an uploaded file are
  rejected with HTTP 400 before touching storage.
- Failed initial upload persistence does not start analysis. The upload form keeps
  its selected file and fields for retry when the API reports failure.
- Analysis/status writes can fail before the upload response. Failures are logged;
  the route attempts to persist `failed`, and also catches failure of that attempt.
  A subsequent GET reports only the last successfully persisted state, which may
  remain `pending` or `analyzing`. There is no automatic restart recovery.
- Upload requires a user/admin role; authenticated auditors retain read access.
  Deletion remains admin-only. No automatic verification or human sign-off is implemented.

## Evidence seals

Each successful write appends one line to `evidence-seals.jsonl`: algorithm, tree size,
Merkle root, time, the record hashes that changed, and the hash of the previous seal.
Every read rebuilds the ledger from `evidence.json` and compares it with the last seal.

| `status` | Meaning |
|---|---|
| `verified` | The records match the last seal and the seal chain is intact |
| `empty` | No records and no seal: nothing has been stored yet |
| `tampered` | Anything else. `reason` is `records do not match the seal` (with `brokenAt`, the first differing record in manifest order), `seal chain broken`, or `seal missing` |

- Manifest and OSCAL requests answer HTTP 409 with the `verification` details unless
  the store is `verified` or `empty`. List and single-record reads still return the
  records, with the same details under `integrity`.
- Uploads and deletes are refused with HTTP 409 while records do not match their seal
  or the seal chain is broken, so a later write cannot cover a change.
- A store with records but no seal still accepts uploads and deletes, but nothing
  seals it: it stays `tampered` / `seal missing` until an admin takes the step below.
- If a seal cannot be written, the record change is undone and the request fails.

A crash between the record write and the seal write leaves records one step ahead of
the seal. That reads as `tampered`, because it cannot be told apart from an edit. To
recover, restore an `evidence.json` that matches the last seal. If there is none,
review the records, move the seal file aside (keep it, it is evidence) and seal again.

Deleting both files at once looks like a new, empty store.

### Sealing an existing store

A store written before seals existed must be sealed once, on purpose. Review the
records first: this step vouches for them exactly as they are, including any earlier
edits. If the seal file was there before and is now gone, find out why instead.

1. As an admin, `GET /api/evidence?format=manifest` answers 409 with `verification.root`.
2. Send that root back:

```sh
curl -X PATCH http://localhost:3000/api/evidence \
  -H 'Content-Type: application/json' -H "Cookie: $ADMIN_SESSION_COOKIE" \
  -d '{"operation":"seal-existing-store","expectedRoot":"<verification.root>"}'
```

It is refused if any seal already exists or the root has changed. The first line of
the seal file then says `"kind":"first-seal"`: nothing before that time is vouched for.

### Limits

Seals are not signed, and both files sit in the same directory. Someone who
can write to both can edit records and build matching seals, or restore older copies
of both. Keep the latest root somewhere they cannot write, and compare it. On Linux,
making the seal file append-only (`chattr +a`, needs root) keeps earlier seals from
being rewritten. It does not stop a forged seal being added after them.

## Durability

This is not a multi-process transaction protocol or a power-loss durability
promise: there is no locking, database transaction, or filesystem `fsync` step.
Shared multi-instance deployments need an appropriate database and job queue.
These tests do not establish compliance certification or a security audit.

## Credential-free failure/retry demonstration

After `npm ci`, run:

```sh
npm test -- --runInBand __tests__/api/evidence-persistence.test.ts
npm test -- --runInBand __tests__/api/evidence-seal.test.ts
npm test -- --runInBand __tests__/app/evidence-upload-retry.test.tsx
```

The route tests invoke the actual POST, GET and DELETE handlers with synthetic
sessions and documents, mocked Gemini analysis, and an isolated in-memory
filesystem. They inject read, partial-write, rename and awaited analysis/status failures,
check unchanged previous bytes, retry uploads, and verify the new record with a
fresh GET. They never touch the repository's evidence file or call Gemini.
The seal tests run the same handlers on a temporary directory and edit the files
behind the app.

The UI test renders the actual evidence page with mocked HTTP responses. It checks
that a failed upload keeps the file, fields and modal, that retry sends the same
values, and that the subsequent GET renders the saved record. This is a component
regression, not a live-browser or production-storage test.

The existing CI matrix remains unchanged: Node 22 and 24 run typechecking, lint,
all Jest tests, and the Next.js build. Existing baseline tests are retained.
