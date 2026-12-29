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
6. **Moves are data, not code** (the owner: "refrain from hard coding"). A move is a few key poses with times
   (`{ at, pose }`, JSON), blended smoothly and looped (`lib/pose/moves.ts` plays them, pure). Every move is made or
   adjusted in the move lab, never written by hand in code: today's six figures and Leena's wave, point, "no, no",
   cheer and talking hands are remade there too.
7. **The stick figure stays, always** (the owner: "our fall back plan"). It becomes a third look drawn on the same
   skeleton, chosen in Coach Lab, and it is what the move lab shows. While the new drawing is proven (B), today's drawing
   also stays behind a Coach Lab switch, like the frozen v0.154.0 release.
8. **Mirroring** stays: during a rep the patient's reading sets one joint (a curl sets elbow flexion, a knee extension the
   knee), and the rest of the pose comes from the move. A movement's file says which (`guide.mirror`, replacing `drive` /
   `driveLeft` and the six-way `figure`), so a new exercise brings its own move and nothing in exampleCard changes.

## The order (the owner, 28 Dec: build the move lab first, keep it simple, test it, then the new design)

**A. The skeleton, with no visible change.** Done: `lib/pose/skeleton.ts` (`Pose`, `LIMITS`, `BONES`, `pointsOf`,
`clampPose`, `mirrorPose`, `STANDING`, `SEATED`), `lib/pose/stickFigure.ts` (`drawStick`, `project`, `bones`), and
`skeleton.test.ts`. Not yet drawn anywhere in the app. The trunk turns rigidly about the hips for now; today's drawing
curves the spine in a side bend, which C compares.
- `skeleton.ts`: joints, bone lengths, `LIMITS`, `pointsOf`, and the stick figure drawn from it.
- Tests: standing tall gives today's resting points; shoulder flexion 90 puts the wrist level with the shoulder, in front;
  abduction 90 puts it out to the side; elbow flexion 90 bends the forearm forward; knee flexion folds the shin back;
  limits clamp; the left side mirrors the right.

**B. The move lab, version 1: the simplest thing that makes a move.** A Coach Lab page. Done in v0.161.0 (see
CLAUDE.md); remaking the six figures added hip position, planted feet, a floor and a chair; they are in
`lib/pose/library/`.
- The stick figure, turned with a slider (facing to side on), seated or standing.
- A slider for each joint angle, held inside `LIMITS`; a timeline of key poses (add, move, delete), Play and loop.
- Save and load a move as JSON. Nothing else: no capture, no AI, no new looks.
- Tested two ways: the pure parts (blending, limits, save and load) by unit tests, and the page by a Playwright run
  that makes a move and plays it back. Then the real test: remake today's six figures in it. Anything awkward to do in
  the lab is fixed in the lab, and only then does the work move on.

**C. Draw from moves (a PATCH version).** Done in v0.161.1 (see CLAUDE.md): the side bend's spine now curves.
- The six figures, remade in B, are drawn through the skeleton in both looks; today's drawing stays behind the switch.
- A side-by-side picture sheet (old and new: every figure at 0, 35 and 90 degrees, seated and standing, both looks, at
  rest, half way and at the target) for the owner; the pictures stay in the scratchpad, out of the repo.

**D. Leena's own moves**, remade in the lab: wave, point, "no, no", the cheer, talking hands, sitting on the chair.
`leena.ts` keeps their timing; the special-case fields on `ExampleCardParams` go. Done in v0.161.2 (see CLAUDE.md): wave, no-no, point, cheer and talking hands are lab moves; the chair stays in the drawing.

**E. New moves, made in the lab**, each arriving with its exercise: the standing knee raise first, then marching (knees in
turn, the opposite arm swinging), hands behind the head, shoulder extension, 90/90 and elbow-at-side rotation, horizontal
adduction. The knee raise came in v0.162.0 (lib/pose/library/knee-raise.json).

**F. Moves kept in the database.** A `moves` table (by migration file): the key poses, a status (draft, approved), who
made and who approved it, the clinic. Built-in moves are seeded from their JSON; the move lab saves drafts there; an
exercise template names its move. Row-level security like the templates; the service role stays on the server.

## Physio capture: where this is heading

The owner's goal: "physio will demonstrate the exercise, coach will capture it, AI will analyze and clean it up, physio
will approve it and add to the library and protocols." The road, in stages after F:

1. **Capture.** In the move lab, the physio presses Record and performs the exercise a few times in front of the camera.
   The pose tracker already gives 3D world points (`worldLandmarks`, lib/pose/multiPoseDetector.ts); they are kept for
   the capture only. The physio agrees first, on screen. A real person's movement: kept privately in Supabase storage,
   deletable, never in this public repository, and never in tests.
2. **Joint angles.** The world points are turned into the skeleton's angles frame by frame (the reverse of `pointsOf`),
   held inside `LIMITS`.
3. **Clean-up, in code first.** Smooth the shake; find the repetitions; choose the cleanest one; pick its key poses; make
   left and right match when the exercise is both sides. The result is an ordinary draft move.
4. **AI review.** The AI looks at the angle tracks and suggests what the exercise is: which joint moves, the range,
   the hold, the likely faults, a name and plain words for Leena. Only suggestions, shown beside the move. (Today's
   OpenAI and Anthropic credits are used up; this needs them back.)
5. **Physio approval.** The physio plays the draft from any angle, adjusts key poses with the sliders, and approves it.
   Only approved moves reach patients.
6. **Into the library and protocols.** The approved move and its suggested settings make an exercise template, the
   rows our generator already writes, ready to add to protocols.

**One honest limit.** A captured exercise can be measured and counted only if it uses a joint angle the app already
measures and coaches (shoulder flexion and abduction, elbow, knee, side bend, sit to stand, and those added by then).
Leena can demonstrate anything; counting a new kind of movement still needs its movement file. Making measurement data
as well is the step after this, and is planned when we get there.

## What it won't do

- Change her look: that is step 2 (a rigged 3D character), which this skeleton will drive.
- Change how anything is measured or counted: she only demonstrates and mirrors.
- Slow the phone: about 18 joints of trigonometry a frame is nothing beside the pose tracker.

## Decided (the owner, 28 Dec 2026)

- The stick figure stays, always, as the fall back.
- Build the move lab and don't hard-code moves; simplify it first, test it, then go on to the new design.
- Plan physio capture, to the end: demonstrate, capture, AI clean-up, physio approval, library and protocols.
