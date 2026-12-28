-- v0.160.0: Both Arms Bicep Curl (the owner's request after the curl run on 2026-12-28). Right and Left Bicep Curl are already there and are skipped.
-- Generated from lib/exercises/movements/ (elbow_flexion) by scripts/template-sql.ts: change the movement's file and
-- generate again rather than editing this by hand.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension', 'knee_flexion', 'side_bend', 'elbow_flexion', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_flexion_right',
  'Elbow Flexion — Unilateral Right',
  'Right Bicep Curl',
  'elbow_flexion',
  'Stand, or sit tall, side on to the screen, your right arm hanging straight. Keep your elbow by your side and curl your hand up towards your shoulder, hold, then lower it slowly all the way.',
  'Improve right elbow flexion range of motion and biceps strength.',
  8,
  2000,
  1000,
  100,
  false,
  '{"intro":"Keep your right elbow by your side, and curl your hand up towards your shoulder.","lift":"Curl your hand up, elbow by your side.","hold":["Hold it there.","Squeeze, and hold.","Stay there.","Good, hold."],"lower":"Lower slowly, all the way down.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and smooth.","Nice work."],"correction_height":"Curl your hand up a little more, towards your shoulder.","correction_hold":"Hold it up for the whole count.","correction_balance":"Keep your body still, and bend just your elbow.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"rightElbowFlexionDeg","key_landmarks":["right_shoulder","right_elbow","right_wrist"],"threshold_degrees":100,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'unilateral_right',
  'encouraging',
  'balanced',
  0,
  140,
  150,
  100,
  'either',
  'side',
  'degrees',
  'upper_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_flexion_right');

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_flexion_left',
  'Elbow Flexion — Unilateral Left',
  'Left Bicep Curl',
  'elbow_flexion',
  'Stand, or sit tall, side on to the screen, your left arm hanging straight. Keep your elbow by your side and curl your hand up towards your shoulder, hold, then lower it slowly all the way.',
  'Improve left elbow flexion range of motion and biceps strength.',
  8,
  2000,
  1000,
  100,
  false,
  '{"intro":"Keep your left elbow by your side, and curl your hand up towards your shoulder.","lift":"Curl your hand up, elbow by your side.","hold":["Hold it there.","Squeeze, and hold.","Stay there.","Good, hold."],"lower":"Lower slowly, all the way down.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and smooth.","Nice work."],"correction_height":"Curl your hand up a little more, towards your shoulder.","correction_hold":"Hold it up for the whole count.","correction_balance":"Keep your body still, and bend just your elbow.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"leftElbowFlexionDeg","key_landmarks":["left_shoulder","left_elbow","left_wrist"],"threshold_degrees":100,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'unilateral_left',
  'encouraging',
  'balanced',
  0,
  140,
  150,
  100,
  'either',
  'side',
  'degrees',
  'upper_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_flexion_left');

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_flexion_bilateral',
  'Elbow Flexion — Bilateral',
  'Both Arms Bicep Curl',
  'elbow_flexion',
  'Stand, or sit tall, side on to the screen, both arms hanging straight. Keep your elbows by your sides and curl both hands up towards your shoulders, hold, then lower them slowly all the way.',
  'Improve elbow flexion range of motion and biceps strength in both arms together.',
  8,
  2000,
  1000,
  100,
  true,
  '{"intro":"Keep both elbows by your sides, and curl both hands up towards your shoulders, together.","lift":"Curl both hands up, elbows by your sides.","hold":["Hold them there.","Squeeze, and hold.","Stay there.","Good, hold."],"lower":"Lower slowly, all the way down.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and smooth.","Nice work."],"correction_height":"Curl your hands up a little more, towards your shoulders.","correction_hold":"Hold them up for the whole count.","correction_balance":"Keep your body still, and bend just your elbows.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"bilateralElbowFlexionDeg (the arm nearer the camera; the other when seen)","key_landmarks":["right_shoulder","right_elbow","right_wrist","left_shoulder","left_elbow","left_wrist"],"threshold_degrees":100,"bilateral_check":true,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'bilateral',
  'encouraging',
  'balanced',
  0,
  140,
  150,
  100,
  'either',
  'side',
  'degrees',
  'upper_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_flexion_bilateral');
