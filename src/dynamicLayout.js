const GRAPH_WIDTH = 1080;
const GRAPH_HEIGHT = 720;
const ROOT_POSITION = [540, 360];

const BRANCH_ANGLES = {
  history: -Math.PI * 0.76,
  mechanism: -Math.PI * 0.24,
  evidence: Math.PI * 0.24,
  application: Math.PI * 0.76,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function seededNoise(seedText) {
  let seed = [...seedText].reduce((value, char) => (value * 33 + char.charCodeAt(0)) >>> 0, 5381);
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
}

function semanticRadius(node, root, expanded, personalStrength = 0) {
  const importance = clamp(Number(node?.importance) || (root ? 5 : 3), 1, 5);
  const relationStrength = clamp(Number(node?.relationStrength) || (root ? 100 : 60), 0, 100);
  const semanticWeight = importance / 5 * 0.62 + relationStrength / 100 * 0.38;
  if (root) return 32;
  if (expanded) return 17 + semanticWeight * 8 + Math.min(personalStrength, 3) * 1.5;
  return 8 + semanticWeight * 10;
}

function collisionRadius(node, root, expanded, personalStrength) {
  const label = String(node?.label || "");
  const circleRadius = semanticRadius(node, root, expanded, personalStrength);
  const longestLine = Math.ceil(label.length / (label.length > 8 ? 2 : 1));
  const labelHalfWidth = clamp(longestLine * 8.5 + 26, 52, 118);
  return Math.max(circleRadius + 34, labelHalfWidth, root ? 84 : expanded ? 76 : 66);
}

function buildDepthMap(atlas, visibleIds, visibleEdges) {
  const children = new Map();
  visibleEdges.forEach((edge) => {
    if (!children.has(edge.source)) children.set(edge.source, []);
    children.get(edge.source).push(edge.target);
  });
  const depth = new Map([[atlas.rootId, 0]]);
  const queue = [atlas.rootId];
  while (queue.length) {
    const current = queue.shift();
    const nextDepth = (depth.get(current) || 0) + 1;
    (children.get(current) || []).forEach((child) => {
      if (!depth.has(child)) {
        depth.set(child, nextDepth);
        queue.push(child);
      }
    });
  }
  visibleIds.forEach((id) => {
    if (!depth.has(id)) depth.set(id, id === atlas.rootId ? 0 : 1);
  });
  return depth;
}

function buildBranchRankMap(atlas, visibleIds, depthMap) {
  const groups = {};
  visibleIds.forEach((id) => {
    if (id === atlas.rootId) return;
    const branch = atlas.nodes[id]?.branch || "mechanism";
    groups[branch] ||= [];
    groups[branch].push(id);
  });

  const rank = new Map();
  Object.entries(groups).forEach(([branch, ids]) => {
    ids
      .slice()
      .sort((left, right) => {
        const depthDiff = (depthMap.get(left) || 1) - (depthMap.get(right) || 1);
        if (depthDiff) return depthDiff;
        const leftNode = atlas.nodes[left] || {};
        const rightNode = atlas.nodes[right] || {};
        return (Number(rightNode.importance) || 0) - (Number(leftNode.importance) || 0)
          || String(leftNode.label || "").localeCompare(String(rightNode.label || ""), "zh-CN");
      })
      .forEach((id, index, ordered) => {
        rank.set(id, { branch, index, count: ordered.length });
      });
  });
  return rank;
}

function targetForNode(atlas, id, depthMap, rankMap) {
  if (id === atlas.rootId) return ROOT_POSITION;
  const node = atlas.nodes[id] || {};
  const branch = node.branch || "mechanism";
  const angleBase = BRANCH_ANGLES[branch] ?? BRANCH_ANGLES.mechanism;
  const rank = rankMap.get(id) || { index: 0, count: 1 };
  const depth = clamp(depthMap.get(id) || 1, 1, 5);
  const normalized = rank.count <= 1 ? 0 : rank.index / (rank.count - 1) - 0.5;
  const spread = clamp(0.62 + rank.count * 0.045, 0.72, 1.42);
  const angle = angleBase + normalized * spread;
  const ringOffset = Math.floor(rank.index / 5) * 62 + (rank.index % 3) * 26;
  const radius = 190 + depth * 94 + ringOffset;
  return [
    clamp(ROOT_POSITION[0] + Math.cos(angle) * radius, 70, GRAPH_WIDTH - 70),
    clamp(ROOT_POSITION[1] + Math.sin(angle) * radius, 92, GRAPH_HEIGHT - 78),
  ];
}

function movePair(positions, fixed, a, b, dx, dy) {
  const aFixed = fixed.has(a);
  const bFixed = fixed.has(b);
  if (aFixed && bFixed) return;
  if (aFixed) {
    positions[b][0] += dx;
    positions[b][1] += dy;
    return;
  }
  if (bFixed) {
    positions[a][0] -= dx;
    positions[a][1] -= dy;
    return;
  }
  positions[a][0] -= dx * 0.5;
  positions[a][1] -= dy * 0.5;
  positions[b][0] += dx * 0.5;
  positions[b][1] += dy * 0.5;
}

export function runDynamicKnowledgeLayout({
  atlas,
  visibleIds,
  visibleEdges,
  mode,
  initialPositions,
  onTick,
  onDone,
  maxFrames = 150,
}) {
  if (!atlas || visibleIds.length < 2) {
    onDone?.();
    return () => {};
  }

  const manualPositions = atlas.nodePositions?.[mode] || {};
  const depthMap = buildDepthMap(atlas, visibleIds, visibleEdges);
  const rankMap = buildBranchRankMap(atlas, visibleIds, depthMap);
  const fixed = new Set([atlas.rootId, ...Object.keys(manualPositions)]);
  const visibleSet = new Set(visibleIds);
  const noise = seededNoise(`${atlas.id}-${mode}-${visibleIds.join("|")}`);
  const nodes = visibleIds.map((id) => {
    const node = atlas.nodes[id] || {};
    const root = id === atlas.rootId;
    const expanded = atlas.expandedIds.includes(id);
    const personalStrength = (atlas.visits[id] || 0) + (atlas.savedIds.includes(id) ? 1 : 0) + (atlas.notes[id] ? 1 : 0);
    return {
      id,
      branch: node.branch || "root",
      depth: depthMap.get(id) || 0,
      radius: collisionRadius(node, root, expanded, personalStrength),
      target: targetForNode(atlas, id, depthMap, rankMap),
      drift: noise() * 0.035,
    };
  });

  const nodeMeta = new Map(nodes.map((node) => [node.id, node]));
  const positions = {};
  const velocities = {};

  nodes.forEach((node) => {
    const raw = manualPositions[node.id] || initialPositions[node.id] || atlas.nodes[node.id]?.positions?.[mode] || ROOT_POSITION;
    positions[node.id] = [
      clamp(raw[0], 62, GRAPH_WIDTH - 62),
      clamp(raw[1], 92, GRAPH_HEIGHT - 72),
    ];
    velocities[node.id] = [0, 0];
  });
  positions[atlas.rootId] = [...ROOT_POSITION];

  const edges = visibleEdges
    .filter((edge) => visibleSet.has(edge.source) && visibleSet.has(edge.target))
    .map((edge) => ({
      ...edge,
      distance: edge.source === atlas.rootId ? 250 : 210 + Math.min(depthMap.get(edge.target) || 1, 3) * 30,
      strength: 0.022 + clamp(Number(edge.relationStrength) || 60, 0, 100) / 4200,
    }));

  let frame = 0;
  let raf = 0;
  let stopped = false;

  const step = () => {
    if (stopped) return;
    frame += 1;
    const alpha = Math.max(0.035, 0.22 * Math.exp(-frame / 110));

    nodes.forEach((node) => {
      if (fixed.has(node.id)) return;
      const current = positions[node.id];
      const strength = node.depth <= 1 ? 0.017 : 0.012;
      velocities[node.id][0] += (node.target[0] - current[0]) * strength * alpha;
      velocities[node.id][1] += (node.target[1] - current[1]) * strength * alpha;
      const radialX = current[0] - ROOT_POSITION[0];
      const radialY = current[1] - ROOT_POSITION[1];
      const radialLength = Math.max(1, Math.hypot(radialX, radialY));
      velocities[node.id][0] += (-radialY / radialLength) * node.drift * alpha;
      velocities[node.id][1] += (radialX / radialLength) * node.drift * alpha;
    });

    edges.forEach((edge) => {
      const source = positions[edge.source];
      const target = positions[edge.target];
      if (!source || !target) return;
      const dx = target[0] - source[0];
      const dy = target[1] - source[1];
      const distance = Math.max(1, Math.hypot(dx, dy));
      const delta = (distance - edge.distance) * edge.strength * alpha;
      const mx = dx / distance * delta;
      const my = dy / distance * delta;
      if (!fixed.has(edge.source)) {
        velocities[edge.source][0] += mx;
        velocities[edge.source][1] += my;
      }
      if (!fixed.has(edge.target)) {
        velocities[edge.target][0] -= mx;
        velocities[edge.target][1] -= my;
      }
    });

    for (let iteration = 0; iteration < 2; iteration += 1) {
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          const pa = positions[a.id];
          const pb = positions[b.id];
          const dx = pb[0] - pa[0] || 0.01;
          const dy = pb[1] - pa[1] || 0.01;
          const distance = Math.max(1, Math.hypot(dx, dy));
          const sameBranch = a.branch === b.branch;
          const minDistance = a.radius + b.radius + (sameBranch ? 28 : 38);
          if (distance < minDistance) {
            const overlapRatio = (minDistance - distance) / minDistance;
            const push = (minDistance - distance) / distance * (0.22 + overlapRatio * 0.18);
            movePair(positions, fixed, a.id, b.id, dx * push, dy * push);
          } else if (distance < minDistance + 78) {
            const push = (minDistance + 78 - distance) / distance * 0.0035 * alpha;
            movePair(positions, fixed, a.id, b.id, dx * push, dy * push);
          }
        }
      }
    }

    let movement = 0;
    nodes.forEach((node) => {
      if (fixed.has(node.id)) {
        positions[node.id] = node.id === atlas.rootId ? [...ROOT_POSITION] : [...manualPositions[node.id]];
        velocities[node.id] = [0, 0];
        return;
      }
      velocities[node.id][0] *= 0.86;
      velocities[node.id][1] *= 0.86;
      const maxStep = 5.4;
      const stepLength = Math.max(1, Math.hypot(velocities[node.id][0], velocities[node.id][1]));
      const stepScale = Math.min(1, maxStep / stepLength);
      positions[node.id][0] = clamp(positions[node.id][0] + velocities[node.id][0] * stepScale, node.radius, GRAPH_WIDTH - node.radius);
      positions[node.id][1] = clamp(positions[node.id][1] + velocities[node.id][1] * stepScale, node.radius + 18, GRAPH_HEIGHT - node.radius);
      movement += Math.abs(velocities[node.id][0]) + Math.abs(velocities[node.id][1]);
    });

    onTick?.(Object.fromEntries(Object.entries(positions).map(([id, value]) => [id, [...value]])));

    if (frame < maxFrames && movement > 0.04) {
      raf = window.requestAnimationFrame(step);
    } else {
      onDone?.();
    }
  };

  raf = window.requestAnimationFrame(step);
  return () => {
    stopped = true;
    if (raf) window.cancelAnimationFrame(raf);
  };
}
