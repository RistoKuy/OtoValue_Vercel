import { nextNode } from "./tree.js";

// Path-dependent Tree SHAP for one tree (Lundberg et al. 2018, Algorithm 2).
export function treeShap(tree, x, phi) {
  recurse(tree, x, phi, 0, [], 1, 1, -1);
}

function recurse(tree, x, phi, node, parentPath, zero, one, feature) {
  const path = parentPath.map((e) => ({ ...e }));
  extend(path, zero, one, feature);
  if (tree.left[node] === -1) {
    for (let i = 1; i < path.length; i++) {
      phi[path[i].feature] += unwoundSum(path, i) * (path[i].one - path[i].zero) * tree.cond[node];
    }
    return;
  }
  const hot = nextNode(tree, node, x);
  const cold = hot === tree.left[node] ? tree.right[node] : tree.left[node];
  const split = tree.feature[node];
  let inZero = 1;
  let inOne = 1;
  const k = path.findIndex((e) => e.feature === split);
  if (k !== -1) {
    inZero = path[k].zero;
    inOne = path[k].one;
    unwind(path, k);
  }
  recurse(tree, x, phi, hot, path, (tree.cover[hot] / tree.cover[node]) * inZero, inOne, split);
  recurse(tree, x, phi, cold, path, (tree.cover[cold] / tree.cover[node]) * inZero, 0, split);
}

function extend(path, zero, one, feature) {
  const d = path.length;
  path.push({ feature, zero, one, w: d === 0 ? 1 : 0 });
  for (let i = d - 1; i >= 0; i--) {
    path[i + 1].w += (one * path[i].w * (i + 1)) / (d + 1);
    path[i].w = (zero * path[i].w * (d - i)) / (d + 1);
  }
}

function unwind(path, index) {
  const d = path.length - 1;
  const { one, zero } = path[index];
  let next = path[d].w;
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = path[i].w;
      path[i].w = (next * (d + 1)) / ((i + 1) * one);
      next = tmp - (path[i].w * zero * (d - i)) / (d + 1);
    } else {
      path[i].w = (path[i].w * (d + 1)) / (zero * (d - i));
    }
  }
  for (let i = index; i < d; i++) {
    Object.assign(path[i], {
      feature: path[i + 1].feature,
      zero: path[i + 1].zero,
      one: path[i + 1].one,
    });
  }
  path.pop();
}

function unwoundSum(path, index) {
  const d = path.length - 1;
  const { one, zero } = path[index];
  let next = path[d].w;
  let total = 0;
  for (let i = d - 1; i >= 0; i--) {
    if (one !== 0) {
      const tmp = (next * (d + 1)) / ((i + 1) * one);
      total += tmp;
      next = path[i].w - tmp * zero * ((d - i) / (d + 1));
    } else {
      total += path[i].w / zero / ((d - i) / (d + 1));
    }
  }
  return total;
}
