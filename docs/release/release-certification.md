# Two-stage release certification

TalentScout separates candidate construction from certification and promotion.
Human and platform testing necessarily happens after packages exist. If those
results are committed back into the candidate, the SHA changes and the packages
are no longer the same build you tested. This process keeps the source
candidate immutable and later reuses the original workflow artifacts
byte-for-byte.

## Stage 1: Construct an immutable candidate

Tagged and accepted-candidate desktop builds upload each platform's renderer source maps to the Sentry release named by the candidate commit SHA. Configure Actions variables `SENTRY_ORG` and `SENTRY_PROJECT` and secrets `SENTRY_AUTH_TOKEN` and `NEXT_PUBLIC_SENTRY_DSN`. Packaging checks the exported renderer for leftover map files.

1. Record the accepted gameplay candidate's full commit SHA, tree SHA, and the
   source workflow run that already carries its long-career evidence. Do not
   push a `v*` tag; the accepted candidate still contains a legacy tag trigger.
2. Dispatch `Package Accepted Candidate` from the protected
   `main` or the selected `release/*` control branch. Supply the exact SHA, tree SHA,
   intended semver label, accepted source run ID, and whether the run is
   verification-only.
3. The workflow re-proves the SHA and tree, runs the bounded core suites, and,
   when production credentials are present, builds native packages, hashes all
   distributables and sidecars, and uploads:
   - `windows-build`
   - `macos-build`
   - `linux-build`
   - `steam-windows`
   - `steam-macos`
   - `steam-linux`
   - `candidate-build-evidence`
4. When signing secrets are present, those candidate packages are the
   production-signed artifacts later reused for promotion.
5. When signing secrets are intentionally absent, the run is verification-only
   and is not eligible for GitHub or Steam promotion.
6. Record the package workflow run ID. This workflow treats the semver value as
   an intended label only; it does not create a tag, publish a GitHub release,
   upload to Steam, or repeat the 20 x 30 soak.

Record these provenance fields together and never mix them across runs:

- intended candidate tag/label
- candidate commit SHA
- candidate source tree
- accepted source workflow run ID
- package workflow run ID
- release-control workflow SHA
- package manifest SHA-256

Artifact retention is 90 days. Rebuild rather than certifying expired or
partially missing candidates.

## Stage 2: Supply independent evidence

Perform NVDA, VoiceOver, moderated usability, moderated paired-career
replayability, physical minimum-hardware, and packaged Windows/macOS/Linux
protocols against the packages from that exact run.

Store the compact machine-readable bundle on an independent branch or commit in:

```text
release-certifications/<candidate-tag>/
```

The directory must contain the filenames declared in
`release-evidence-status.json`. Large recordings may remain in controlled
storage, but the bundle must contain a local result document whose hash is
listed by the attestation. Never include personal participant information.

For Windows, keep the harness output byte-for-byte in `windows-runtime.json`.
Its installed-package journey, Authenticode signature, manifest binding and
automated controls must pass. The eight physical checks deliberately retain
their original `Unverified` status in that file.

Supply `windows-runtime-operator.json` with the attestation format below,
gate ID `packagedWindows`, and package kind `windows-installer`. Include the
SHA-256 of the original harness file in `runtimeEvidenceSha256`, the exact Git
tree in `candidateTreeSha`, the manifest's `workflowRunId` in
`packageWorkflowRunId`, and a description of the host, Windows version and
account used in `environment`. For each of the eight physical controls in the
Windows runtime matrix, record `status`, `observedAt`, a concrete
`observation`, and `evidencePaths` naming retained session records in the same
certification bundle. List each record and its SHA-256 in `evidence`. A single
dated record may document several checks. The checker combines these results
in its report without changing the harness file. Supporting package checks
and ordinary career checks continue to run independently.

The shared attestation format is:

```json
{
  "schemaVersion": 1,
  "evidenceKind": "release-gate-attestation",
  "gateId": "manualNvda",
  "candidateCommitSha": "<full candidate SHA>",
  "candidateTag": "v1.0.0-rc.1",
  "packageManifestSha256": "<SHA-256 of candidate-package-manifest.json>",
  "packageHashes": {
    "windows-installer": "<manifest package SHA-256>"
  },
  "status": "Passed",
  "operator": "Tester or accountable release owner",
  "completedAt": "2026-07-14T12:00:00.000Z",
  "controls": {
    "criticalJourneyCompleted": { "status": "Passed" },
    "seriousBlockersResolved": { "status": "Passed" }
  },
  "evidence": [
    {
      "path": "artifacts/release/generated/certifications/nvda-session.txt",
      "sha256": "<SHA-256 after certification copy>"
    }
  ]
}
```

Evidence paths are written for their final location under
`artifacts/release/generated/certifications/`. The checker rejects missing,
tampered, non-passing, wrong-gate, wrong-tag, wrong-candidate, wrong-package,
or wrong-manifest attestations.

## Validate locally without external changes

Use a clean checkout of the release-control commit recorded in the accepted
bundle. Prepare a separate clean checkout of the exact candidate with its
original packages, source-soak transport, completed package workflow read-backs,
and independent certification files already installed. Then run from the control
checkout:

```text
npm run release:validate-candidate -- --candidate-root="<prepared candidate checkout>"
```

The wrapper re-proves the candidate commit/tree and control revision, fixes the
strict policy and package-manifest paths, and validates the intended label without
creating a Git tag. It launches only the strict evidence checker. The checker may
write local reports and a temporary soak reduction under `artifacts/release/`;
it performs no downloads, uploads, workflow dispatch, tag binding, or publication.
Missing human, provider, package, or source evidence still fails. Successful local
validation is a review result, not an external certification or promotion receipt.

The `Certify and Promote Existing Candidate` workflow is **not** this local path:
it uploads the certification decision and, after success, creates or verifies a
tag even when both publication flags are false. Its GitHub publication option
creates/updates a draft release and its Steam option uploads depots. Those are
separate authorized operations with the read-backs described below.

Sentry now has a mandatory [provider receipt protocol](sentry-provider-receipt.md).
Its machine-readable receipt binds a real installed-package probe, the sanitized
sent event, and the actual provider event/attachment read-backs to the exact
candidate and manifest bytes. A DSN or local sanitizer test cannot satisfy it.

## Certify and promote

Run `Certify and Promote Existing Candidate` manually with:

- the package workflow run ID
- the intended candidate tag
- the independent certification ref
- explicit GitHub and/or Steam publication choices

The workflow checks out the immutable candidate, downloads artifacts from the
specified package run, installs only non-colliding independent evidence, and
runs the strict gate. Independent evidence cannot overwrite the raw GitHub run,
job, or long-career shard evidence already captured in the accepted bundle. It
does not rebuild.

Only after certification passes does the `bind-tag` job create or verify the
lightweight `v*` tag at the certified commit. It uses the repository
`GITHUB_TOKEN`; GitHub suppresses ordinary workflow fan-out caused by that
token, so the legacy tag-triggered soak is not started. Existing conflicting or
annotated tags fail closed. GitHub and Steam promotion both depend on that tag
binding and re-prove it before publication. See GitHub's
[`GITHUB_TOKEN` behavior](https://docs.github.com/en/actions/concepts/security/github_token).

Keep these identities separate:

- the candidate commit SHA identifies the exact source commit
- the candidate source tree identifies the exact repository content that was
  packaged by the original run
- the package workflow run ID identifies the one and only artifact set that
  certification is allowed to reuse

If any one of those changes, the candidate changed and certification must start
over.

Both certification and publication jobs use GitHub environments:

- `release-certification` gates evidence validation and any reviewer approval
  required before promotion can continue
- `production-release` gates publication approval for draft GitHub release
  creation and any final Steam upload

GitHub publication creates a draft only. Steam publication is impossible for a
tag containing a prerelease suffix, even when requested. Only an explicitly
dispatched, fully certified final label that was bound by the post-certification
job can upload depots.

## External/manual gates

These gates stay outside source packaging and must be completed against the
exact candidate artifacts:

- NVDA verification
- VoiceOver verification
- moderated usability
- paired-career replayability or other human long-session validation
- packaged Windows protocol checks
- packaged macOS protocol checks
- packaged Linux protocol checks
- minimum-hardware validation
- real candidate/package-bound Sentry event and attachment read-backs
- store page, pricing, and content-survey completion
- final operator or reviewer approval

## Failure rules

- Never replace a missing original artifact with a rebuild under the same
  certification record.
- Never retag a different commit after testing.
- A changed package hash, manifest hash, candidate SHA, candidate source tree,
  workflow run ID, or evidence file hash requires a new
  candidate/certification cycle.
- A certification branch may evolve without changing the candidate, but every
  promotion run records the exact ref and validates all hashes again.
