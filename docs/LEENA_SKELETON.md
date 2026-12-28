# Leena with a whole skeleton (plan)

The owner, 28 Dec 2026, after a picture of an animated trainer: "What will it take for our coach to evolve into something
like this figure… to have same level of limb mobility?" This is step 1 of two: every joint moves, in any combination,
from any angle, in today's look. Step 2, a human-looking 3D character (a rigged model drawn with three.js), comes later
and would be moved by this same skeleton. Not built yet.

## Today

- `lib/pose/exampleCard.ts` (`drawExampleCard`, about 570 lines in one function) already works in 3D: it places points
  (`P3`: x the patient's right, y down, z forward, in torso lengths), turns them by `yawDeg`, projects them and draws the
  parts nearest last (`items.sort`). The two looks (`LOOKS`: woman, man; and the old stick figure) are drawn on those
  points.
- **What's missing is the joints.** Each point is worked out by hand for one of six moves (`Figure`: forward, side, knee,
  stand, bend, curl), each driven by one number (`armDeg`, plus `armDegLeft`). Leena's own moves (`wave`, `point`,
  `headShake`, `cheer`, `gesture`, `chairIn`; timed in `lib/coach/leena.ts`) are more special cases on top.
- So she can't lift a knee while standing, swing the opposite arm, put her hands behind her head, turn the forearm out
  (shoulder rotation) or take an arm back (extension). Those are the moves coming next: the knee raise, Marching on the
  Spot (docs/NEW_EXERCISE.md) and the whole shoulder (BACKLOG.md).
- Callers: SessionRunner, CoachAvatar, SessionReplay, the admin page and `lib/replay/sessionTrack.ts`. No tests draw her.

## The design

1. **A skeleton** (`lib/pose/skeleton.ts`, pure): about 18 joints in a tree from the pelvis (spine, neck, head; each
   shoulder, elbow, wrist; each hip, knee, ankle). Bone lengths in torso lengths, taken from today's drawing so she keeps
   her proportions; the looks' widths (`LOOKS.shoulders`, `hips`...) stay where they are.
2. **A pose** is each joint's angles, by their clinical names, the same ones we measure: shoulder flexion / extension,
   abduction / adduction, internal / external rotation; elbow flexion; hip flexion, abduction; knee flexion; trunk lean,
   side bend and turn; head turn and nod. Plus where the pelvis is (standing, seated, rising) and whether she is on the
   chair. A missing angle is 0, standing tall with the arms by the sides.
3. **Joint limits** (`LIMITS`): each angle is held inside normal adult range, so Leena can never demonstrate a position
   past what a body should do. The physio-facing rule, not a looks rule.
4. **Forward kinematics** (`pointsOf(pose)`, pure): the pose to today's `P3` points, joint by joint down the tree. Only
   plain trigonometry; it's a drawing, not shared between phones.
5. **The drawing** keeps everything after the points: the yaw, the projection, the depth sort, both looks, the face, the
   chair, the target line, the caption. Only the point-making part of `drawExampleCard` is replaced. Parts not
   seen today (the back of a hand turned out, a foot seen from the front with the knee raised) get drawn where needed.
6. **Moves** (`lib/pose/moves.ts`, pure): a move is a few key poses with times (`{ at, pose }`), blended smoothly and
   looped. Today's six figures, and the wave, point, "no, no", cheer and talking hands, become moves.
7. **Mirroring** stays: during a rep the patient's reading sets one joint (a curl sets elbow flexion, a knee extension the
   knee), and the rest of the pose comes from the move. A movement's file says which (`guide.mirror`, replacing `drive` /
   `driveLeft` and the six-way `figure`), so a new exercise brings its own move and nothing in exampleCard changes.

## In PRs

**A. The skeleton, with no visible change.**
- `skeleton.ts`: joints, bone lengths, `LIMITS`, `pointsOf`.
- Tests: standing tall gives today's resting points; shoulder flexion 90 puts the wrist level with the shoulder, in front;
  abduction 90 puts it out to the side; elbow flexion 90 bends the forearm forward; knee flexion folds the shin back;
  limits clamp; the left side mirrors the right.

**B. Draw today's figures from the skeleton (a PATCH version).**
- The six figures as moves, `drawExampleCard` taking its points from `pointsOf`.
- A side-by-side check made with the pre-installed Playwright: old and new pictures of every figure at 0, 35 and 90
  degrees, seated and standing, both looks, at rest, half way and at the target. The owner looks at the sheet; the
  pictures stay in the scratchpad, out of the repo.
- She should look the same. Anything that changes is listed in the PR.

**C. Leena's own moves on the skeleton.**
- Wave, point, "no, no", the cheer, the talking hands and sitting on the chair become moves; `leena.ts` keeps their
  timing. The special-case fields on `ExampleCardParams` go.

**D. The new moves.**
- Standing knee raise (hip and knee flexion), marching (knees in turn with the opposite arm swinging), hands behind the
  head, shoulder extension, 90/90 rotation (internal and external), elbow at the side rotation, horizontal adduction.
- Each is a few key poses; they arrive with the exercises that need them (knee raise first).

**E. A move lab in Coach Lab (optional; the owner decides).**
- A page with a slider for each joint, a timeline of key poses and Play, from any angle. The owner or a physio can make
  and adjust a move without code; it is saved as the move's key poses (JSON) and pasted into the movement's file.

**F. Moves captured from a physio (later; the owner decides).**
- A physio performs a move in front of the camera, and our tracker's 3D joint positions become Leena's key poses
  (angles, smoothed, held inside `LIMITS`).
- Our recordings keep only a few 3D angles today, so this needs its own capture of the tracker's world points.
- A real person's movement: stored privately in Supabase with their consent, never in this public repository.

## What it won't do

- Change her look: that is step 2.
- Change how anything is measured or counted: she only demonstrates and mirrors.
- Slow the phone: about 18 joints of trigonometry a frame is nothing beside the pose tracker.

## Open questions for the owner

1. The move lab (E): build it, or write moves in code for now?
2. Physio capture (F): worth planning once B-D are in?
3. The stick figure (`character: "stick"`): keep it, or retire it with B?
