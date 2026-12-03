# Reference values (norms) for Rehably's movements

What "typical" looks like for people of a given age and sex, from published studies, and how far each can be trusted.
The values in use are in `lib/clinical/referenceValues.ts` (each with its source); this page lists every source looked at,
including the ones not used, and why.

**Rule:** a comparison with a norm is for the physio, never the patient, and is shown as approximate (≈) until Rehably's
camera is checked against an inclinometer (BACKLOG.md, "Camera against an inclinometer").

## In use

### Shoulder flexion and abduction: Gill et al. 2020

- Gill TK, Shanahan EM, Tucker GR, Buchbinder R, Hill CL. *Shoulder range of movement in the general population: age and
  gender stratified normative data using a community-based cohort.* BMC Musculoskelet Disord. 2020;21:676.
  doi:10.1186/s12891-020-03665-9, https://pmc.ncbi.nlm.nih.gov/articles/PMC7549223/. Licence CC BY 4.0.
- 2,404 adults aged 20-91 (51.5% men), North West Adelaide Health Study, Australia, 2004-06. People with shoulder pain or
  stiffness, or rheumatoid arthritis, were left out.
- Active range, standing, one measurement per movement with a digital inclinometer on the upper arm. 0° is the arm at
  the side and 180° overhead: the same scale as Rehably's `*ArmElevationDeg` and `*ShoulderAbductionDeg`.
- Tables 1 (flexion) and 2 (abduction): mean (SD) and median (interquartile range) by sex, side and five-year band
  (20-24 … 80-84, 85+). We copied all of them.
- Limits: one measurement each, the staff's reliability not tested, one city.
- Used on the physio's result screen: the comfortable range from the quick check (`exercise_results.comfortable_range_deg`)
  is placed in a quarter of the patient's band ("≈ lower quarter for women 70-74 (typical 150°, middle half 136-160°)").
  Needs the patient's date of birth and sex (the Mobility section's "Sex (for typical ranges by age)"; it is used for
  nothing else and is not sent to the AI coach). Both-arm exercises use the average of the two sides.

**Why approximate.** Gill measured standing with an inclinometer. Rehably measures with a webcam, often seated, and its
angle reads lower than the true one near overhead (CLAUDE.md, the hand circle notes). A goniometer reads about 10-15°
differently from an inclinometer near the top of the range, so even clinical tools disagree by that much.

### Five-repetition chair stand (CS-5): Gao et al. 2021

- Gao SY, Xia Y, Wu QJ, Chang Q, Zhao YH. *Reference values for five-repetition chair stand test among middle-aged and
  elderly community-dwelling Chinese adults.* Front Med (Lausanne). 2021;8:659107. doi:10.3389/fmed.2021.659107,
  https://pmc.ncbi.nlm.nih.gov/articles/PMC8096929/. Licence CC BY.
- 12,605 community-dwelling adults aged 40 and over (CHARLS 2011-12, China).
- Seconds to stand up five times, arms folded, as fast as possible; percentiles 5, 25, 50, 75 and 95 by sex and band
  (40-44 … 75-79, 80+). We copied Table 1.
- Not shown anywhere yet: Rehably's sit to stand counts reps but isn't timed. A timed five-stand variant is in the
  backlog; `cs5Percentile` is ready for it.

## Looked at, not used (yet)

- **Warden et al.** (shoulder ROM): cited by others but the full text and licence couldn't be confirmed; not copied.
- **OUTDOOR ACTIVE** (Germany, joint ranges in older adults): the age-sex tables are in supplements we couldn't reach.
- **Moromizato et al.** (goniometer, young adults only): useful for method differences, not for our older patients.
- **CDC normal joint range of motion study** (knee and other joints, ages 2-69): the dataset values weren't verified
  against the source files; knee norms wait for that.
- **Trunk side bend**: no age and sex norms for older adults found; the side bend keeps its physio-set target.

## Adding a source

Copy values only from openly licensed papers, with the table and page they came from; add the source to `SOURCES` with
its method, posture, population and limits; add a test that a few values match the paper; list it here.
