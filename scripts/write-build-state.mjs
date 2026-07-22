import { writeCurrentBuildState } from "./project-state.mjs";
const state = await writeCurrentBuildState();
console.log(`État du build enregistré : ${state.builtAt}`);
