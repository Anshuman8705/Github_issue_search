"""Local inference for the pinned CPU MiniLM export."""

import hashlib
import os
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
MODEL_REVISION = f"minilm-avx2-mean-v1-{REVISION}"
SOURCE = f"https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/{REVISION}"
MODEL_FILES = {
    "tokenizer.json": ("tokenizer.json", "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037"),
    "model.onnx": ("onnx/model_quint8_avx2.onnx", "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21"),
}


class ModelUnavailable(RuntimeError):
    pass


def model_directory():
    return Path(os.environ.get("ISSUE_SEARCH_MODEL_DIR", Path(__file__).resolve().parents[2] / ".models"))


def has_checksum(path, expected):
    if not path.is_file():
        return False
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest() == expected


def fetch_model(directory):
    """Download each file to a temporary path before making it available to readers."""
    directory.mkdir(parents=True, exist_ok=True)
    for name, (remote, expected) in MODEL_FILES.items():
        destination = directory / name
        if has_checksum(destination, expected):
            continue
        temporary = None
        try:
            with urlopen(f"{SOURCE}/{remote}", timeout=45) as source, NamedTemporaryFile(
                dir=directory, delete=False
            ) as target:
                temporary = Path(target.name)
                digest = hashlib.sha256()
                while chunk := source.read(1024 * 1024):
                    digest.update(chunk)
                    target.write(chunk)
            if digest.hexdigest() != expected:
                raise ModelUnavailable(f"The downloaded {name} failed its checksum.")
            temporary.replace(destination)
            print(f"Verified {name}.")
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)


@lru_cache(maxsize=2)
def get_encoder(directory):
    try:
        if not all(has_checksum(directory / name, expected)
                   for name, (_, expected) in MODEL_FILES.items()):
            raise ModelUnavailable("Run fetch-model to install or repair the local MiniLM files.")
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        tokenizer.enable_truncation(max_length=256)
        tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
        settings = ort.SessionOptions()
        settings.intra_op_num_threads = 2
        settings.inter_op_num_threads = 1
        session = ort.InferenceSession(str(directory / "model.onnx"), settings,
                                       providers=["CPUExecutionProvider"])
        input_names = {entry.name for entry in session.get_inputs()}
    except ModelUnavailable:
        raise
    except Exception as error:
        raise ModelUnavailable("Could not load the CPU embedding model.") from error

    def encode(texts):
        try:
            tokens = tokenizer.encode_batch(texts)
            inputs = {
                "input_ids": np.asarray([item.ids for item in tokens], dtype=np.int64),
                "attention_mask": np.asarray([item.attention_mask for item in tokens], dtype=np.int64),
                "token_type_ids": np.asarray([item.type_ids for item in tokens], dtype=np.int64),
            }
            hidden_states = session.run(None, {key: inputs[key] for key in input_names})[0]
            mask = inputs["attention_mask"][..., None]
            pooled = (hidden_states * mask).sum(axis=1) / mask.sum(axis=1).clip(min=1)
            norms = np.linalg.norm(pooled, axis=1, keepdims=True)
            if not np.all(np.isfinite(pooled)) or np.any(norms == 0):
                raise ValueError("The model returned an invalid embedding.")
            return (pooled / norms).astype(np.float32).tolist()
        except Exception as error:
            raise ModelUnavailable("Could not compute an embedding locally.") from error

    return encode
