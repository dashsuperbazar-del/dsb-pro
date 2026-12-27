# The bill reader's models

`find.onnx` finds the writing on a photo, `read.onnx` reads one piece of it.

Both are PP-OCRv6 small by the PaddlePaddle authors (https://github.com/PaddlePaddle/PaddleOCR, Apache License 2.0), in the
ONNX form published with RapidOCR 3.10.1 (https://github.com/RapidAI/RapidOCR, Apache License 2.0).

Changed by `scripts/slim-reader-models.py`: the weights are stored as 16-bit numbers, and the last layer of `read.onnx` keeps
only the 101 signs a bill needs (listed in `../letters.ts`) of 18,710. Of 276 pieces of four bills 270 read the same as with
the full models, the other six differ in a dash or a mark.

They run on the phone with ONNX Runtime Web (MIT). No photo and no text leaves the phone for this.
