from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

from ctranslate2.converters import TransformersConverter


def main() -> None:
    parser = argparse.ArgumentParser(description="Convertit Whisper Quran vers CTranslate2.")
    parser.add_argument("--source", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--quantization", default="float32")
    args = parser.parse_args()

    source = Path(args.source).resolve()
    output = Path(args.output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True, exist_ok=True)

    converter = TransformersConverter(str(source))
    converter.convert(str(output), quantization=args.quantization, force=True)

    for name in (
        "tokenizer.json",
        "tokenizer_config.json",
        "preprocessor_config.json",
        "special_tokens_map.json",
        "vocab.json",
        "merges.txt",
        "normalizer.json",
        "generation_config.json",
    ):
        candidate = source / name
        if candidate.exists():
            shutil.copy2(candidate, output / name)

    marker = {
        "source": str(source),
        "quantization": args.quantization,
        "model": "tarteel-ai/whisper-base-ar-quran",
    }
    (output / ".qaa-converted.json").write_text(
        json.dumps(marker, ensure_ascii=False, indent=2), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
