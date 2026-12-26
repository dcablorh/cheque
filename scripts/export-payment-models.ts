/** Export the same texture-free vertex geometry used by the web renderer for use in 3D tools. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { paymentMesh } from '../frontend/src/components/art/paymentMesh';

const destination = resolve('frontend/public/models');
mkdirSync(destination, { recursive: true });
for (const kind of ['cheque', 'wallet'] as const) {
  const mesh = paymentMesh(kind);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.length; i += 6) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], mesh[i + axis]);
      max[axis] = Math.max(max[axis], mesh[i + axis]);
    }
  }
  const attribute = { bufferView: 0, count: mesh.length / 6, type: 'VEC3', componentType: 5126 };
  const document = {
    asset: { version: '2.0', generator: 'Sencheq' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: kind, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0 }] }],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: .84 } }],
    buffers: [{ byteLength: mesh.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: mesh.byteLength, byteStride: 24, target: 34962 }],
    accessors: [{ ...attribute, byteOffset: 0, min, max }, { ...attribute, byteOffset: 12 }],
  };
  const json = Buffer.from(JSON.stringify(document));
  const aligned = Math.ceil(json.length / 4) * 4;
  const file = Buffer.alloc(28 + aligned + mesh.byteLength, 0x20);
  file.write('glTF'); file.writeUInt32LE(2, 4); file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(aligned, 12); file.write('JSON', 16); json.copy(file, 20);
  file.writeUInt32LE(mesh.byteLength, 20 + aligned); file.write('BIN\0', 24 + aligned);
  Buffer.from(mesh.buffer).copy(file, 28 + aligned);
  writeFileSync(resolve(destination, kind + '.glb'), file);
}
