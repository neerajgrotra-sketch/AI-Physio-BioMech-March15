-- Arm Raise Right and Left, alternating (the owner's request, 27 Dec: "alternate flexion - raise arms one after
-- another"). One system template: the right arm forward and up, held, lowered, then the left arm, in turn. The app
-- starts on the right and switches arm after each attempt (lib/exercises/sideBendFlow.ts, the movement's `alternate`
-- in lib/exercises/movements/shoulderFlexion.ts). The one-arm raise's values (counts at 110 degrees, aims for 160,
-- holds 2 s), 6 reps = 3 each arm. Facing the camera so both arms are seen; standing or seated.

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, clinical_objective, default_reps,
   default_hold_ms, default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec,
   plane_of_motion, laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees,
   rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, 'shoulder_flexion_alternating', 'Shoulder Flexion — Alternating', 'Arm Raise Right and Left',
  'shoulder_flexion',
  'Face the screen, standing or sitting. Raise your right arm forward and up, elbow straight, hold, and lower it slowly. Then your left arm. Right and left in turn.',
  'Improve shoulder flexion range of motion and strength in both shoulders, one at a time.',
  6, 2000, 1000, 70, true,
  jsonb_build_object(
    'intro', 'We will raise one arm, then the other, in turn. Start with your right arm, forward, in front of you.',
    'lift', 'Raise your arm forward, elbow straight.',
    'hold', jsonb_build_array('Hold it there.', 'Hold there.', 'Stay there.', 'Good, hold.', 'Keep it up.'),
    'lower', 'Lower slowly.',
    'success_first', 'Good work.',
    'success_rotating', jsonb_build_array('Good.', 'That is it.', 'Well done.', 'Keep it up.', 'Nice work.'),
    'correction_height', 'Lift a little higher.',
    'correction_hold', 'Hold for the full duration.',
    'correction_balance', 'Keep your posture steady.',
    'correction_isolation', 'Keep the other arm still.',
    'exercise_complete', 'Good work on that set.'),
  jsonb_build_object('primary_metric', 'rightArmElevationDeg / leftArmElevationDeg, alternating', 'key_landmarks',
    jsonb_build_array('right_shoulder', 'right_elbow', 'right_wrist', 'left_shoulder', 'left_elbow', 'left_wrist'),
    'threshold_degrees', 70, 'bilateral_check', false, 'confidence_minimum', 0.7),
  'sagittal', 'alternating', 'encouraging', 'balanced', 0, 160, 180, 110, 'either', 'front', 'degrees', 'upper_body'
where not exists (select 1 from public.exercise_templates t where t.slug = 'shoulder_flexion_alternating');
