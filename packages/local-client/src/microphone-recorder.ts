export interface MicrophoneRecorderOptions {
  maxDurationMs?: number;
  mimeType?: string;
  audioBitsPerSecond?: number;
  /** Arrêt demandé après cette durée de silence une fois la parole commencée. */
  autoStopAfterSilenceMs?: number;
  minimumSpeechMs?: number;
  silenceThresholdRms?: number;
  onAutoStop?: () => void;
}

export class QuranMicrophoneRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stopPromise: Promise<Blob> | null = null;
  private resolveStop: ((blob: Blob) => void) | null = null;
  private timeoutId: number | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private monitorFrame: number | null = null;

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  async start(options: MicrophoneRecorderOptions = {}): Promise<void> {
    if (this.recording) throw new Error("Un enregistrement est déjà en cours.");
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });
    const preferred = options.mimeType ?? [
      "audio/webm;codecs=opus",
      "audio/ogg;codecs=opus",
      "audio/webm"
    ].find((value) => MediaRecorder.isTypeSupported(value));
    this.chunks = [];
    const recorderOptions: MediaRecorderOptions = {
      audioBitsPerSecond: options.audioBitsPerSecond ?? 96_000
    };
    if (preferred) recorderOptions.mimeType = preferred;
    this.recorder = new MediaRecorder(this.stream, recorderOptions);
    this.stopPromise = new Promise<Blob>((resolve) => { this.resolveStop = resolve; });
    this.recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    });
    this.recorder.addEventListener("stop", () => {
      const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || preferred || "audio/webm" });
      this.resolveStop?.(blob);
      this.resolveStop = null;
      this.releaseStream();
    }, { once: true });
    this.recorder.start(250);
    this.startSilenceMonitor(options);
    const maxDurationMs = Math.max(1_000, Math.min(60_000, options.maxDurationMs ?? 15_000));
    this.timeoutId = window.setTimeout(() => {
      if (options.onAutoStop) options.onAutoStop();
      else void this.stop();
    }, maxDurationMs);
  }

  async stop(): Promise<Blob> {
    if (!this.recorder || !this.stopPromise) throw new Error("Aucun enregistrement en cours.");
    if (this.timeoutId != null) window.clearTimeout(this.timeoutId);
    this.timeoutId = null;
    if (this.recorder.state !== "inactive") this.recorder.stop();
    const blob = await this.stopPromise;
    this.recorder = null;
    this.stopPromise = null;
    return blob;
  }

  cancel(): void {
    if (this.timeoutId != null) window.clearTimeout(this.timeoutId);
    this.timeoutId = null;
    this.recorder?.stop();
    this.releaseStream();
  }

  private startSilenceMonitor(options: MicrophoneRecorderOptions): void {
    const autoStopAfterSilenceMs = options.autoStopAfterSilenceMs ?? 0;
    if (!this.stream || autoStopAfterSilenceMs <= 0 || !options.onAutoStop) return;
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) return;

    this.audioContext = new AudioContextConstructor();
    const source = this.audioContext.createMediaStreamSource(this.stream);
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);
    const data = new Float32Array(this.analyser.fftSize);
    const startedAt = performance.now();
    const minimumSpeechMs = Math.max(80, options.minimumSpeechMs ?? 180);
    const fixedThreshold = Math.max(0.001, options.silenceThresholdRms ?? 0.009);
    let noiseFloor = 0.002;
    let speechCandidateAt: number | null = null;
    let speechDetected = false;
    let lastSpeechAt = startedAt;
    let notified = false;

    const monitor = () => {
      if (!this.analyser || !this.recording) return;
      this.analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const sample of data) sum += sample * sample;
      const rms = Math.sqrt(sum / data.length);
      const now = performance.now();
      if (!speechDetected && now - startedAt < 600) {
        noiseFloor = noiseFloor * 0.85 + rms * 0.15;
      }
      const threshold = Math.max(fixedThreshold, noiseFloor * 2.8);
      if (rms >= threshold) {
        speechCandidateAt ??= now;
        if (now - speechCandidateAt >= minimumSpeechMs) speechDetected = true;
        if (speechDetected) lastSpeechAt = now;
      } else {
        speechCandidateAt = null;
      }
      if (speechDetected && !notified && now - lastSpeechAt >= autoStopAfterSilenceMs) {
        notified = true;
        options.onAutoStop?.();
        return;
      }
      this.monitorFrame = window.requestAnimationFrame(monitor);
    };
    this.monitorFrame = window.requestAnimationFrame(monitor);
  }

  private releaseStream(): void {
    if (this.monitorFrame != null) window.cancelAnimationFrame(this.monitorFrame);
    this.monitorFrame = null;
    this.analyser?.disconnect();
    this.analyser = null;
    if (this.audioContext) void this.audioContext.close();
    this.audioContext = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
  }
}
