// Built-in exercise library. Add your own in the app, or extend this list:
// new entries here are picked up on the next launch.
// type: "weight" (weight x reps), "bodyweight" (reps, optional added weight), "time" (seconds)
export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core', 'Other'];

export const TYPES = {
  weight: 'Weight × reps',
  bodyweight: 'Bodyweight reps',
  time: 'Timed hold',
};

const list = {
  Chest: ['Bench Press', 'Incline Bench Press', 'Dumbbell Bench Press', 'Incline Dumbbell Press', 'Machine Chest Press', 'Cable Fly', 'Pec Deck', ['Push-Up', 'bodyweight'], ['Dip', 'bodyweight']],
  Back: ['Deadlift', 'Barbell Row', 'Dumbbell Row', 'Seated Cable Row', 'Lat Pulldown', 'T-Bar Row', ['Pull-Up', 'bodyweight'], ['Chin-Up', 'bodyweight'], 'Straight-Arm Pulldown'],
  Shoulders: ['Overhead Press', 'Dumbbell Shoulder Press', 'Lateral Raise', 'Rear Delt Fly', 'Face Pull', 'Upright Row', 'Shrug'],
  Biceps: ['Barbell Curl', 'Dumbbell Curl', 'Hammer Curl', 'Preacher Curl', 'Cable Curl'],
  Triceps: ['Triceps Pushdown', 'Skull Crusher', 'Overhead Triceps Extension', 'Close-Grip Bench Press'],
  Quads: ['Squat', 'Front Squat', 'Leg Press', 'Leg Extension', 'Bulgarian Split Squat', 'Hack Squat', 'Lunge'],
  Hamstrings: ['Romanian Deadlift', 'Lying Leg Curl', 'Seated Leg Curl', 'Good Morning'],
  Glutes: ['Hip Thrust', 'Glute Bridge', 'Cable Kickback', 'Hip Abduction'],
  Calves: ['Standing Calf Raise', 'Seated Calf Raise'],
  Core: [['Plank', 'time'], ['Hanging Leg Raise', 'bodyweight'], ['Ab Wheel', 'bodyweight'], 'Cable Crunch'],
  Other: [["Farmer's Walk", 'time']],
};

export const LIBRARY = Object.entries(list).flatMap(([muscle, items]) =>
  items.map((it) => {
    const [name, type] = Array.isArray(it) ? it : [it, 'weight'];
    return { id: 'lib-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, muscle, type };
  }));
