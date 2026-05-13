#!/usr/bin/env python3
"""
Convert sentence-transformers/all-MiniLM-L6-v2 to Core ML format for iOS.

Output:
  packages/ios/NoteCove/Embeddings/AllMiniLML6V2.mlpackage  (Core ML model)
  packages/ios/NoteCove/Embeddings/vocab.txt               (BERT tokenizer vocabulary)

Usage:
  pip install sentence-transformers coremltools torch
  python3 scripts/convert_embedding_model.py

The model takes input_ids and attention_mask (both Int32, shape [1, seq_len])
and outputs token_embeddings (Float32, shape [1, seq_len, 384]).
Mean pooling and L2 normalisation are performed in Swift (EmbeddingService.swift).

IMPORTANT: verify interoperability after generation by running the iOS unit tests
and comparing output to the desktop reference values logged by the desktop service.
"""

import os
import sys
import shutil
import numpy as np

try:
    import torch
    import torch.nn as nn
    import coremltools as ct
    from transformers import AutoTokenizer, AutoModel
except ImportError as e:
    print(f"Missing dependency: {e}")
    print("Run: pip install transformers torch coremltools sentence-transformers")
    sys.exit(1)

MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
IOS_EMBEDDINGS_DIR = os.path.join(SCRIPT_DIR, "..", "NoteCove", "Embeddings")
OUTPUT_MODEL = os.path.join(IOS_EMBEDDINGS_DIR, "AllMiniLML6V2.mlpackage")
OUTPUT_VOCAB = os.path.join(IOS_EMBEDDINGS_DIR, "vocab.txt")


class TransformerWrapper(nn.Module):
    """Wraps the transformer encoder; outputs last_hidden_state as token_embeddings."""
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids, attention_mask):
        out = self.model(input_ids=input_ids, attention_mask=attention_mask)
        return out.last_hidden_state  # [1, seq_len, 384]


def main():
    os.makedirs(IOS_EMBEDDINGS_DIR, exist_ok=True)

    print(f"Loading {MODEL_ID} ...")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    hf_model = AutoModel.from_pretrained(MODEL_ID)
    hf_model.eval()

    # Save vocabulary for the Swift BertTokenizer
    vocab_file = tokenizer.vocab_file if hasattr(tokenizer, "vocab_file") else None
    if vocab_file and os.path.exists(vocab_file):
        shutil.copy(vocab_file, OUTPUT_VOCAB)
        print(f"Saved vocab.txt -> {OUTPUT_VOCAB}")
    else:
        with open(OUTPUT_VOCAB, "w", encoding="utf-8") as f:
            for token, _ in sorted(tokenizer.vocab.items(), key=lambda x: x[1]):
                f.write(token + "\n")
        print(f"Generated vocab.txt ({len(tokenizer.vocab)} tokens) -> {OUTPUT_VOCAB}")

    # Trace with a representative input
    sample = tokenizer("This is a test sentence for tracing.", return_tensors="pt",
                       max_length=128, padding="max_length", truncation=True)
    wrapper = TransformerWrapper(hf_model)

    print("Tracing model ...")
    with torch.no_grad():
        traced = torch.jit.trace(wrapper, (sample["input_ids"], sample["attention_mask"]))

    # Convert to Core ML
    print("Converting to Core ML ...")
    mlmodel = ct.convert(
        traced,
        inputs=[
            ct.TensorType(name="input_ids", shape=sample["input_ids"].shape, dtype=np.int32),
            ct.TensorType(name="attention_mask", shape=sample["attention_mask"].shape, dtype=np.int32),
        ],
        outputs=[ct.TensorType(name="token_embeddings", dtype=np.float32)],
        minimum_deployment_target=ct.target.iOS16,
    )

    mlmodel.author = "NoteCove"
    mlmodel.short_description = "sentence-transformers/all-MiniLM-L6-v2 encoder (384-dim)"

    if os.path.exists(OUTPUT_MODEL):
        shutil.rmtree(OUTPUT_MODEL)
    mlmodel.save(OUTPUT_MODEL)
    print(f"Saved Core ML model -> {OUTPUT_MODEL}")

    # Sanity check: verify output shape
    print("Verifying output shape ...")
    check_input = tokenizer("hello world", return_tensors="pt",
                            max_length=128, padding="max_length", truncation=True)
    with torch.no_grad():
        ref_out = wrapper(check_input["input_ids"], check_input["attention_mask"])
    print(f"  PyTorch output shape: {ref_out.shape}")
    assert ref_out.shape[-1] == 384, "Expected 384-dimensional embeddings"
    print("Shape check passed.")
    print()
    print("Next steps:")
    print("  1. Add AllMiniLML6V2.mlpackage and vocab.txt to the Xcode project")
    print("     (drag into NoteCove group, ensure 'Copy items if needed' is checked)")
    print("  2. Run iOS unit tests to verify embedding interoperability with desktop")


if __name__ == "__main__":
    main()
