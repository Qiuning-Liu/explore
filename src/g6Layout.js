// G6 5.x delegates force layout to this official AntV layout engine.
// Importing the engine directly keeps the existing SVG renderer and avoids bundling unused G6 renderers.
import { D3ForceLayout } from "@antv/layout";

const GRAPH_WIDTH = 1080;
const GRAPH_HEIGHT = 720;
const ROOT_POSITION = [540, 360];

const BRANCH_TARGETS = {
  history: [245, 215],
  mechanism: [835, 215],
  evidence: [835, 515],
  application: [245, 515],
  root: ROOT_POSITION,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function semanticRadius(node, root, expanded, personalStrength = 0) {
  const importance = clamp(Number(node.importance) || (root ? 5 : 3), 1, 5);
  const relationStrength = clamp(Number(node.relationStrength) || (root ? 100 : 60), 0, 100);
  const semanticWeight = importance / 5 * 0.62 + relationStrength / 100 * 0.38;
  if (root) return 32;
  if (expanded) return 17 + semanticWeight * 8 + Math.min(personalStrength, 3) * 1.5;
  return 8 + semanticWeight * 10;
}

function collisionRadius(node, root, expanded, personalStrength) {
  const circleRadius = semanticRadius(node, root, expanded, personalStrength);
  const longestLine = Math.ceil(String(node.label || "").length / (String(node.label || "").length > 8 ? 2 : 1));
  const labelHalfWidth = clamp(longestLine * 8 + 16, 42, 84);
  return Math.max(circleRadius + 24, labelHalfWidth, root ? 76 : expanded ? 62 : 54);
}

function seededRandom(seedText) {
  let seed = [...seedText].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 2166136261);
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export async function layoutKnowledgeGraph({ atlas, visibleIds, visibleEdges, mode }) {
  if (!atlas || visibleIds.length < 2) return {};

  const visibleSet = new Set(visibleIds);
  const manualPositions = atlas.nodePositions?.[mode] || {};
  const nodes = visibleIds.map((id) => {
    const node = atlas.nodes[id];
    const root = id === atlas.rootId;
    const expanded = atlas.expandedIds.includes(id);
    const personalStrength = (atlas.visits[id] || 0) + (atlas.savedIds.includes(id) ? 1 : 0) + (atlas.notes[id] ? 1 : 0);
    const initial = manualPositions[id] || node?.positions?.[mode] || ROOT_POSITION;
    const target = root ? ROOT_POSITION : BRANCH_TARGETS[node?.branch] || initial;
    return {
      id,
      x: initial[0],
      y: initial[1],
      fx: root || manualPositions[id] ? initial[0] : null,
      fy: root || manualPositions[id] ? initial[1] : null,
      targetX: target[0],
      targetY: target[1],
      collisionRadius: collisionRadius(node || {}, root, expanded, personalStrength),
      branch: node?.branch || "root",
      root,
    };
  });

  const edges = visibleEdges
    .filter((edge) => visibleSet.has(edge.source) && visibleSet.has(edge.target))
    .map((edge, index) => ({
      ...edge,
      id: `${edge.source}-${edge.target}-${index}`,
      distance: edge.source === atlas.rootId ? 230 : 190,
      strength: 0.22 + clamp(Number(edge.relationStrength) || 60, 0, 100) / 260,
    }));

  const layout = new D3ForceLayout({
    node: (datum) => ({ id: datum.id, x: datum.x, y: datum.y }),
    edge: (datum) => ({ id: datum.id, source: datum.source, target: datum.target }),
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
    center: false,
    collide: {
      radius: (node) => node._original.collisionRadius,
      strength: 1,
      iterations: 2,
    },
    manyBody: {
      strength: (node) => node._original.root ? -220 : -145,
      distanceMin: 24,
      distanceMax: 360,
    },
    link: {
      distance: (edge) => edge._original.distance,
      strength: (edge) => edge._original.strength,
      iterations: 2,
    },
    x: {
      x: (node) => node._original.targetX,
      strength: (node) => node._original.root ? 1 : 0.055,
    },
    y: {
      y: (node) => node._original.targetY,
      strength: (node) => node._original.root ? 1 : 0.055,
    },
    alphaDecay: 0.028,
    velocityDecay: 0.34,
    randomSource: seededRandom(`${atlas.id}-${mode}-${visibleIds.slice().sort().join("|")}`),
  });

  // D3's default execution resolves over animation frames. For a knowledge map,
  // calculate the stable layout off-screen in one pass so the UI never sits in
  // an indeterminate "laying out" state.
  layout.execute({ nodes, edges });
  layout.stop();
  layout.tick(visibleIds.length > 38 ? 90 : 60);
  const positions = {};
  layout.forEachNode((node) => {
    positions[node.id] = [
      clamp(node.x, 62, GRAPH_WIDTH - 62),
      clamp(node.y, 92, GRAPH_HEIGHT - 72),
    ];
  });
  layout.simulation?.on("end", null);
  layout.destroy();
  return positions;
}
