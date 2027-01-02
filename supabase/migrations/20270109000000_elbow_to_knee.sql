-- v0.175.0: Standing Elbow to Knee (cross-body knee drive), right, left and alternating. Facing, standing, fixed lines on the knee-to-elbow score; Leena's figure is the elbow-to-knee move. The owner's full-body exercise for the investor demo.
-- Generated from lib/exercises/movements/ (elbow_to_knee) by scripts/template-sql.ts: change the movement's file and
-- generate again rather than editing this by hand.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension', 'knee_flexion', 'side_bend', 'elbow_flexion', 'hip_flexion', 'mini_squat', 'elbow_to_knee', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_to_knee_right',
  'Standing Cross-Body Knee Drive — Unilateral Right',
  'Right Knee to Elbow',
  'elbow_to_knee',
  'Stand facing the screen, hands behind your head, elbows wide. Lift your right knee up and across, and turn to bring your left elbow down to it; hold, then stand tall.',
  'Improve hip flexion, trunk rotation and standing balance together, in one coordinated full-body movement.',
  6,
  2000,
  1000,
  60,
  false,
  '{"intro":"Hands behind your head. Bring your right knee to your left elbow.","lift":"Knee up, elbow across.","hold":["Hold it there.","Stay there.","Good, hold.","Hold, nice and steady."],"lower":"And stand tall, slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Bring your knee and elbow a little closer together.","correction_hold":"Hold your knee and elbow together for the whole count.","correction_balance":"Stand tall on your other leg, and keep steady.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"rightCrossScore","key_landmarks":["right_knee","left_knee","right_elbow","left_elbow","right_wrist","left_wrist"],"threshold_degrees":60,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'multiplanar',
  'unilateral_right',
  'encouraging',
  'balanced',
  0,
  90,
  110,
  50,
  'standing',
  'front',
  'normalised',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_to_knee_right');

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_to_knee_left',
  'Standing Cross-Body Knee Drive — Unilateral Left',
  'Left Knee to Elbow',
  'elbow_to_knee',
  'Stand facing the screen, hands behind your head, elbows wide. Lift your left knee up and across, and turn to bring your right elbow down to it; hold, then stand tall.',
  'Improve hip flexion, trunk rotation and standing balance together, in one coordinated full-body movement.',
  6,
  2000,
  1000,
  60,
  false,
  '{"intro":"Hands behind your head. Bring your left knee to your right elbow.","lift":"Knee up, elbow across.","hold":["Hold it there.","Stay there.","Good, hold.","Hold, nice and steady."],"lower":"And stand tall, slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Bring your knee and elbow a little closer together.","correction_hold":"Hold your knee and elbow together for the whole count.","correction_balance":"Stand tall on your other leg, and keep steady.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"leftCrossScore","key_landmarks":["right_knee","left_knee","right_elbow","left_elbow","right_wrist","left_wrist"],"threshold_degrees":60,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'multiplanar',
  'unilateral_left',
  'encouraging',
  'balanced',
  0,
  90,
  110,
  50,
  'standing',
  'front',
  'normalised',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_to_knee_left');

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps, default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'elbow_to_knee_alternating',
  'Standing Cross-Body Knee Drive — Alternating',
  'Elbow to Knee Right and Left',
  'elbow_to_knee',
  'Stand facing the screen, hands behind your head, elbows wide. Lift your right knee up and across, and turn to bring your left elbow down to it; hold, then stand tall. Then your left knee to your right elbow. Right and left in turn.',
  'Improve hip flexion, trunk rotation and standing balance together, in one coordinated full-body movement.',
  6,
  2000,
  1000,
  60,
  true,
  '{"intro":"Hands behind your head. We''ll bring each knee up to the opposite elbow, right knee first.","lift":"Knee up, elbow across.","hold":["Hold it there.","Stay there.","Good, hold.","Hold, nice and steady."],"lower":"And stand tall, slowly.","success_first":"Good work.","success_rotating":["Good.","That is it.","Well done.","Nice and steady.","Nice work."],"correction_height":"Bring your knee and elbow a little closer together.","correction_hold":"Hold your knee and elbow together for the whole count.","correction_balance":"Stand tall on your other leg, and keep steady.","exercise_complete":"Good work on that set."}'::jsonb,
  '{"primary_metric":"rightCrossScore","key_landmarks":["right_knee","left_knee","right_elbow","left_elbow","right_wrist","left_wrist"],"threshold_degrees":60,"bilateral_check":false,"confidence_minimum":0.5}'::jsonb,
  'multiplanar',
  'alternating',
  'encouraging',
  'balanced',
  0,
  90,
  110,
  50,
  'standing',
  'front',
  'normalised',
  'full_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_to_knee_alternating');
