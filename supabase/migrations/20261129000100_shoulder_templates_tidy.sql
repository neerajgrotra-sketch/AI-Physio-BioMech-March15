-- ============================================================
-- Shoulder templates tidied for the full shoulder protocol (v0.17.0)
-- ============================================================
-- The owner's decisions (2026-11-29), before adding Both Arms Raise and the
-- three abduction exercises to the protocol:
--  * abduction (right, left, both): 6 reps, counts at 100 degrees (they were
--    10/100, 6/110, 10/100 by side), seated or standing (they said standing
--    only while the session screen said either), thumb up rather than palm
--    down above shoulder height;
--  * no template text names a height or a count any more ("all the way
--    overhead" while a rep counted at 100-110, "to shoulder height" for a
--    110 target, "hold for 3 seconds, six repetitions" whatever the physio
--    set): the coach says the height from the actual target (plainHeight).
-- System templates only (clinic_id is null); clinic copies are left alone.
-- ============================================================

update public.exercise_templates set
  default_reps = 6,
  rom_acceptable_min = 100,
  patient_position = 'either',
  description = case slug
    when 'shoulder_abduction_right' then 'Raise your right arm out to the side, keeping the elbow straight and the thumb pointing up. Lower slowly back to your side.'
    when 'shoulder_abduction_left' then 'Raise your left arm out to the side, keeping the elbow straight and the thumb pointing up. Lower slowly back to your side.'
    else 'Raise both arms out to the sides together, keeping the elbows straight and the thumbs pointing up. Lower slowly with control.'
  end,
  coaching_strings = coaching_strings
    || jsonb_build_object(
      'intro', case slug
        when 'shoulder_abduction_right' then 'Lift your right arm out to the side, elbow straight, thumb up.'
        when 'shoulder_abduction_left' then 'Lift your left arm out to the side, elbow straight, thumb up.'
        else 'Lift both arms out to the sides together, elbows straight, thumbs up.'
      end,
      'lift', case slug when 'shoulder_abduction_bilateral' then 'Raise both arms out to the sides together.' else 'Raise your arm out to the side.' end,
      'hold', case slug
        when 'shoulder_abduction_bilateral' then '["Hold it there.", "Keep both arms steady.", "Good, hold.", "Stay there.", "Keep holding both."]'::jsonb
        else '["Hold it there.", "Keep it steady.", "Good, hold.", "Stay there.", "Keep holding."]'::jsonb
      end
    ),
  updated_at = now()
where clinic_id is null and slug in ('shoulder_abduction_right', 'shoulder_abduction_left', 'shoulder_abduction_bilateral');

update public.exercise_templates set
  coaching_strings = coaching_strings
    || jsonb_build_object(
      'intro', case slug
        when 'shoulder_flexion_right' then 'Raise your right arm forward, in front of you, elbow straight.'
        when 'shoulder_flexion_left' then 'Raise your left arm forward, in front of you, elbow straight.'
        else 'Raise both arms forward together, in front of you, elbows straight.'
      end
    )
    || case when slug = 'shoulder_flexion_bilateral' then jsonb_build_object('lift', 'Raise both arms forward together.') else '{}'::jsonb end,
  updated_at = now()
where clinic_id is null and slug in ('shoulder_flexion_right', 'shoulder_flexion_left', 'shoulder_flexion_bilateral');
