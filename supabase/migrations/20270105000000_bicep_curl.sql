-- v0.158.0: Bicep Curl, right and left (the owner's pilot for adding exercises after the streamlining, 27 Dec;
-- docs/NEW_EXERCISE.md). A new exercise type, elbow_flexion, and two system templates. The app measures how far the
-- elbow bends (180 minus its interior angle: 0 straight), side on to the camera, standing or sitting tall with the arm
-- hanging (lib/exercises/movements/elbowFlexion.ts). Fixed lines: counts at 100 degrees of bend, aims for 140, holds
-- 2 s, 8 reps. No weight unless the physio adds one in the plan.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension',
                                     'knee_flexion', 'side_bend', 'elbow_flexion', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps,
   default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec,
   plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees,
   rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_flexion_' || s.side, 'Elbow Flexion — Unilateral ' || initcap(s.side),
  initcap(s.side) || ' Bicep Curl', 'elbow_flexion',
  'Stand, or sit tall, side on to the screen, your ' || s.side || ' arm hanging straight. Keep your elbow by your side and curl your hand up towards your shoulder, hold, then lower it slowly all the way.',
  'Improve ' || s.side || ' elbow flexion range of motion and biceps strength.',
  8, 2000, 1000, 100, false,
  jsonb_build_object(
    'intro', 'Keep your ' || s.side || ' elbow by your side, and curl your hand up towards your shoulder.',
    'lift', 'Curl your hand up, elbow by your side.',
    'hold', jsonb_build_array('Hold it there.', 'Squeeze, and hold.', 'Stay there.', 'Good, hold.'),
    'lower', 'Lower slowly, all the way down.',
    'success_first', 'Good work.',
    'success_rotating', jsonb_build_array('Good.', 'That is it.', 'Well done.', 'Nice and smooth.', 'Nice work.'),
    'correction_height', 'Curl your hand up a little more, towards your shoulder.',
    'correction_hold', 'Hold it up for the whole count.',
    'correction_balance', 'Keep your body still, and bend just your elbow.',
    'exercise_complete', 'Good work on that set.'),
  jsonb_build_object('primary_metric', s.side || 'ElbowFlexionDeg', 'key_landmarks',
    jsonb_build_array(s.side || '_shoulder', s.side || '_elbow', s.side || '_wrist'),
    'threshold_degrees', 100, 'bilateral_check', false, 'confidence_minimum', 0.5),
  'sagittal', 'unilateral_' || s.side, 'encouraging', 'balanced', 0, 140, 150, 100, 'either', 'side', 'degrees', 'upper_body'
from (values ('right'), ('left')) as s(side)
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_flexion_' || s.side);
