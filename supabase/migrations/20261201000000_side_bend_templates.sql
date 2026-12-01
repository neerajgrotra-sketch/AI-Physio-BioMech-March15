-- v0.28.0: Standing Side Bend, left and right (the owner's request, for the investor demo).
-- A new exercise type, side_bend, and two system templates. The app measures the trunk's sideways
-- tilt (hips to shoulders) facing the camera, standing or seated (lib/sessions/buildSessionPrescription.ts
-- sideBend). Gentle defaults for rehab: counts at 15 degrees of lean, aims for 25, holds 5 s, 4 each side.

alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;
alter table public.exercise_templates add constraint exercise_templates_exercise_type_check
  check (exercise_type = any (array['shoulder_flexion', 'shoulder_abduction', 'sit_to_stand', 'knee_extension',
                                     'knee_flexion', 'side_bend', 'custom']));

insert into public.exercise_templates
  (is_vanilla, slug, clinical_name, display_name, exercise_type, description, default_reps, default_hold_ms,
   default_rest_ms, target_metric_degrees, bilateral, coaching_strings, measurement_spec, plane_of_motion,
   laterality, coaching_persona, coaching_focus, rom_start_degrees, rom_norm_degrees, rom_max_degrees,
   rom_acceptable_min, patient_position, camera_position, rom_unit, required_coverage)
select true, v.slug, v.clinical_name, v.display_name, 'side_bend', v.description, 4, 5000, 1500, 15, false,
  jsonb_build_object(
    'intro', v.intro,
    'lift', v.lift,
    'hold', jsonb_build_array('Hold the stretch.', 'Breathe, and hold.', 'Nice and steady.', 'Feel the stretch.'),
    'lower', 'Slowly back up to the middle.',
    'success_first', 'Lovely first stretch.',
    'success_rotating', jsonb_build_array('Good.', 'Well done.', 'Lovely.', 'That is it.', 'Nice and smooth.'),
    'correction_height', 'Lean a little further, if it is comfortable.',
    'correction_hold', 'Try to stay over for the whole hold.',
    'correction_balance', 'Keep your hips still, and lean from your waist.'),
  jsonb_build_object('primary_metric', v.metric, 'key_landmarks', jsonb_build_array('left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'),
    'threshold_degrees', 15, 'bilateral_check', false, 'confidence_minimum', 0.5),
  'frontal', v.laterality, 'encouraging', 'balanced', 0, 25, 40, 15, 'either', 'front', 'degrees', 'torso_and_hips'
from (values
  ('standing_side_bend_left', 'Trunk Lateral Flexion — Left', 'Side Bend Left',
   'Stand, or sit up tall, facing the screen. Reach your right arm up and over, and lean your body to the left. Hold, then come back up slowly.',
   'Reach your right arm up, and lean over to your left.', 'Reach up, and lean to the left.', 'sideBendLeftDeg', 'unilateral_left'),
  ('standing_side_bend_right', 'Trunk Lateral Flexion — Right', 'Side Bend Right',
   'Stand, or sit up tall, facing the screen. Reach your left arm up and over, and lean your body to the right. Hold, then come back up slowly.',
   'Reach your left arm up, and lean over to your right.', 'Reach up, and lean to the right.', 'sideBendRightDeg', 'unilateral_right')
) as v(slug, clinical_name, display_name, description, intro, lift, metric, laterality)
where not exists (select 1 from public.exercise_templates t where t.slug = v.slug);
