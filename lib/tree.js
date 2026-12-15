export function compileTree(raw) {
  const left = Int32Array.from(raw.left_children);
  const right = Int32Array.from(raw.right_children);
  const feature = Int32Array.from(raw.split_indices);
  const cond = Float32Array.from(raw.split_conditions);
  const defaultLeft = Uint8Array.from(raw.default_left);
  const isCat = Uint8Array.from(raw.split_type);
  const cover = Float64Array.from(raw.sum_hessian);
  const n = left.length;
  const mean = new Float64Array(n);

  const catSets = new Map();
  const nodes = raw.categories_nodes || [];
  const segs = raw.categories_segments || [];
  const sizes = raw.categories_sizes || [];
  const cats = raw.categories || [];
  for (let k = 0; k < nodes.length; k++) {
    const start = segs[k];
    const set = new Set();
    for (let j = start, end = start + sizes[k]; j < end; j++) {
      set.add(cats[j]);
    }
    catSets.set(nodes[k], set);
  }

  // Post-order traversal from root (0) to compute cover-weighted node means.
  const order = [];
  const stack = [0];
  while (stack.length > 0) {
    const node = stack.pop();
    order.push(node);
    if (left[node] !== -1) {
      stack.push(left[node], right[node]);
    }
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    if (left[node] === -1) {
      mean[node] = cond[node];
    } else {
      const l = left[node];
      const r = right[node];
      mean[node] = (mean[l] * cover[l] + mean[r] * cover[r]) / cover[node];
    }
  }

  return { left, right, feature, cond, defaultLeft, isCat, catSets, cover, mean };
}

export function nextNode(tree, node, x) {
  const val = x[tree.feature[node]];
  if (Number.isNaN(val)) {
    return tree.defaultLeft[node] ? tree.left[node] : tree.right[node];
  }
  if (tree.isCat[node] === 1) {
    return tree.catSets.get(node).has(val) ? tree.right[node] : tree.left[node];
  }
  return Math.fround(val) < tree.cond[node] ? tree.left[node] : tree.right[node];
}

export function leafValue(tree, x) {
  let node = 0;
  while (tree.left[node] !== -1) {
    node = nextNode(tree, node, x);
  }
  return tree.cond[node];
}
