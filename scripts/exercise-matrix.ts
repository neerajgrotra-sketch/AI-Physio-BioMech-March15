// Engine step 1: writes docs/EXERCISE_MATRIX.md from the movement files (lib/exercises/behaviours.ts). `npm run matrix`.
import { writeFileSync } from "fs";
import { renderMatrix } from "@/lib/exercises/behaviours";
writeFileSync("docs/EXERCISE_MATRIX.md", renderMatrix());
console.log("docs/EXERCISE_MATRIX.md written");
