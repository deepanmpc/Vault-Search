// Vector maths for search. Vectors are L2-normalised, but the functions still
// compute real cosine so a caller with raw vectors gets a correct score.

export function toFloat32(vector) {
  return vector instanceof Float32Array ? vector : Float32Array.from(vector ?? []);
}

export function dot(a, b) {
  const left = toFloat32(a);
  const right = toFloat32(b);
  const length = Math.min(left.length, right.length);
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += left[i] * right[i];
  return sum;
}

export function cosine(a, b) {
  const left = toFloat32(a);
  const right = toFloat32(b);
  const length = Math.min(left.length, right.length);
  let product = 0;
  let normLeft = 0;
  let normRight = 0;

  for (let i = 0; i < length; i += 1) {
    product += left[i] * right[i];
    normLeft += left[i] * left[i];
    normRight += right[i] * right[i];
  }

  // A zero vector has no direction; report no similarity instead of NaN.
  if (!normLeft || !normRight) return 0;
  return product / Math.sqrt(normLeft * normRight);
}

// Returns new objects with a `score`, best first. The input list is not changed.
export function topK(queryVector, items, k = 10, minScore = -Infinity) {
  const limit = Math.max(0, Math.floor(k));
  return items
    .map((item) => ({ ...item, score: cosine(queryVector, item.vector) }))
    .filter((item) => item.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
