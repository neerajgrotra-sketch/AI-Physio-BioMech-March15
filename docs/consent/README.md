# Consent wording (drafts)

Drafted 2026-12-03 for the Movement Library (docs/ARCHITECTURE.md D3, D4). **Drafts, not legal advice:** each needs
review by someone who knows Canadian health privacy law (PIPEDA, and provincial law such as Ontario's PHIPA) before
real patients or volunteers see it. Words in [brackets] are for the clinic to fill in.

- `coached-v1.md`: consent to be coached (needed to use Rehably).
- `recordings-v1.md`: optional, the body-point recordings used to improve the system.
- `video-v1.md`: optional, video in capture sessions only.

Each file's text, from the line after the `---` to the end, is stored word for word in `public.consent_texts`
(kind, version, body, sha256, status `draft`), and every consent row names the version agreed to. Consent is taken on
paper at first (`consents.given_via = 'paper'`); staff record it in the admin.

A change to the wording is a new version (a new file, `-v2`, and a new `consent_texts` row), never an edit to an
agreed one. Once reviewed, set the version's status to `approved`.

What withdrawal does (the owner's decision): capture recordings are deleted, rows and files; therapy recordings leave
the Movement Library and every future dataset, and stay with the session record unless the person asks for them to be
deleted too.
