-- v0.174.0: Mini Squat (partial squat), both knees. Side on, standing, fixed lines; Leena's figure is a move (lib/pose/library/mini-squat.json). The owner's investor demo, lower body batch.
-- Generated from lib/exercises/movements/ (mini_squat) by scripts/template-sql.ts: change the movement's file and
-- generate again rather than editing this by hand.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension', 'knee_flexion', 'side_bend', 'elbow_flexion', 'hip_flexion', 'mini_squat', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'mini_squat',
  'Partial Squat — Bilateral',
  'Mini Squat',
  'mini_squat',
  'Stand tall, side on to the screen, feet hip-width apart, holding a chair back if you need to. Bend both knees and sit back a little, as if onto a high stool, hold, then stand back up tall.',
  'Improve knee and hip strength and control for standing, stairs and getting up from a chair.',
  8,
  2000,
  1000,
  45,
  true,
  '{"intro":"Stand tall, then bend your knees and sit back a little.","lift":"Bend your knees, chest up.","hold":["Hold it there.","Chest up, and hold.","Stay there.","Good, hold."],"lower":"Stand back up tall, slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Bend your knees a little more, sitting back.","correction_hold":"Stay down for the whole count.","correction_balance":"Keep your chest up, and sit back rather than leaning forward.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"kneeFlexionDeg","key_landmarks":["right_hip","right_knee","right_ankle","left_hip","left_knee","left_ankle"],"threshold_degrees":45,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'sagittal',
  'bilateral',
  'encouraging',
  'balanced',
  0,
  60,
  90,
  40,
  'standing',
  'side',
  'degrees',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'mini_squat');
