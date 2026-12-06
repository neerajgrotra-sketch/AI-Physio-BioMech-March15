-- v0.58.0: Side Bend Left and Right, alternating (the owner's request). One system template: a side bend to the left,
-- back to the middle, then to the right, in turn. The app starts on the left and switches side after each attempt
-- (lib/exercises/sideBendFlow.ts). Same gentle defaults as the one-side bends (counts at 15 degrees of lean, aims for
-- 25, holds 5 s), 6 reps = 3 each side. Standing or seated (patient_position either: the profile and the stand
-- question decide, as for the arm exercises).

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, default_reps, default_hold_ms,
   default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion,
   laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees,
   rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'standing_side_bend_alternating', 'Trunk Lateral Flexion — Alternating', 'Side Bend Left and Right',
  'side_bend',
  'Stand, or sit up tall, facing the screen. Lean over to your left, hold, and come back up. Then lean over to your right. Left and right in turn.',
  6, 5000, 1500, 15, true,
  jsonb_build_object(
    'intro', 'We will lean to the left, then to the right, in turn. Start by leaning over to your left.',
    'lift', 'Reach up, and lean over.',
    'hold', jsonb_build_array('Hold the stretch.', 'Breathe, and hold.', 'Nice and steady.', 'Feel the stretch.'),
    'lower', 'Slowly back up to the middle.',
    'success_first', 'Lovely first stretch.',
    'success_rotating', jsonb_build_array('Good.', 'Well done.', 'Lovely.', 'That is it.', 'Nice and smooth.'),
    'correction_height', 'Lean a little further, if it is comfortable.',
    'correction_hold', 'Try to stay over for the whole hold.',
    'correction_balance', 'Keep your hips still, and lean from your waist.'),
  jsonb_build_object('primary_metric', 'sideBendLeftDeg / sideBendRightDeg, alternating', 'key_landmarks',
    jsonb_build_array('left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'),
    'threshold_degrees', 15, 'bilateral_check', false, 'confidence_minimum', 0.5),
  'frontal', 'alternating', 'encouraging', 'balanced', 0, 25, 40, 15, 'either', 'front', 'degrees', 'torso_and_hips'
where not exists (select 1 from public.exercise_templates t where t.slug = 'standing_side_bend_alternating');
