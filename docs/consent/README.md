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

## For the legal review: Leena's look (v0.56.0, the owner's decision 2026-12-06)

Not yet in any consent text. During a session Leena sends a few still pictures of the patient's set-up (at most 8 a
session, 512 px wide, the face pixelated in the browser before sending) to Anthropic's Claude API, a service in the
United States, which describes the set-up (chair, space, light, camera angle, clothing). The pictures are not stored by
Rehably; only the text answer is kept (session log, "What Leena learned"). Patients are told on the welcome screen
before they begin ("To check your set-up, Leena sends a few still pictures to an AI service (in the United States),
with your face blurred. They aren't stored."), and Leena says so as the camera comes on. The clinic can turn it off
(Coach Lab, "Leena looks at the set-up"). To review: whether `coached-v2` should name it, the cross-border transfer
notice under PIPEDA / provincial health privacy law, and Anthropic's retention terms (or a zero-retention agreement).
