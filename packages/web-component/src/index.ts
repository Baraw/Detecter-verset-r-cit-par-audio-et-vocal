export { QuranAudioAlignerElement } from "./quran-audio-aligner-element.js";

import { QuranAudioAlignerElement } from "./quran-audio-aligner-element.js";

if (!customElements.get("quran-audio-aligner")) {
  customElements.define("quran-audio-aligner", QuranAudioAlignerElement);
}
