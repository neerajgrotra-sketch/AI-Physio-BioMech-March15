-- v0.162.0: Knee Raise (standing hip flexion), right and left. Side on, standing, fixed lines; Leena's figure is a move made in the move lab.
-- Generated from lib/exercises/movements/ (hip_flexion) by scripts/template-sql.ts: change the movement's file and
-- generate again rather than editing this by hand.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension', 'knee_flexion', 'side_bend', 'elbow_flexion', 'hip_flexion', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'hip_flexion_right',
  'Standing Hip Flexion — Unilateral Right',
  'Right Knee Raise',
  'hip_flexion',
  'Stand tall, side on to the screen, holding a chair back if you need to. Lift your right knee up in front of you towards your chest, hold, then lower your foot slowly to the floor.',
  'Improve right hip flexion range of motion and strength, and standing balance.',
  8,
  2000,
  1000,
  80,
  false,
  '{"intro":"Stand tall, and lift your right knee up towards your chest.","lift":"Lift your knee up, body tall.","hold":["Hold it there.","Stay tall, and hold.","Stay there.","Good, hold."],"lower":"Lower your foot slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Lift your knee a little higher, towards your chest.","correction_hold":"Hold your knee up for the whole count.","correction_balance":"Stand tall, and keep your body still as the knee lifts.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"rightHipFlexionDeg","key_landmarks":["right_shoulder","right_hip","right_knee"],"threshold_degrees":80,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'unilateral_right',
  'encouraging',
  'balanced',
  0,
  120,
  120,
  80,
  'standing',
  'side',
  'degrees',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'hip_flexion_right');

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'hip_flexion_left',
  'Standing Hip Flexion — Unilateral Left',
  'Left Knee Raise',
  'hip_flexion',
  'Stand tall, side on to the screen, holding a chair back if you need to. Lift your left knee up in front of you towards your chest, hold, then lower your foot slowly to the floor.',
  'Improve left hip flexion range of motion and strength, and standing balance.',
  8,
  2000,
  1000,
  80,
  false,
  '{"intro":"Stand tall, and lift your left knee up towards your chest.","lift":"Lift your knee up, body tall.","hold":["Hold it there.","Stay tall, and hold.","Stay there.","Good, hold."],"lower":"Lower your foot slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Lift your knee a little higher, towards your chest.","correction_hold":"Hold your knee up for the whole count.","correction_balance":"Stand tall, and keep your body still as the knee lifts.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"leftHipFlexionDeg","key_landmarks":["left_shoulder","left_hip","left_knee"],"threshold_degrees":80,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'unilateral_left',
  'encouraging',
  'balanced',
  0,
  120,
  120,
  80,
  'standing',
  'side',
  'degrees',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'hip_flexion_left');
