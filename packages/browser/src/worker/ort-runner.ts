import type { SessionRunner } from "@tilawa/core";

interface OrtModule {
  env: {
    logLevel?: "verbose" | "info" | "warning" | "error" | "fatal";
    wasm: {
      numThreads: number;
      simd: boolean;
      wasmPaths?: string | Record<string, string>;
    };
  };
  Tensor: new (
    type: "float32" | "int64",
    data: Float32Array | BigInt64Array,
    dims: readonly number[]
  ) => {
    data: Float32Array | BigInt64Array;
  };
  InferenceSession: {
    create(
      model: ArrayBuffer,
      options: { executionProviders: string[]; graphOptimizationLevel?: string; logSeverityLevel?: number }
    ): Promise<{
      outputNames: string[];
      run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown; dims: readonly number[] }>>;
      release?(): Promise<void>;
    }>;
  };
}

export interface OrtRunnerResult {
  runner: SessionRunner;
  backend: "webgpu" | "wasm-multithread" | "wasm";
  dispose(): Promise<void>;
}

async function loadOrt(preferred: "auto" | "webgpu" | "wasm"): Promise<{
  ort: OrtModule;
  providers: string[];
  backend: OrtRunnerResult["backend"];
}> {
  if ((preferred === "auto" || preferred === "webgpu") && "gpu" in navigator) {
    try {
      const ort = (await import("onnxruntime-web/webgpu")) as unknown as OrtModule;
      return { ort, providers: ["webgpu", "wasm"], backend: "webgpu" };
    } catch (error) {
      if (preferred === "webgpu") throw error;
    }
  }

  const ort = (await import("onnxruntime-web/wasm")) as unknown as OrtModule;
  const isolated = globalThis.crossOriginIsolated === true;
  return {
    ort,
    providers: ["wasm"],
    backend: isolated ? "wasm-multithread" : "wasm"
  };
}

export async function createOrtRunner(params: {
  modelBuffer: ArrayBuffer;
  runtimeBaseUrl: string;
  preferredBackend: "auto" | "webgpu" | "wasm";
}): Promise<OrtRunnerResult> {
  const { ort, providers, backend } = await loadOrt(params.preferredBackend);
  const runtimeBaseUrl = params.runtimeBaseUrl.endsWith("/")
    ? params.runtimeBaseUrl
    : `${params.runtimeBaseUrl}/`;

  // The EP assignment message emitted by ORT is informational: shape operators are
  // intentionally kept on CPU. Hide warnings in production while preserving errors.
  ort.env.logLevel = "error";
  ort.env.wasm.wasmPaths = runtimeBaseUrl;
  ort.env.wasm.simd = true;
  ort.env.wasm.numThreads =
    backend === "wasm-multithread"
      ? Math.max(1, Math.min(12, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)))
      : 1;

  let session;
  try {
    session = await ort.InferenceSession.create(params.modelBuffer, {
      executionProviders: providers,
      graphOptimizationLevel: "all",
      logSeverityLevel: 3
    });
  } catch (firstError) {
    if (backend !== "webgpu") throw firstError;
    const fallback = (await import("onnxruntime-web/wasm")) as unknown as OrtModule;
    fallback.env.logLevel = "error";
    fallback.env.wasm.wasmPaths = runtimeBaseUrl;
    fallback.env.wasm.simd = true;
    fallback.env.wasm.numThreads = globalThis.crossOriginIsolated
      ? Math.max(1, Math.min(12, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)))
      : 1;
    session = await fallback.InferenceSession.create(params.modelBuffer, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
      logSeverityLevel: 3
    });
    return createResult(fallback, session, globalThis.crossOriginIsolated ? "wasm-multithread" : "wasm");
  }

  return createResult(ort, session, backend);
}

function createResult(
  ort: OrtModule,
  session: Awaited<ReturnType<OrtModule["InferenceSession"]["create"]>>,
  backend: OrtRunnerResult["backend"]
): OrtRunnerResult {
  return {
    runner: {
      async run(audio) {
        const input = new ort.Tensor("float32", audio, [1, audio.length]);
        const length = new ort.Tensor(
          "int64",
          BigInt64Array.from([BigInt(audio.length)]),
          [1]
        );
        const results = await session.run({ audio_signal: input, length });
        const output = results[session.outputNames[0]!]!;
        const timeSteps = Number(output.dims[1]);
        const vocabSize = Number(output.dims[2]);
        if (!Number.isFinite(timeSteps) || !Number.isFinite(vocabSize)) {
          throw new Error("Dimensions ONNX invalides.");
        }
        return {
          logprobs: output.data as Float32Array,
          timeSteps,
          vocabSize
        };
      }
    },
    backend,
    async dispose() {
      await session.release?.();
    }
  };
}
