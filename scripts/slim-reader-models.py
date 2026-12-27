#!/usr/bin/env python3
"""Make the bill reader's two small models from the full PP-OCRv6 ones (see apps/admin/src/reader/model/README.md).

Usage (own folder, own venv):  pip install rapidocr==3.10.1 onnx numpy
  slim-reader-models.py <folder with PP-OCRv6_det_small.onnx and PP-OCRv6_rec_small.onnx> apps/admin/src/reader/model
"""
import math
import string
import sys

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

source, target = sys.argv[1:3]


def halve(model):
    """Store every larger weight as a 16-bit number; it is widened again when the model is loaded."""
    graph = model.graph
    casts = []
    for tensor in list(graph.initializer):
        if tensor.data_type != TensorProto.FLOAT or math.prod(tensor.dims or [1]) < 256:
            continue
        full = numpy_helper.to_array(tensor)
        assert np.abs(full).max() < 65000, tensor.name
        graph.initializer.remove(tensor)
        graph.initializer.append(numpy_helper.from_array(full.astype(np.float16), tensor.name + '_h'))
        casts.append(helper.make_node('Cast', [tensor.name + '_h'], [tensor.name], to=TensorProto.FLOAT))
    nodes = list(graph.node)
    del graph.node[:]
    graph.node.extend(casts + nodes)


find = onnx.load(f'{source}/PP-OCRv6_det_small.onnx')
halve(find)
onnx.checker.check_model(find)
onnx.save(find, f'{target}/find.onnx')

read = onnx.load(f'{source}/PP-OCRv6_rec_small.onnx')
signs = [''] + {p.key: p.value for p in read.metadata_props}['character'].split('\n')
if len(signs) < 18710:
    signs.append(' ')
# The order of SIGNS in apps/admin/src/reader/letters.ts; 0 is "no sign".
keep = [0] + [signs.index(c) for c in list(string.printable[:94]) + ['₹', '×', '½', '¼', '¾', '°', ' ']]
weights = {t.name: t for t in read.graph.initializer}
for name, axis in (('linear_8.w_0', 1), ('linear_8.b_0', 0)):
    cut = np.take(numpy_helper.to_array(weights[name]), keep, axis=axis).copy()
    read.graph.initializer.remove(weights[name])
    read.graph.initializer.append(numpy_helper.from_array(cut, name))
read.graph.output[0].type.tensor_type.shape.dim[2].dim_value = len(keep)
del read.graph.value_info[:]
halve(read)
del read.metadata_props[:]
onnx.checker.check_model(read)
onnx.save(read, f'{target}/read.onnx')
