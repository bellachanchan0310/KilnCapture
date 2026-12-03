// identical outlines (duplicates, batch scans) share one set of kernels
const shapeKeys = new WeakMap();
let shapeSeq = 0;
const shapeStrings = new Map();
export function shapeKey(fp) {
  let k = shapeKeys.get(fp);
  if (k) return k;
  const str = JSON.stringify(fp);
  k = shapeStrings.get(str);
  if (!k) { k = "s" + ++shapeSeq; shapeStrings.set(str, k); }
  shapeKeys.set(fp, k);
  return k;
}
