import { useEffect, useMemo, useRef, useState } from "react";
import { branches } from "./data.js";
import { runDynamicKnowledgeLayout } from "./dynamicLayout.js";
import { layoutKnowledgeGraph } from "./g6Layout.js";

const MODE_LABELS = {
  understand: "理解概念",
  personal: "我的疆域",
};

const MODEL_OPTIONS = {
  "deepseek-v4-flash": {
    short: "Flash",
    label: "DeepSeek V4 Flash",
    hint: "更快，适合日常探索",
  },
  "deepseek-v4-pro": {
    short: "Pro",
    label: "DeepSeek V4 Pro",
    hint: "更深，适合复杂概念",
  },
};

const PANEL_TABS = [
  ["overview", "概览"],
  ["theory", "谱系"],
  ["history", "历史"],
  ["debate", "争议"],
  ["research", "研究"],
  ["sources", "参考文献"],
];

const ROLE_LABELS = {
  origin: "理论源头",
  classic_text: "经典文献",
  turning_point: "关键转向",
  competing_theory: "竞争理论",
  construct: "核心构念",
  antecedent: "前因变量",
  outcome: "结果变量",
  mediator: "中介机制",
  moderator: "调节条件",
  boundary_condition: "边界条件",
  measurement: "测量工具",
  method: "研究方法",
  systematic_review: "证据综述",
  validity_threat: "效度威胁",
  setting: "研究场域",
  population: "研究对象",
  intervention: "干预实践",
  policy: "政策制度",
  equity_ethics: "公平伦理",
};

const EDGE_TYPE_LABELS = {
  originates_from: "源自",
  extends: "扩展",
  critiques: "批判",
  operationalizes: "操作化",
  measures: "测量",
  predicts: "预测",
  mediates: "中介",
  moderates: "调节",
  contrasts_with: "对照",
  applies_to: "应用于",
  contextualizes: "置于情境",
  methodologically_depends_on: "方法依赖",
};

const SUPPORT_LABELS = {
  strong: "强",
  moderate: "中等",
  emerging: "新兴",
  contested: "有争议",
  insufficient: "不足",
};

const BASIS_LABELS = {
  systematic_review: "系统综述",
  classic_theory: "经典理论",
  empirical: "实证研究",
  metadata_only: "仅元数据",
  model_inference: "模型推断",
};

const ROOT_POSITION = [540, 360];
const INITIAL_SLOTS = {
  history: [[350, 230], [245, 265], [345, 115], [170, 175], [150, 335]],
  mechanism: [[730, 230], [835, 265], [735, 115], [910, 175], [930, 335]],
  evidence: [[730, 490], [835, 455], [735, 605], [910, 545], [930, 385]],
  application: [[350, 490], [245, 455], [345, 605], [170, 545], [150, 385]],
};
const CHILD_OFFSETS = {
  history: [[-135, -105], [-195, -55], [-85, -170], [-220, -140], [-235, 30]],
  mechanism: [[135, -105], [195, -55], [85, -170], [220, -140], [235, 30]],
  evidence: [[135, 105], [195, 55], [85, 170], [220, 140], [235, -30]],
  application: [[-135, 105], [-195, 55], [-85, 170], [-220, 140], [-235, -30]],
};

function readStored(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

async function apiJson(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "请求失败");
  return payload;
}

function apiUrl(path) {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  const normalizedPath = String(path).replace(/^\/+/, "");
  return `${normalizedBase}${normalizedPath}`;
}

function appBasePath() {
  const base = import.meta.env.BASE_URL || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

function shareIdFromLocation() {
  const base = appBasePath();
  const prefix = base === "/" ? "" : base.replace(/\/$/, "");
  const pathname = window.location.pathname;
  const localPath = prefix && pathname.startsWith(prefix) ? pathname.slice(prefix.length) || "/" : pathname;
  const match = localPath.match(/^\/share\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function appHomeUrl() {
  return appBasePath();
}

function makeId(prefix = "item") {
  const random = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

function normalizeLabel(value = "") {
  return value.trim().toLocaleLowerCase().replace(/[\s·・—_-]+/g, "");
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function labelLines(label) {
  if (label.length <= 8) return [label];
  const midpoint = Math.ceil(label.length / 2);
  return [label.slice(0, midpoint), label.slice(midpoint)];
}

function nodeVisual(node) {
  return {
    label: node.domainLabel || branches[node.branch]?.label || "综合领域",
    color: node.color || branches[node.branch]?.color || "#7fc4bc",
  };
}

function parentEdgeFor(atlas, id) {
  return atlas?.edges.find((edge) => edge.target === id);
}

function pathTo(atlas, id) {
  if (!atlas) return [];
  const path = [];
  let current = id;
  const guard = new Set();
  while (current && !guard.has(current)) {
    guard.add(current);
    path.unshift(current);
    current = parentEdgeFor(atlas, current)?.source;
  }
  return path;
}

function compactContextNode(atlas, id) {
  const node = atlas?.nodes?.[id];
  if (!node) return null;
  const incoming = parentEdgeFor(atlas, id);
  return {
    id,
    label: node.label,
    branch: node.branch,
    branchLabel: branches[node.branch]?.label || (node.branch === "root" ? "根概念" : "综合领域"),
    domainLabel: node.domainLabel || atlas.domainLabel || "",
    summary: node.summary || "",
    relationFromParent: incoming?.relation || "",
    reasonFromParent: incoming?.reason || "",
  };
}

function buildExpansionContext(atlas, nodeId) {
  if (!atlas?.nodes?.[nodeId]) return null;
  const root = atlas.nodes[atlas.rootId];
  const current = atlas.nodes[nodeId];
  const pathIds = pathTo(atlas, nodeId);
  const parentId = parentEdgeFor(atlas, nodeId)?.source;
  const sameBranch = Object.values(atlas.nodes)
    .filter((node) => node.id !== nodeId && node.branch === current.branch)
    .slice(0, 18)
    .map((node) => compactContextNode(atlas, node.id))
    .filter(Boolean);
  const existingConcepts = Object.values(atlas.nodes)
    .filter((node) => node.id !== nodeId)
    .map((node) => ({
      label: node.label,
      branch: node.branch,
      branchLabel: branches[node.branch]?.label || (node.branch === "root" ? "根概念" : "综合领域"),
    }))
    .slice(0, 64);

  return {
    rootConcept: {
      id: atlas.rootId,
      label: root?.label || atlas.title || atlas.query,
      originalQuery: atlas.query || atlas.title,
      domainLabel: atlas.domainLabel || root?.domainLabel || "",
      summary: root?.summary || "",
    },
    currentNode: compactContextNode(atlas, nodeId),
    parentNode: parentId ? compactContextNode(atlas, parentId) : null,
    path: pathIds.map((id) => compactContextNode(atlas, id)).filter(Boolean),
    branchFrame: current.branch && current.branch !== "root"
      ? {
        id: current.branch,
        label: branches[current.branch]?.label || current.branch,
        hint: branches[current.branch]?.hint || "",
      }
      : null,
    sameBranchConcepts: sameBranch,
    existingConcepts,
    expansionPolicy: "扩展当前节点，但所有候选概念必须服务于根概念及其学术语境；避免把当前节点当成全新的根主题。",
  };
}

function pathExists(edges, start, goal) {
  const stack = [start];
  const visited = new Set();
  while (stack.length) {
    const current = stack.pop();
    if (current === goal) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    edges.forEach((edge) => {
      if (edge.source === current && !visited.has(edge.target)) stack.push(edge.target);
    });
  }
  return false;
}

function sanitizeAtlasGraph(atlas) {
  if (!atlas?.nodes || !Array.isArray(atlas.edges)) return atlas;
  const cleanEdges = [];
  atlas.edges.forEach((edge) => {
    if (!atlas.nodes[edge.source] || !atlas.nodes[edge.target]) return;
    if (edge.source === edge.target || pathExists(cleanEdges, edge.target, edge.source)) return;
    if (cleanEdges.some((item) => item.source === edge.source && item.target === edge.target)) return;
    cleanEdges.push({
      ...edge,
      edgeType: EDGE_TYPE_LABELS[edge.edgeType] ? edge.edgeType : "extends",
      evidenceStatus: normalizeEvidenceStatus(edge.evidenceStatus),
    });
  });
  const childrenBySource = cleanEdges.reduce((result, edge) => {
    result[edge.source] = [...(result[edge.source] || []), edge.target];
    return result;
  }, {});
  const cleanNodes = Object.fromEntries(Object.entries(atlas.nodes).map(([id, node]) => [id, {
    ...node,
    role: ROLE_LABELS[node.role] ? node.role : (node.branch === "root" ? "construct" : "construct"),
    edgeType: EDGE_TYPE_LABELS[node.edgeType] ? node.edgeType : "extends",
    evidenceStatus: normalizeEvidenceStatus(node.evidenceStatus),
    researchUse: normalizeResearchUse(node.researchUse),
    conceptBoundary: node.conceptBoundary || { includes: [], excludes: [], confusableWith: [] },
    theoryLineage: safeArray(node.theoryLineage),
    nextReadingPath: safeArray(node.nextReadingPath),
    researchQuestionSeeds: safeArray(node.researchQuestionSeeds),
    children: [...new Set(childrenBySource[id] || [])],
  }]));
  return {
    ...atlas,
    schemaVersion: Math.max(Number(atlas.schemaVersion) || 4, 5),
    ownerId: atlas.ownerId || null,
    saved: atlas.saved !== false,
    syncStatus: atlas.syncStatus || (atlas.saved === false ? "local-draft" : "local-saved"),
    references: atlas.references || {},
    selectionByNode: atlas.selectionByNode || {},
    nodes: cleanNodes,
    edges: cleanEdges,
  };
}

function migrateStoredAtlases() {
  const current = readStored("atlas-collections-v4", null);
  if (Array.isArray(current)) return current.map(sanitizeAtlasGraph);
  const previous = readStored("atlas-collections-v3", null);
  if (Array.isArray(previous)) return previous.map(sanitizeAtlasGraph);
  return readStored("atlas-collections-v2", []).map((atlas) => sanitizeAtlasGraph({ ...atlas, saved: true }));
}

function claimText(item) {
  return typeof item === "string" ? item : item?.text || "";
}

function claimSourceIds(item) {
  return typeof item === "string" ? [] : Array.isArray(item?.sourceIds) ? item.sourceIds : [];
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeEvidenceStatus(status = {}) {
  const safeStatus = status && typeof status === "object" ? status : {};
  return {
    supportLevel: SUPPORT_LABELS[safeStatus.supportLevel] ? safeStatus.supportLevel : "insufficient",
    basis: BASIS_LABELS[safeStatus.basis] ? safeStatus.basis : "model_inference",
    caveat: safeStatus.caveat || "证据状态仍需进一步核实。",
    sourceIds: safeArray(safeStatus.sourceIds),
  };
}

function normalizeResearchUse(value = {}) {
  if (typeof value === "string") {
    return { whyItMatters: value, possibleUse: "帮助形成理论框架或后续阅读路径。", nextReadingPriority: "medium" };
  }
  const safeValue = value && typeof value === "object" ? value : {};
  return {
    whyItMatters: safeValue.whyItMatters || "",
    possibleUse: safeValue.possibleUse || "",
    nextReadingPriority: ["high", "medium", "low"].includes(safeValue.nextReadingPriority) ? safeValue.nextReadingPriority : "medium",
  };
}

function evidenceSourceIds(status) {
  return safeArray(status?.sourceIds);
}

function namespaceResultReferences(rawResult, prefix) {
  const references = Array.isArray(rawResult?.references) ? rawResult.references : [];
  const idMap = new Map(references.map((reference, index) => [reference.id || `ref-${index + 1}`, `${prefix}-${reference.id || `ref-${index + 1}`}`]));
  const remap = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map((id) => idMap.get(id)).filter(Boolean))];
  const remapEvidenceStatus = (status) => ({ ...normalizeEvidenceStatus(status), sourceIds: remap(status?.sourceIds) });
  const remapConceptBoundary = (boundary = {}) => ({
    includes: safeArray(boundary.includes),
    excludes: safeArray(boundary.excludes),
    confusableWith: safeArray(boundary.confusableWith).map((item) => ({ ...item, sourceIds: remap(item.sourceIds) })),
  });
  return {
    ...rawResult,
    summarySourceIds: remap(rawResult.summarySourceIds),
    evidenceStatus: remapEvidenceStatus(rawResult.evidenceStatus),
    researchUse: normalizeResearchUse(rawResult.researchUse),
    keyPoints: (rawResult.keyPoints || []).map((item) => typeof item === "string" ? { text: item, sourceIds: [] } : { ...item, sourceIds: remap(item.sourceIds) }),
    timeline: (rawResult.timeline || []).map((item) => ({ ...item, sourceIds: remap(item.sourceIds) })),
    debate: (rawResult.debate || []).map((item) => ({ ...item, sourceIds: remap(item.sourceIds) })),
    conceptBoundary: remapConceptBoundary(rawResult.conceptBoundary),
    theoryLineage: safeArray(rawResult.theoryLineage).map((item) => ({ ...item, representativeSourceIds: remap(item.representativeSourceIds) })),
    nextReadingPath: safeArray(rawResult.nextReadingPath).map((item) => ({ ...item, sourceIds: remap(item.sourceIds) })),
    researchQuestionSeeds: safeArray(rawResult.researchQuestionSeeds).map((item) => ({ ...item, sourceIds: remap(item.sourceIds) })),
    selected: (rawResult.selected || []).map((item) => ({
      ...item,
      sourceIds: remap(item.sourceIds),
      evidenceStatus: remapEvidenceStatus(item.evidenceStatus),
      conceptBoundary: remapConceptBoundary(item.conceptBoundary),
      researchUse: normalizeResearchUse(item.researchUse),
    })),
    references: references.map((reference, index) => ({ ...reference, id: idMap.get(reference.id || `ref-${index + 1}`) })),
  };
}

function makePositions(basePosition, branch, branchIndex, depth) {
  if (depth === 1) {
    const understand = INITIAL_SLOTS[branch]?.[branchIndex] || [450 + branchIndex * 35, 200];
    return {
      understand,
      domain: [understand[0], clamp(understand[1] + (branch === "history" ? 55 : 0), 85, 650)],
      personal: [clamp(540 + (understand[0] - 540) * 0.82, 70, 1010), clamp(360 + (understand[1] - 360) * 0.82, 90, 650)],
    };
  }

  const offset = CHILD_OFFSETS[branch]?.[branchIndex] || [120, 90];
  const scale = Math.max(0.62, 0.82 - depth * 0.04);
  const position = [
    clamp(basePosition[0] + offset[0] * scale, 55, 1025),
    clamp(basePosition[1] + offset[1] * scale, 80, 655),
  ];
  return {
    understand: position,
    domain: [position[0], clamp(position[1] + (branch === "history" ? 28 : 0), 80, 655)],
    personal: [clamp(540 + (position[0] - 540) * 0.9, 55, 1025), clamp(360 + (position[1] - 360) * 0.9, 80, 655)],
  };
}

function makeManualPositions(parent, childIndex) {
  const positions = {};
  Object.entries(parent.positions || { understand: ROOT_POSITION, domain: ROOT_POSITION, personal: ROOT_POSITION }).forEach(([mode, base]) => {
    const angle = 0.55 + childIndex * 1.37;
    const radius = 125 + Math.floor(childIndex / 5) * 24;
    positions[mode] = [
      clamp(base[0] + Math.cos(angle) * radius, 55, 845),
      clamp(base[1] + Math.sin(angle) * radius, 80, 655),
    ];
  });
  return positions;
}

function nodeFromCandidate(item, id, positions, domainLabel) {
  const score = clamp(Number(item.score) || 60, 0, 100);
  const importance = clamp(Number(item.importance) || Math.round(score / 20), 1, 5);
  const relationStrength = clamp(Number(item.relationStrength) || score, 0, 100);
  const role = ROLE_LABELS[item.role] ? item.role : "construct";
  const edgeType = EDGE_TYPE_LABELS[item.edgeType] ? item.edgeType : "extends";
  const evidenceStatus = normalizeEvidenceStatus(item.evidenceStatus);
  return {
    id,
    label: item.name,
    domainLabel,
    branch: item.branch,
    color: branches[item.branch]?.color,
    role,
    edgeType,
    score,
    importance,
    relationStrength,
    evidenceStatus,
    researchUse: normalizeResearchUse(item.researchUse),
    conceptBoundary: item.conceptBoundary || { includes: [], excludes: [], confusableWith: [] },
    summary: item.summary || item.reason || "等待进一步展开这个概念。",
    summarySourceIds: item.sourceIds || [],
    keyPoints: [
      item.reason ? { text: item.reason, sourceIds: item.sourceIds || [] } : null,
      { text: `它与上层概念的关系是“${item.relation}”。`, sourceIds: item.sourceIds || [] },
      evidenceStatus.caveat ? { text: `证据状态：${SUPPORT_LABELS[evidenceStatus.supportLevel]}，依据为${BASIS_LABELS[evidenceStatus.basis]}。${evidenceStatus.caveat}`, sourceIds: evidenceStatus.sourceIds || [] } : null,
    ].filter(Boolean),
    timeline: [],
    debate: [],
    theoryLineage: [],
    nextReadingPath: [],
    researchQuestionSeeds: [],
    provenance: "ai",
    children: [],
    positions,
  };
}

function createAtlas(payload, query, model) {
  const atlasId = makeId("atlas");
  const rootId = makeId("root");
  const result = namespaceResultReferences(payload.result, rootId);
  const nodes = {};
  const edges = [];
  const branchCounts = {};

  nodes[rootId] = {
    id: rootId,
    label: result.canonicalName || query,
    domainLabel: result.domainLabel || "综合领域",
    branch: "root",
    color: "#7fc4bc",
    summary: result.summary || "",
    summarySourceIds: result.summarySourceIds || [],
    keyPoints: result.keyPoints || [],
    timeline: result.timeline || [],
    debate: result.debate || [],
    conceptBoundary: result.conceptBoundary || { includes: [], excludes: [], confusableWith: [] },
    theoryLineage: result.theoryLineage || [],
    nextReadingPath: result.nextReadingPath || [],
    researchQuestionSeeds: result.researchQuestionSeeds || [],
    evidenceStatus: normalizeEvidenceStatus(result.evidenceStatus || { supportLevel: "moderate", basis: "systematic_review", caveat: "根概念证据状态由本轮入选文献初步判断。" }),
    researchUse: normalizeResearchUse(result.researchUse || { whyItMatters: "作为当前图谱的根概念，决定理论路径、检索边界和后续阅读顺序。", possibleUse: "用于界定研究主题、搭建理论框架和追踪文献传统。", nextReadingPriority: "high" }),
    provenance: "ai",
    children: [],
    positions: { understand: ROOT_POSITION, domain: ROOT_POSITION, personal: ROOT_POSITION },
  };

  (result.selected || []).forEach((item, index) => {
    const branch = branches[item.branch] ? item.branch : "mechanism";
    const branchIndex = branchCounts[branch] || 0;
    branchCounts[branch] = branchIndex + 1;
    const childId = makeId(`node-${index + 1}`);
    nodes[childId] = nodeFromCandidate(
      { ...item, branch },
      childId,
      makePositions(ROOT_POSITION, branch, branchIndex, 1),
      result.domainLabel,
    );
    nodes[rootId].children.push(childId);
    edges.push({
      source: rootId,
      target: childId,
      relation: item.relation || "相关于",
      edgeType: nodes[childId].edgeType || item.edgeType || "extends",
      reason: item.reason || "帮助建立对根概念的结构化理解。",
      sourceIds: item.sourceIds || [],
      importance: nodes[childId].importance,
      relationStrength: nodes[childId].relationStrength,
      evidenceStatus: nodes[childId].evidenceStatus,
      branch,
    });
  });

  const now = new Date().toISOString();
  return {
    id: atlasId,
    schemaVersion: 5,
    ownerId: null,
    saved: false,
    syncStatus: "local-draft",
    title: result.canonicalName || query,
    query,
    domainLabel: result.domainLabel || "综合领域",
    model,
    academicMode: Boolean(payload.academicMode),
    rootId,
    nodes,
    edges,
    expandedIds: [rootId],
    savedIds: [],
    visits: { [rootId]: 1 },
    notes: {},
    nodePositions: {},
    references: Object.fromEntries((result.references || []).map((reference) => [reference.id, reference])),
    selectionByNode: {
      [rootId]: {
        model: payload.model || model,
        selected: result.selected || [],
        deferred: result.deferred || [],
        verificationQueries: result.verificationQueries || [],
        referenceIds: (result.references || []).map((reference) => reference.id),
        citationAudit: result.citationAudit,
        retrievalAudit: result.retrievalAudit,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

function mergeExpansion(atlas, nodeId, payload, model) {
  const safeAtlas = sanitizeAtlasGraph(atlas);
  const result = namespaceResultReferences(payload.result, nodeId);
  const nodes = { ...safeAtlas.nodes };
  const edges = [...safeAtlas.edges];
  const parent = nodes[nodeId];
  if (!parent) return safeAtlas;

  const depth = Math.max(2, pathTo(safeAtlas, nodeId).length);
  const branchCounts = {};
  const existingByLabel = new Map(Object.values(nodes).map((node) => [normalizeLabel(node.label), node.id]));
  const children = [];

  (result.selected || []).forEach((item, index) => {
    const branch = branches[item.branch] ? item.branch : "mechanism";
    const branchIndex = branchCounts[branch] || 0;
    branchCounts[branch] = branchIndex + 1;
    let childId = existingByLabel.get(normalizeLabel(item.name));
    if (!childId) {
      childId = makeId(`node-${index + 1}`);
      const basePosition = parent.positions?.understand || ROOT_POSITION;
      nodes[childId] = nodeFromCandidate(
        { ...item, branch },
        childId,
        makePositions(basePosition, branch, branchIndex, depth),
        result.domainLabel || parent.domainLabel,
      );
      existingByLabel.set(normalizeLabel(item.name), childId);
    }
    if (childId === nodeId || pathExists(edges, childId, nodeId)) return;
    children.push(childId);
    if (!edges.some((edge) => edge.source === nodeId && edge.target === childId)) {
      edges.push({
        source: nodeId,
        target: childId,
        relation: item.relation || "相关于",
        edgeType: nodes[childId]?.edgeType || item.edgeType || "extends",
        reason: item.reason || "帮助继续理解这一概念。",
        sourceIds: item.sourceIds || [],
        importance: nodes[childId]?.importance || clamp(Number(item.importance) || Math.round((Number(item.score) || 60) / 20), 1, 5),
        relationStrength: nodes[childId]?.relationStrength || clamp(Number(item.relationStrength) || Number(item.score) || 60, 0, 100),
        evidenceStatus: nodes[childId]?.evidenceStatus || normalizeEvidenceStatus(item.evidenceStatus),
        branch,
      });
    }
  });

  nodes[nodeId] = {
    ...parent,
    label: result.canonicalName || parent.label,
    domainLabel: result.domainLabel || parent.domainLabel,
    summary: result.summary || parent.summary,
    summarySourceIds: result.summarySourceIds || parent.summarySourceIds || [],
    keyPoints: result.keyPoints?.length ? result.keyPoints : parent.keyPoints,
    timeline: result.timeline || parent.timeline,
    debate: result.debate || parent.debate,
    conceptBoundary: result.conceptBoundary || parent.conceptBoundary,
    theoryLineage: result.theoryLineage || parent.theoryLineage || [],
    nextReadingPath: result.nextReadingPath || parent.nextReadingPath || [],
    researchQuestionSeeds: result.researchQuestionSeeds || parent.researchQuestionSeeds || [],
    evidenceStatus: result.evidenceStatus || parent.evidenceStatus,
    researchUse: result.researchUse || parent.researchUse,
    provenance: "ai",
    children: [...new Set([...parent.children, ...children])],
  };

  return {
    ...safeAtlas,
    nodes,
    edges,
    references: { ...safeAtlas.references, ...Object.fromEntries((result.references || []).map((reference) => [reference.id, reference])) },
    model,
    expandedIds: [...new Set([...safeAtlas.expandedIds, nodeId])],
    selectionByNode: {
      ...safeAtlas.selectionByNode,
      [nodeId]: {
        model: payload.model || model,
        expansionContext: payload.expansionContext || null,
        selected: result.selected || [],
        deferred: result.deferred || [],
        verificationQueries: result.verificationQueries || [],
        referenceIds: (result.references || []).map((reference) => reference.id),
        citationAudit: result.citationAudit,
        retrievalAudit: result.retrievalAudit,
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

function SearchComposer({ id, value, onChange, onSubmit, model, onModel, loading, compact = false }) {
  return (
    <form className={`search-composer ${compact ? "is-compact" : ""}`} onSubmit={onSubmit}>
      <label className="sr-only" htmlFor={id}>查询概念</label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="输入一个概念，例如：结构主义"
        autoComplete="off"
      />
      <fieldset className="model-choice" aria-label="DeepSeek 模型">
        <legend className="sr-only">选择模型</legend>
        {Object.entries(MODEL_OPTIONS).map(([modelId, option]) => (
          <button
            key={modelId}
            type="button"
            className={model === modelId ? "is-active" : ""}
            onClick={() => onModel(modelId)}
            title={option.hint}
            aria-pressed={model === modelId}
          >
            {option.short}
          </button>
        ))}
      </fieldset>
      <button className="explore-button" type="submit" disabled={loading || !value.trim()}>
        {loading ? "构建中" : "生成图谱"}
      </button>
    </form>
  );
}

function GraphNode({
  node,
  position,
  root,
  expanded,
  selected,
  dimmed,
  dragging,
  loading,
  personalStrength,
  readOnly = false,
  onActivate,
  onExpand,
  onDragStart,
  onDragMove,
  onDragEnd,
}) {
  const visual = nodeVisual(node);
  const importance = clamp(Number(node.importance) || (root ? 5 : 3), 1, 5);
  const relationStrength = clamp(Number(node.relationStrength) || (root ? 100 : 60), 0, 100);
  const semanticWeight = importance / 5 * 0.62 + relationStrength / 100 * 0.38;
  const radius = root
    ? 32
    : expanded
      ? 17 + semanticWeight * 8 + Math.min(personalStrength, 3) * 1.5
      : 8 + semanticWeight * 10;
  const lines = labelLines(node.label);

  const activateFromKeyboard = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate(node.id);
    }
  };

  return (
    <g
      className={`graph-node ${expanded ? "is-expanded" : "is-ghost"} ${selected ? "is-selected" : ""} ${dimmed ? "is-dimmed" : ""} ${dragging ? "is-dragging" : ""} ${loading ? "is-loading" : ""} ${readOnly ? "is-readonly" : ""}`}
      transform={`translate(${position[0]}, ${position[1]})`}
      role="button"
      tabIndex="0"
      aria-label={`${node.label}，${readOnly ? "公开分享，只能查看" : loading ? "正在延伸" : expanded ? "已展开" : "单击查看，双击发散"}${readOnly ? "" : "，可拖拽移动"}`}
      onPointerDown={(event) => !readOnly && onDragStart(event, node.id, position)}
      onPointerMove={(event) => !readOnly && onDragMove(event, node.id)}
      onPointerUp={(event) => !readOnly && onDragEnd(event, node.id)}
      onPointerCancel={(event) => !readOnly && onDragEnd(event, node.id)}
      onClick={(event) => {
        event.stopPropagation();
        onActivate(node.id);
      }}
      onDoubleClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!readOnly) onExpand(node.id);
      }}
      onKeyDown={activateFromKeyboard}
    >
      <title>{readOnly ? `单击查看${node.label}；公开分享为只读快照` : loading ? `正在延伸${node.label}` : `单击查看${node.label}，双击发散；可拖拽移动`}</title>
      <circle className="node-hit-area" r={Math.max(30, radius + 8)} />
      <circle className="node-orbit" r={radius + 7} stroke={selected ? "#f0c978" : visual.color} />
      <circle className="node-core" r={radius} fill={expanded ? visual.color : "#222a40"} stroke={expanded ? "#dce5e3" : branches[node.branch]?.color || visual.color} />
      {!expanded && <circle className="ghost-pulse" r={radius + 4} />}
      <text className="node-label" textAnchor="middle" y={radius + 23}>
        {lines.map((line, index) => (
          <tspan key={`${line}-${index}`} x="0" dy={index === 0 ? 0 : 16}>{line}</tspan>
        ))}
      </text>
    </g>
  );
}

function citationAuthorLabel(reference) {
  const authors = Array.isArray(reference?.authors) ? reference.authors : [];
  const compact = authors.map((author) => {
    const value = String(author || "").trim();
    if (!value) return "";
    if (/^[\u3400-\u9fff·]+$/.test(value)) return value;
    const pieces = value.split(/\s+/);
    return pieces.at(-1);
  }).filter(Boolean);
  if (!compact.length) return "来源";
  if (compact.length === 1) return compact[0];
  if (compact.length === 2) return `${compact[0]} & ${compact[1]}`;
  return `${compact[0]} et al.`;
}

function InlineCitations({ sourceIds, references, provenance }) {
  const ids = [...new Set((sourceIds || []).filter((id) => references[id]))];
  if (!ids.length) {
    return provenance === "user" ? <span className="citation-chip is-user">用户添加</span> : null;
  }
  return (
    <span className="inline-citations">
      {ids.map((id) => {
        const reference = references[id];
        return <span key={id} className={`citation-chip ${reference.verified ? "is-verified" : "is-unverified"}`} title={reference.apa}>{citationAuthorLabel(reference)}, {reference.year || "n.d."}</span>;
      })}
    </span>
  );
}

function EvidenceStatus({ status, references, provenance }) {
  const normalized = normalizeEvidenceStatus(status);
  return (
    <div className={`evidence-status-card is-${normalized.supportLevel}`}>
      <div>
        <span>证据状态</span>
        <strong>{SUPPORT_LABELS[normalized.supportLevel]} · {BASIS_LABELS[normalized.basis]}</strong>
      </div>
      <p>{normalized.caveat} <InlineCitations sourceIds={normalized.sourceIds} references={references} provenance={provenance} /></p>
    </div>
  );
}

function ResearchUse({ value }) {
  const use = normalizeResearchUse(value);
  return (
    <div className="research-use-card">
      <div><span>研究用途</span><strong>{use.nextReadingPriority === "high" ? "优先阅读" : use.nextReadingPriority === "low" ? "低优先级" : "中等优先"}</strong></div>
      {use.whyItMatters && <p>{use.whyItMatters}</p>}
      {use.possibleUse && <p>{use.possibleUse}</p>}
    </div>
  );
}

function ConceptBoundary({ boundary, references, provenance }) {
  const clean = boundary || { includes: [], excludes: [], confusableWith: [] };
  const hasContent = safeArray(clean.includes).length || safeArray(clean.excludes).length || safeArray(clean.confusableWith).length;
  if (!hasContent) return <p className="empty-section">这个节点还没有形成明确的概念边界。</p>;
  return (
    <div className="boundary-grid">
      {safeArray(clean.includes).length > 0 && <div><h3>包括</h3><ul>{clean.includes.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {safeArray(clean.excludes).length > 0 && <div><h3>排除</h3><ul>{clean.excludes.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {safeArray(clean.confusableWith).length > 0 && (
        <div className="confusable-list">
          <h3>易混淆概念</h3>
          {clean.confusableWith.map((item) => (
            <article key={item.name}>
              <strong>{item.name}</strong>
              <p>{item.difference} <InlineCitations sourceIds={item.sourceIds} references={references} provenance={provenance} /></p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function referenceIdsForNode(node, incomingEdge, selection) {
  return [...new Set([
    ...(node.summarySourceIds || []),
    ...(node.keyPoints || []).flatMap(claimSourceIds),
    ...(node.timeline || []).flatMap((item) => item.sourceIds || []),
    ...(node.debate || []).flatMap((item) => item.sourceIds || []),
    ...(node.conceptBoundary?.confusableWith || []).flatMap((item) => item.sourceIds || []),
    ...(node.theoryLineage || []).flatMap((item) => item.representativeSourceIds || []),
    ...(node.nextReadingPath || []).flatMap((item) => item.sourceIds || []),
    ...(node.researchQuestionSeeds || []).flatMap((item) => item.sourceIds || []),
    ...evidenceSourceIds(node.evidenceStatus),
    ...(incomingEdge?.sourceIds || []),
    ...evidenceSourceIds(incomingEdge?.evidenceStatus),
    ...(selection?.referenceIds || []),
  ])];
}

const VERIFY_SECTION_LABELS = {
  theory: "谱系",
  history: "历史",
  debate: "争议",
};

function SectionHeading({ section, title, verification, verifying, onVerify, readOnly = false }) {
  const audit = verification?.retrievalAudit;
  return (
    <div className="section-heading-row">
      <div>
        <h2>{title}</h2>
        {audit && <p className="section-verification-note">已用学术检索补充证据：{audit.selectedCount || verification.referenceIds?.length || 0} 篇入选 · {audit.query}</p>}
      </div>
      {!readOnly && (
        <button
          type="button"
          className="academic-verify-action"
          onClick={() => onVerify(section)}
          disabled={Boolean(verifying)}
        >
          {verifying ? "核实中…" : "学术核实"}
        </button>
      )}
    </div>
  );
}

function namespaceSectionVerification(payload, nodeId, section) {
  const references = Array.isArray(payload?.references) ? payload.references : [];
  const idMap = new Map(references.map((reference, index) => {
    const originalId = reference.id || `lit-${index + 1}`;
    return [originalId, `${nodeId}-${section}-${originalId}`];
  }));
  const mapIds = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map((id) => idMap.get(id)).filter(Boolean))];
  const mappedReferences = references.map((reference, index) => {
    const originalId = reference.id || `lit-${index + 1}`;
    return { ...reference, id: idMap.get(originalId), section, nodeId };
  });
  const items = Array.isArray(payload?.sectionPatch?.items)
    ? payload.sectionPatch.items.map((item) => ({ ...item, sourceIds: mapIds(item.sourceIds) }))
    : [];
  return {
    ...payload,
    references: mappedReferences,
    retrievalAudit: payload?.retrievalAudit ? { ...payload.retrievalAudit, referenceIds: mappedReferences.map((reference) => reference.id) } : null,
    sectionPatch: {
      ...(payload?.sectionPatch || {}),
      items,
      verificationQueries: Array.isArray(payload?.sectionPatch?.verificationQueries) ? payload.sectionPatch.verificationQueries : [],
    },
  };
}

function mergeIds(left = [], right = []) {
  return [...new Set([...(Array.isArray(left) ? left : []), ...(Array.isArray(right) ? right : [])])];
}

function mergeSectionVerification(atlas, nodeId, section, payload) {
  const node = atlas.nodes[nodeId];
  if (!node) return atlas;
  const patchByIndex = new Map((payload.sectionPatch?.items || []).map((item) => [Number(item.index), item]));
  let nextNode = { ...node };
  if (section === "theory") {
    nextNode.theoryLineage = (node.theoryLineage || []).map((item, index) => {
      const patch = patchByIndex.get(index);
      return patch ? { ...item, representativeSourceIds: mergeIds(item.representativeSourceIds, patch.sourceIds), verificationNote: patch.evidenceNote || item.verificationNote } : item;
    });
  }
  if (section === "history") {
    nextNode.timeline = (node.timeline || []).map((item, index) => {
      const patch = patchByIndex.get(index);
      return patch ? { ...item, sourceIds: mergeIds(item.sourceIds, patch.sourceIds), verificationNote: patch.evidenceNote || item.verificationNote } : item;
    });
  }
  if (section === "debate") {
    nextNode.debate = (node.debate || []).map((item, index) => {
      const patch = patchByIndex.get(index);
      return patch ? { ...item, sourceIds: mergeIds(item.sourceIds, patch.sourceIds), verificationNote: patch.evidenceNote || item.verificationNote } : item;
    });
  }
  const existingSelection = atlas.selectionByNode?.[nodeId] || {};
  const referenceIds = payload.references.map((reference) => reference.id);
  return {
    ...atlas,
    nodes: { ...atlas.nodes, [nodeId]: nextNode },
    references: { ...atlas.references, ...Object.fromEntries(payload.references.map((reference) => [reference.id, reference])) },
    selectionByNode: {
      ...atlas.selectionByNode,
      [nodeId]: {
        ...existingSelection,
        referenceIds: mergeIds(existingSelection.referenceIds, referenceIds),
        verificationQueries: mergeIds(existingSelection.verificationQueries, payload.sectionPatch?.verificationQueries),
        sectionVerification: {
          ...(existingSelection.sectionVerification || {}),
          [section]: {
            verifiedAt: new Date().toISOString(),
            retrievalAudit: payload.retrievalAudit,
            referenceIds,
            verificationQueries: payload.sectionPatch?.verificationQueries || [],
            items: payload.sectionPatch?.items || [],
          },
        },
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

function DetailPanel({ atlas, node, incomingEdge, activeTab, onTab, saved, onSave, canDelete, onDeleteNode, note, onNote, onClose, onJump, expanding, onExpand, onAddChild, onLinkNodes, verifyingSection, onVerifySection, readOnly = false }) {
  const visual = nodeVisual(node);
  const path = pathTo(atlas, node.id);
  const selection = atlas.selectionByNode?.[node.id] || atlas.selectionByNode?.[atlas.rootId] || {};
  const [childFormOpen, setChildFormOpen] = useState(false);
  const [childName, setChildName] = useState("");
  const [linkSourceId, setLinkSourceId] = useState(node.id);
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkRelation, setLinkRelation] = useState("自定义关联");
  const nodeReferenceIds = referenceIdsForNode(node, incomingEdge, selection);
  const nodeReferences = nodeReferenceIds.map((id) => atlas.references[id]).filter(Boolean);
  const retrieval = selection?.retrievalAudit;
  const sectionVerifications = Object.entries(selection?.sectionVerification || {});
  const categoryLabels = {
    "systematic-review": "系统综述",
    foundational: "奠基经典",
    "recent-authoritative": "近期权威",
    "field-leading-source": "领域核心来源",
    preprint: "arXiv 预印本",
  };

  useEffect(() => {
    setChildFormOpen(false);
    setChildName("");
    setLinkSourceId(node.id);
    setLinkTargetId("");
    setLinkRelation("自定义关联");
  }, [node.id]);

  const nodeOptions = Object.values(atlas.nodes).sort((left, right) => String(left.label || "").localeCompare(String(right.label || ""), "zh-CN"));

  return (
    <aside className="detail-panel" aria-label={`${node.label}详情`}>
      <div className="panel-topline">
        <div className="path-trail" aria-label="探索路径">
          {path.map((id, index) => (
            <span key={id}>
              {index > 0 && <span className="path-separator">经由</span>}
              <button type="button" onClick={() => onJump(id)}>{atlas.nodes[id]?.label}</button>
            </span>
          ))}
        </div>
        <button type="button" className="text-button" onClick={onClose}>收起阅读层</button>
      </div>

      <div className="panel-scroll">
        <div className="panel-heading">
          <span className="domain-pill" style={{ color: visual.color, borderColor: visual.color }}>{visual.label}</span>
          <div className="panel-heading-actions">
            {readOnly ? (
              <span className="readonly-pill">公开只读</span>
            ) : (
              <>
                <button type="button" className={`save-button ${saved ? "is-saved" : ""}`} onClick={onSave}>{saved ? "已收藏" : "收藏节点"}</button>
                {canDelete && <button type="button" className="delete-node-button" onClick={() => onDeleteNode(node.id)}>删除节点</button>}
              </>
            )}
          </div>
        </div>
        <h1>{node.label}</h1>
        <div className="node-research-meta" aria-label="节点科研定位">
          <span>{ROLE_LABELS[node.role] || "概念节点"}</span>
          <span>{SUPPORT_LABELS[node.evidenceStatus?.supportLevel] || "待核实"}证据</span>
          {incomingEdge?.edgeType && <span>{EDGE_TYPE_LABELS[incomingEdge.edgeType] || incomingEdge.relation}</span>}
        </div>

        {incomingEdge && (
          <div className="relation-context">
            <span>{atlas.nodes[incomingEdge.source]?.label}</span>
            <strong>{EDGE_TYPE_LABELS[incomingEdge.edgeType] || incomingEdge.relation}</strong>
            <span>{node.label}</span>
            <p>{incomingEdge.reason} <InlineCitations sourceIds={incomingEdge.sourceIds} references={atlas.references} provenance={node.provenance} /></p>
          </div>
        )}

        {!readOnly && !atlas.expandedIds.includes(node.id) && (
          <button className="extend-node-button" type="button" onClick={() => onExpand(node.id)} disabled={expanding}>
            {expanding ? `正在用 ${MODEL_OPTIONS[atlas.model]?.short || "DeepSeek"} 延伸…` : "从这个概念继续发散"}
          </button>
        )}

        {!readOnly && <div className={`custom-child-box ${childFormOpen ? "is-open" : ""}`}>
          <button type="button" className="custom-child-toggle" onClick={() => setChildFormOpen((current) => !current)}>{childFormOpen ? "收起节点操作" : "自己添加子节点 / 关联节点"}</button>
          {childFormOpen && (
            <div className="custom-child-content">
              <form onSubmit={(event) => {
                event.preventDefault();
                const value = childName.trim();
                if (!value) return;
                onAddChild(node.id, value);
                setChildName("");
              }}>
                <label htmlFor={`child-name-${node.id}`}>新增子节点名称</label>
                <div><input id={`child-name-${node.id}`} value={childName} maxLength="60" onChange={(event) => setChildName(event.target.value)} placeholder="输入你想加入的概念" /><button type="submit" disabled={!childName.trim()}>加入画布</button></div>
                <p>只添加名称，不自动生成事实内容；双击该节点后再由 DeepSeek 发散。</p>
              </form>
              <form className="custom-link-form" onSubmit={(event) => {
                event.preventDefault();
                onLinkNodes(linkSourceId, linkTargetId, linkRelation.trim() || "自定义关联");
              }}>
                <label>关联两个已有节点</label>
                <div className="custom-link-grid">
                  <select value={linkSourceId} onChange={(event) => setLinkSourceId(event.target.value)} aria-label="关联起点">
                    {nodeOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
                  </select>
                  <select value={linkTargetId} onChange={(event) => setLinkTargetId(event.target.value)} aria-label="关联终点">
                    <option value="">选择另一个节点</option>
                    {nodeOptions.filter((option) => option.id !== linkSourceId).map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
                  </select>
                </div>
                <div><input value={linkRelation} maxLength="24" onChange={(event) => setLinkRelation(event.target.value)} placeholder="关系名称，例如：补充/对比/关联" /><button type="submit" disabled={!linkSourceId || !linkTargetId || linkSourceId === linkTargetId}>建立关联</button></div>
                <p>只建立图谱连线，不替你生成事实性判断。</p>
              </form>
            </div>
          )}
        </div>}

        <nav className="panel-tabs" aria-label="详情章节">
          {PANEL_TABS.map(([id, label]) => (
            <button type="button" key={id} className={activeTab === id ? "is-active" : ""} onClick={() => onTab(id)}>{label}</button>
          ))}
        </nav>

        {activeTab === "overview" && (
          <section className="panel-section">
            <p className="panel-summary">{node.summary} <InlineCitations sourceIds={node.summarySourceIds} references={atlas.references} provenance={node.provenance} /></p>
            <EvidenceStatus status={node.evidenceStatus} references={atlas.references} provenance={node.provenance} />
            <ResearchUse value={node.researchUse} />
            <h2>概念边界</h2>
            <ConceptBoundary boundary={node.conceptBoundary} references={atlas.references} provenance={node.provenance} />
            <h2>形成理解的关键支点</h2>
            {node.keyPoints?.length ? (
              <ul className="key-points">{node.keyPoints.map((point, index) => <li key={`${claimText(point)}-${index}`}>{claimText(point)} <InlineCitations sourceIds={claimSourceIds(point)} references={atlas.references} provenance={node.provenance} /></li>)}</ul>
            ) : <p className="empty-section">继续延伸后，这里会形成更完整的要点。</p>}
            {!readOnly && <div className="note-box">
              <label htmlFor={`note-${node.id}`}>我的理解</label>
              <textarea id={`note-${node.id}`} value={note} onChange={(event) => onNote(event.target.value)} placeholder="用自己的话写下一句，才算真正进入你的知识疆域。" />
            </div>}
          </section>
        )}

        {activeTab === "theory" && (
          <section className="panel-section">
            <SectionHeading section="theory" title="理论谱系" verification={selection?.sectionVerification?.theory} verifying={verifyingSection === "theory"} onVerify={onVerifySection} readOnly={readOnly} />
            {node.theoryLineage?.length ? (
              <div className="theory-lineage">{node.theoryLineage.map((item, index) => (
                <article key={`${item.stage}-${index}`}>
                  <span>{item.stage}</span>
                  <h3>{item.conceptualMove}</h3>
                  {item.keyScholars?.length > 0 && <p>关键学者或传统：{item.keyScholars.join("、")}</p>}
                  {item.influence && <p>{item.influence}</p>}
                  <InlineCitations sourceIds={item.representativeSourceIds} references={atlas.references} provenance={node.provenance} />
                </article>
              ))}</div>
            ) : <p className="empty-section">继续延伸后，这里会补充理论谱系。</p>}
          </section>
        )}

        {activeTab === "history" && (
          <section className="panel-section">
            <SectionHeading section="history" title="历史脉络" verification={selection?.sectionVerification?.history} verifying={verifyingSection === "history"} onVerify={onVerifySection} readOnly={readOnly} />
            {node.timeline?.length ? (
              <ol className="timeline">{node.timeline.map((item, index) => <li key={`${item.time}-${index}`}><time>{item.time}</time><p>{item.event} <InlineCitations sourceIds={item.sourceIds} references={atlas.references} provenance={node.provenance} /></p></li>)}</ol>
            ) : <p className="empty-section">这个节点还没有展开历史层。</p>}
          </section>
        )}

        {activeTab === "debate" && (
          <section className="panel-section">
            <SectionHeading section="debate" title="争议与使用边界" verification={selection?.sectionVerification?.debate} verifying={verifyingSection === "debate"} onVerify={onVerifySection} readOnly={readOnly} />
            {node.debate?.length ? (
              <div className="debate-list">{node.debate.map((item, index) => <article key={`${item.title}-${index}`}><h3>{item.title}</h3><p>{item.body} <InlineCitations sourceIds={item.sourceIds} references={atlas.references} provenance={node.provenance} /></p></article>)}</div>
            ) : <p className="empty-section">继续延伸后，这里会补充争议与边界。</p>}
          </section>
        )}

        {activeTab === "research" && (
          <section className="panel-section">
            <h2>下一步阅读路径</h2>
            {node.nextReadingPath?.length ? (
              <ol className="reading-path">{node.nextReadingPath.map((item, index) => (
                <li key={`${item.purpose}-${index}`}>
                  <strong>{item.purpose}</strong>
                  {item.note && <p>{item.note}</p>}
                  <InlineCitations sourceIds={item.sourceIds} references={atlas.references} provenance={node.provenance} />
                </li>
              ))}</ol>
            ) : <p className="empty-section">这个节点还没有形成明确阅读路径。</p>}

            <h2>研究问题种子</h2>
            {node.researchQuestionSeeds?.length ? (
              <div className="rq-seeds">{node.researchQuestionSeeds.map((item, index) => (
                <article key={`${item.question}-${index}`}>
                  <h3>{item.question}</h3>
                  {item.derivedFromPath?.length > 0 && <p>路径：{item.derivedFromPath.join(" → ")}</p>}
                  {item.methodHint && <p>方法提示：{item.methodHint}</p>}
                  <InlineCitations sourceIds={item.sourceIds} references={atlas.references} provenance={node.provenance} />
                </article>
              ))}</div>
            ) : <p className="empty-section">继续延伸后，这里会生成可发展的研究问题。</p>}
          </section>
        )}

        {activeTab === "sources" && (
          <section className="panel-section">
            {retrieval && (
              <div className="retrieval-audit">
                <div><span>联网学术检索</span><strong>{retrieval.selectedCount || nodeReferences.length} 篇入选</strong></div>
                <p>检索词：{retrieval.query} · 候选 {retrieval.candidateCount || 0} 篇</p>
                <div className="retrieval-providers">{(retrieval.providers || []).map((provider) => <span key={provider}>{provider}</span>)}</div>
                <small>{retrieval.limitation}</small>
              </div>
            )}
            <div className="source-note">绿色表示 Crossref 书目身份已匹配；“摘要证据”可用于初步综合，“仅元数据”只能证明论文存在与主题相关。arXiv 条目始终标为预印本，不能自动视为已同行评议。</div>
            {nodeReferences.length ? (
              <ol className="reference-list">{nodeReferences.map((reference) => (
                <li key={reference.id}>
                  <div>
                    <span className={`reference-status ${reference.verified ? "is-verified" : "is-unverified"}`}>{reference.verified ? "Crossref 已核验" : "书目待复核"}</span>
                    <span className={`evidence-basis ${reference.evidenceBasis === "abstract" ? "has-abstract" : "metadata-only"}`}>{reference.evidenceBasis === "abstract" ? "摘要证据" : "仅元数据"}</span>
                    {reference.doi && <span className="reference-doi">DOI</span>}
                  </div>
                  {reference.categories?.length > 0 && <div className="reference-categories">{reference.categories.map((category) => <span key={category}>{categoryLabels[category] || category}</span>)}</div>}
                  <p>{reference.apa}</p>
                  {Number.isFinite(reference.citationCount) && <small className="citation-signal">引文信号 {reference.citationCount.toLocaleString("zh-CN")} · 数据源 {reference.sourceIndex || reference.verificationProvider}</small>}
                  {(reference.url || reference.doi) && <a href={reference.url || `https://doi.org/${reference.doi}`} target="_blank" rel="noreferrer">查看来源</a>}
                </li>
              ))}</ol>
            ) : <p className="empty-section">这个节点尚无可核验来源；其事实性内容应视为待核实。</p>}
            {selection?.verificationQueries?.length > 0 && <div className="verification-queries"><h2>继续核实</h2><ul>{selection.verificationQueries.map((query) => <li key={query}>{query}</li>)}</ul></div>}
          </section>
        )}
      </div>
    </aside>
  );
}

function SelectionRationale({ atlas, nodeId, onClose }) {
  const selection = atlas.selectionByNode?.[nodeId] || atlas.selectionByNode?.[atlas.rootId] || {};
  const node = atlas.nodes[nodeId] || atlas.nodes[atlas.rootId];
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="rationale-modal" role="dialog" aria-modal="true" aria-labelledby="rationale-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <span className="eyebrow">概念延伸算法 · {MODEL_OPTIONS[selection?.model]?.short || "DeepSeek"}</span>
            <h2 id="rationale-title">为什么“{node.label}”先延伸到这些概念</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>关闭</button>
        </div>
        <p className="rationale-intro">先从联网文献中建立候选范围，再按资深教育研究者常用的理论、构念、证据与情境视角组织节点。每个维度保留足够的研究入口，但不为凑数纳入证据薄弱的联想。</p>
        <div className="formula-row"><span>理论中心性 20%</span><span>文献证据 20%</span><span>研究可操作性 18%</span><span>解释增益 16%</span><span>教育情境 14%</span><span>桥梁与新颖 12%</span></div>
        <div className="candidate-grid">
          <div>
            <h3>本轮保留</h3>
            <div className="candidate-list">
              {(selection?.selected || []).map((candidate) => (
                <article key={candidate.name}>
                  <div className="candidate-title"><strong>{candidate.name}</strong><span>{ROLE_LABELS[candidate.role] || candidate.role} · {EDGE_TYPE_LABELS[candidate.edgeType] || candidate.relation} · 重要度 {candidate.importance || Math.max(1, Math.round(candidate.score / 20))}/5</span><b>{candidate.relationStrength || candidate.score}</b></div>
                  <div className="score-track"><i style={{ width: `${candidate.score}%` }} /></div>
                  {candidate.evidenceStatus && <small className="candidate-evidence">证据：{SUPPORT_LABELS[candidate.evidenceStatus.supportLevel] || "待核实"} · {BASIS_LABELS[candidate.evidenceStatus.basis] || "来源待核实"}</small>}
                  <p>{candidate.reason} <InlineCitations sourceIds={candidate.sourceIds} references={atlas.references} /></p>
                </article>
              ))}
            </div>
          </div>
          <div className="pruned-column">
            <h3>暂缓展开</h3>
            {(selection?.deferred || []).map((candidate) => <article key={candidate.name}><div><strong>{candidate.name}</strong><span>{candidate.score}</span></div><p>{candidate.reason}</p></article>)}
            <div className="penalty-box"><strong>扣分项</strong><p>重复、概念距离过远、歧义过大、证据薄弱，以及当前画布已经过载。</p></div>
          </div>
        </div>
      </section>
    </div>
  );
}

function AtlasLibrary({ atlases, activeId, onOpen, onDelete, onClose }) {
  return (
    <div className="library-backdrop" role="presentation" onMouseDown={onClose}>
      <aside className="atlas-library" role="dialog" aria-modal="true" aria-labelledby="library-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="library-heading">
          <div><span className="eyebrow">持续生长的收藏</span><h2 id="library-title">我的图谱</h2></div>
          <button type="button" className="text-button" onClick={onClose}>关闭</button>
        </div>
        {atlases.length ? (
          <div className="atlas-list">
            {atlases.map((atlas) => (
              <article className={atlas.id === activeId ? "is-current" : ""} key={atlas.id}>
                <button type="button" className="atlas-card-main" onClick={() => onOpen(atlas.id)}>
                  <span className="atlas-card-domain">{atlas.domainLabel}</span>
                  <strong>{atlas.title}</strong>
                  <small>{MODEL_OPTIONS[atlas.model]?.short || atlas.model} · {Object.keys(atlas.nodes).length} 个节点 · {new Date(atlas.updatedAt).toLocaleDateString("zh-CN")}</small>
                </button>
                <button type="button" className="delete-atlas-button" onClick={() => onDelete(atlas.id)}>删除</button>
              </article>
            ))}
          </div>
        ) : (
          <div className="library-empty"><strong>这里还没有图谱</strong><p>生成图谱后点击“保存图谱”，它才会进入这里。</p></div>
        )}
      </aside>
    </div>
  );
}

function UnsavedDraftDialog({ atlas, onSave, onDiscard, onCancel }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onCancel}>
      <section className="unsaved-dialog" role="dialog" aria-modal="true" aria-labelledby="unsaved-title" onMouseDown={(event) => event.stopPropagation()}>
        <span className="eyebrow">未保存的图谱</span>
        <h2 id="unsaved-title">先处理“{atlas.title}”再开始新图谱</h2>
        <p>这张图目前只是本地草稿，还没有进入“我的图谱”。</p>
        <div><button type="button" className="save-draft-primary" onClick={onSave}>保存并继续</button><button type="button" onClick={onDiscard}>不保存，继续</button><button type="button" onClick={onCancel}>取消</button></div>
      </section>
    </div>
  );
}

function AuthDialog({ mode, onMode, onSubmit, onClose, loading }) {
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const isRegister = mode === "register";
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2 id="auth-title">{isRegister ? "创建账号" : "登录账号"}</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>关闭</button>
        </div>
        <form onSubmit={(event) => {
          event.preventDefault();
          onSubmit(form);
        }}>
          {isRegister && (
            <label>
              昵称
              <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="可选" autoComplete="name" />
            </label>
          )}
          <label>
            邮箱
            <input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="you@example.com" autoComplete="email" required />
          </label>
          <label>
            密码
            <input type="password" value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} placeholder="至少 8 位" autoComplete={isRegister ? "new-password" : "current-password"} required minLength="8" />
          </label>
          <button type="submit" className="auth-primary" disabled={loading}>{loading ? "处理中…" : isRegister ? "注册并登录" : "登录"}</button>
        </form>
        <button type="button" className="auth-switch" onClick={() => onMode(isRegister ? "login" : "register")}>
          {isRegister ? "已有账号？去登录" : "没有账号？创建一个"}
        </button>
      </section>
    </div>
  );
}

function formatAdminDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function quotaDraftFromUser(user = {}) {
  const quotas = user.quotas || {};
  return {
    aiDisabled: Boolean(quotas.aiDisabled),
    maxAtlases: quotas.maxAtlases === null || quotas.maxAtlases === undefined ? "" : String(quotas.maxAtlases),
    maxExpandedChildren: quotas.maxExpandedChildren === null || quotas.maxExpandedChildren === undefined ? "" : String(quotas.maxExpandedChildren),
  };
}

function AdminPanel({ currentUser, onCurrentUser, onToast, onClose }) {
  const [users, setUsers] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");

  const loadUsers = async () => {
    setLoading(true);
    try {
      const payload = await apiJson("/api/admin/users", { method: "GET" });
      const loadedUsers = payload.users || [];
      setUsers(loadedUsers);
      setDrafts(Object.fromEntries(loadedUsers.map((user) => [user.id, quotaDraftFromUser(user)])));
    } catch (error) {
      onToast(error.message || "管理员数据加载失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const updateDraft = (userId, key, value) => {
    setDrafts((current) => ({
      ...current,
      [userId]: {
        ...quotaDraftFromUser(users.find((user) => user.id === userId)),
        ...(current[userId] || {}),
        [key]: value,
      },
    }));
  };

  const saveUser = async (userId) => {
    const draft = drafts[userId] || {};
    const numberOrNull = (value) => value === "" || value === null || value === undefined ? null : Math.max(0, Math.floor(Number(value) || 0));
    setSavingId(userId);
    try {
      const payload = await apiJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          quotas: {
            aiDisabled: Boolean(draft.aiDisabled),
            maxAtlases: numberOrNull(draft.maxAtlases),
            maxExpandedChildren: numberOrNull(draft.maxExpandedChildren),
          },
        }),
      });
      setUsers((current) => current.map((user) => user.id === userId ? payload.user : user));
      setDrafts((current) => ({ ...current, [userId]: quotaDraftFromUser(payload.user) }));
      if (payload.user?.id === currentUser?.id) onCurrentUser(payload.user);
      onToast("账号权限已更新");
    } catch (error) {
      onToast(error.message || "权限更新失败");
    } finally {
      setSavingId("");
    }
  };

  const deleteUser = async (user) => {
    if (!window.confirm(`删除账号 ${user.email}？该账号的会话、图谱和分享快照都会被删除。`)) return;
    setSavingId(user.id);
    try {
      await apiJson(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: "DELETE" });
      setUsers((current) => current.filter((item) => item.id !== user.id));
      setDrafts((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== user.id)));
      onToast("账号已删除");
    } catch (error) {
      onToast(error.message || "账号删除失败");
    } finally {
      setSavingId("");
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="admin-panel" role="dialog" aria-modal="true" aria-labelledby="admin-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <span className="eyebrow">管理员</span>
            <h2 id="admin-title">账号与额度</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>关闭</button>
        </div>

        <div className="admin-summary">
          <span>{users.length} 个账号</span>
          <span>{users.reduce((sum, user) => sum + (Number(user.usage?.totalTokens) || 0), 0).toLocaleString()} tokens</span>
          <button type="button" onClick={loadUsers} disabled={loading}>刷新</button>
        </div>

        {loading ? (
          <div className="admin-empty">正在读取账号列表…</div>
        ) : users.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>账号</th>
                  <th>注册时间</th>
                  <th>Token 使用量</th>
                  <th>图谱</th>
                  <th>AI</th>
                  <th>生成图谱上限</th>
                  <th>AI 子节点上限</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const draft = drafts[user.id] || quotaDraftFromUser(user);
                  const usage = user.usage || {};
                  const isSelf = user.id === currentUser?.id;
                  return (
                    <tr key={user.id}>
                      <td>
                        <strong>{user.email}</strong>
                        <small>{user.isAdmin ? "管理员" : user.name || "用户"} · 活跃会话 {user.activeSessionCount || 0}</small>
                      </td>
                      <td>{formatAdminDate(user.createdAt)}</td>
                      <td>
                        <strong>{(Number(usage.totalTokens) || 0).toLocaleString()}</strong>
                        <small>{Number(usage.aiRequests) || 0} 次 · 输入 {(Number(usage.promptTokens) || 0).toLocaleString()} / 输出 {(Number(usage.completionTokens) || 0).toLocaleString()}</small>
                      </td>
                      <td>
                        <strong>{user.savedAtlasCount || 0}</strong>
                        <small>分享 {user.shareCount || 0} · 已生成 {Number(usage.conceptsGenerated) || 0}</small>
                      </td>
                      <td>
                        <label className="admin-check">
                          <input type="checkbox" checked={draft.aiDisabled} disabled={user.isAdmin} onChange={(event) => updateDraft(user.id, "aiDisabled", event.target.checked)} />
                          <span>{draft.aiDisabled ? "已禁用" : user.isAdmin ? "管理员不限" : "可用"}</span>
                        </label>
                      </td>
                      <td>
                        <input className="admin-limit-input" type="number" min="0" placeholder="无限" value={draft.maxAtlases} disabled={user.isAdmin} onChange={(event) => updateDraft(user.id, "maxAtlases", event.target.value)} />
                        <small>已用 {Number(usage.conceptsGenerated) || 0}</small>
                      </td>
                      <td>
                        <input className="admin-limit-input" type="number" min="0" placeholder="无限" value={draft.maxExpandedChildren} disabled={user.isAdmin} onChange={(event) => updateDraft(user.id, "maxExpandedChildren", event.target.value)} />
                        <small>已用 {Number(usage.expandedChildNodes) || 0}</small>
                      </td>
                      <td>
                        <div className="admin-actions">
                          <button type="button" onClick={() => saveUser(user.id)} disabled={savingId === user.id || user.isAdmin}>{savingId === user.id ? "保存中" : "保存"}</button>
                          <button type="button" className="danger" onClick={() => deleteUser(user)} disabled={savingId === user.id || isSelf}>删除</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty">还没有注册账号。</div>
        )}
      </section>
    </div>
  );
}

function AboutDialog({ onClose }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="about-dialog" role="dialog" aria-modal="true" aria-labelledby="about-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <span className="eyebrow">关于知识星图</span>
            <h2 id="about-title">把概念变成可以探索的星图</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>关闭</button>
        </div>

        <div className="about-copy">
          <p>这个页面由楸宁制作。它试着把“查一个概念”变成一张可以展开、阅读、保存和分享的知识地图。</p>
          <p>目前核心提示词主要覆盖教育学与教育研究场景，会更关注理论谱系、概念边界、证据与方法、教育情境和实践应用。其他领域也能用，但结果会带有教育研究者的思考方式。</p>
        </div>

        <div className="about-card-grid">
          <article>
            <span>功能建议</span>
            <p>如果你想要某个功能、某类图谱视角，或希望它更贴合你的学科，可以直接提给我。</p>
          </article>
          <article>
            <span>模型建议</span>
            <p>日常探索尽量用 Flash。除非概念特别复杂、跨学科层次很多，才用 Pro；Pro 又慢又贵😂。</p>
          </article>
        </div>

        <footer className="about-footer">地瓜楸宁 copyright 2026</footer>
      </section>
    </div>
  );
}

export function App() {
  const [shareId, setShareId] = useState(() => shareIdFromLocation());
  const [shareLoading, setShareLoading] = useState(Boolean(shareIdFromLocation()));
  const [shareError, setShareError] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [shareSaving, setShareSaving] = useState(false);
  const [atlases, setAtlases] = useState([]);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authLoading, setAuthLoading] = useState(false);
  const [activeAtlasId, setActiveAtlasId] = useState(null);
  const [mode, setMode] = useState("understand");
  const [selectedId, setSelectedId] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [rationaleOpen, setRationaleOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [modelStatus, setModelStatus] = useState(null);
  const [selectedModel, setSelectedModel] = useState(() => readStored("atlas-preferred-model", "deepseek-v4-flash"));
  const academicMode = false;
  const [modelLoading, setModelLoading] = useState(false);
  const [expandingNodeId, setExpandingNodeId] = useState(null);
  const [verifyingSection, setVerifyingSection] = useState(null);
  const [pendingSearch, setPendingSearch] = useState(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [draggingNodeId, setDraggingNodeId] = useState(null);
  const [layoutPositions, setLayoutPositions] = useState({});
  const [layoutPending, setLayoutPending] = useState(false);
  const [layoutNonce, setLayoutNonce] = useState(0);
  const [actionRailOpen, setActionRailOpen] = useState(false);
  const [panelWidth, setPanelWidth] = useState(() => readStored("atlas-panel-width", 520));
  const dragRef = useRef(null);
  const nodeDragRef = useRef(null);
  const panelResizeRef = useRef(null);
  const suppressNodeClickRef = useRef(null);
  const dynamicLayoutStopRef = useRef(null);

  const activeAtlas = useMemo(() => atlases.find((atlas) => atlas.id === activeAtlasId) || null, [atlases, activeAtlasId]);
  const savedAtlases = useMemo(() => atlases.filter((atlas) => atlas.saved), [atlases]);
  const unsavedDraft = useMemo(() => atlases.find((atlas) => !atlas.saved) || null, [atlases]);
  const readOnlyShare = Boolean(shareId);

  const promptLoginForAi = () => {
    setAuthMode("login");
    setAuthOpen(true);
    setToast("请先登录后再使用 AI 生成功能");
  };

  const currentUserCanUseAi = (action = "generation") => {
    if (!currentUser) {
      promptLoginForAi();
      return false;
    }
    if (currentUser.isAdmin) return true;
    const quotas = currentUser.quotas || {};
    const usage = currentUser.usage || {};
    if (quotas.aiDisabled) {
      setToast("这个账号的 AI 功能已被管理员禁用");
      return false;
    }
    if (action === "generation" && quotas.maxAtlases !== null && quotas.maxAtlases !== undefined && Number(usage.conceptsGenerated || 0) >= Number(quotas.maxAtlases)) {
      setToast("图谱生成额度已用完");
      return false;
    }
    if (action !== "verification" && quotas.maxExpandedChildren !== null && quotas.maxExpandedChildren !== undefined && Number(usage.expandedChildNodes || 0) >= Number(quotas.maxExpandedChildren)) {
      setToast("AI 子节点额度已用完");
      return false;
    }
    return true;
  };

  const loadAccountAtlases = async (localCarry = []) => {
    const payload = await apiJson("/api/atlases");
    const remoteAtlases = (payload.atlases || []).map(sanitizeAtlasGraph);
    const merged = [
      ...localCarry.filter((local) => !remoteAtlases.some((remote) => remote.id === local.id)),
      ...remoteAtlases,
    ];
    setAtlases(merged);
    return merged;
  };

  useEffect(() => {
    if (!shareId) return undefined;
    let cancelled = false;
    setShareLoading(true);
    setShareError("");
    apiJson(`/api/shares/${encodeURIComponent(shareId)}`, { method: "GET", headers: {} })
      .then(({ share }) => {
        if (cancelled) return;
        const atlas = sanitizeAtlasGraph({ ...share.atlas, saved: false, readonly: true, syncStatus: "public-share" });
        setAtlases([atlas]);
        setActiveAtlasId(atlas.id);
        setSelectedId(atlas.rootId);
        setMode("understand");
        setView({ x: 0, y: 0, scale: 1 });
        setPanelOpen(true);
        setActiveTab("overview");
        setShareUrl(share.url || window.location.href);
      })
      .catch((error) => {
        if (!cancelled) setShareError(error.message || "分享链接加载失败");
      })
      .finally(() => {
        if (!cancelled) {
          setShareLoading(false);
          setAuthReady(true);
        }
      });
    return () => { cancelled = true; };
  }, [shareId]);

  useEffect(() => {
    if (shareId) {
      setAuthReady(true);
      return undefined;
    }
    let cancelled = false;
    apiJson("/api/auth/me", { method: "GET", headers: {} })
      .then(async ({ user }) => {
        if (cancelled) return;
        setCurrentUser(user || null);
        if (user) {
          await loadAccountAtlases();
        } else {
          const guestAtlases = readStored("atlas-guest-v5", null) || migrateStoredAtlases();
          setAtlases(guestAtlases.map(sanitizeAtlasGraph));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCurrentUser(null);
          setAtlases([]);
        }
      })
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => { cancelled = true; };
  }, [shareId]);

  useEffect(() => {
    if (!authReady || currentUser || readOnlyShare) return;
    window.localStorage.setItem("atlas-guest-v5", JSON.stringify(atlases));
  }, [atlases, authReady, currentUser, readOnlyShare]);

  useEffect(() => {
    if (!authReady || !currentUser || readOnlyShare) return undefined;
    const timer = window.setTimeout(() => {
      atlases.filter((atlas) => atlas.saved).forEach((atlas) => {
        const needsLocalConfirmation = atlas.syncStatus === "local-pending-login" || atlas.ownerId !== currentUser.id;
        apiJson(`/api/atlases/${encodeURIComponent(atlas.id)}`, {
          method: "PUT",
          body: JSON.stringify({ atlas }),
        })
          .then(({ atlas: savedAtlas }) => {
            if (!needsLocalConfirmation || !savedAtlas) return;
            setAtlases((current) => current.map((item) => item.id === atlas.id ? sanitizeAtlasGraph(savedAtlas) : item));
          })
          .catch((error) => setToast(error.message));
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [atlases, authReady, currentUser, readOnlyShare]);

  useEffect(() => window.localStorage.setItem("atlas-preferred-model", JSON.stringify(selectedModel)), [selectedModel]);
  useEffect(() => window.localStorage.setItem("atlas-panel-width", JSON.stringify(panelWidth)), [panelWidth]);

  useEffect(() => {
    fetch(apiUrl("/api/model-status"))
      .then((response) => response.json())
      .then(setModelStatus)
      .catch(() => setModelStatus({ configured: false }));
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => () => document.body.classList.remove("is-resizing-panel"), []);

  useEffect(() => {
    if (!activeAtlas) {
      setSelectedId(null);
      setPanelOpen(false);
      setRationaleOpen(false);
    }
  }, [activeAtlas]);

  const updateAtlas = (atlasId, updater) => {
    setAtlases((current) => current.map((atlas) => atlas.id === atlasId ? updater(atlas) : atlas));
  };

  const openAtlas = (atlasId) => {
    const atlas = atlases.find((item) => item.id === atlasId);
    if (!atlas) return;
    setActiveAtlasId(atlasId);
    setSelectedId(atlas.rootId);
    setMode("understand");
    setView({ x: 0, y: 0, scale: 1 });
    setPanelOpen(true);
    setActiveTab("overview");
    setLibraryOpen(false);
    setActionRailOpen(false);
  };

  const collapseAtlas = () => {
    if (shareId) {
      window.history.pushState({}, "", appHomeUrl());
      setShareId(null);
      setShareUrl("");
      setShareError("");
      setShareLoading(false);
    }
    setActiveAtlasId(null);
    setSelectedId(null);
    setPanelOpen(false);
    setView({ x: 0, y: 0, scale: 1 });
    setActionRailOpen(false);
  };

  const deleteAtlas = (atlasId) => {
    if (readOnlyShare) return;
    setAtlases((current) => current.filter((atlas) => atlas.id !== atlasId));
    if (currentUser) {
      apiJson(`/api/atlases/${encodeURIComponent(atlasId)}`, { method: "DELETE" }).catch((error) => setToast(error.message));
    }
    if (activeAtlasId === atlasId) collapseAtlas();
    setToast("图谱已删除");
  };

  const saveAtlas = (atlasId = activeAtlasId, showToast = true) => {
    if (readOnlyShare) return;
    if (!atlasId) return;
    if (!currentUser) {
      updateAtlas(atlasId, (atlas) => ({
        ...atlas,
        saved: true,
        syncStatus: "local-pending-login",
        savedAt: atlas.savedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      setAuthMode("login");
      setAuthOpen(true);
      setToast("请先登录，图谱才会保存到你的账号");
      return;
    }
    updateAtlas(atlasId, (atlas) => ({
      ...atlas,
      saved: true,
      syncStatus: "account-saved",
      ownerId: currentUser.id,
      savedAt: atlas.savedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    if (showToast) setToast("图谱已保存到“我的图谱”");
  };

  const shareAtlas = async () => {
    if (!activeAtlas || readOnlyShare || shareSaving) return;
    if (!currentUser) {
      setAuthMode("login");
      setAuthOpen(true);
      setToast("登录后才能生成公开分享链接");
      return;
    }
    setShareSaving(true);
    try {
      const payload = await apiJson("/api/shares", {
        method: "POST",
        body: JSON.stringify({ atlas: activeAtlas }),
      });
      const url = payload.share?.url;
      if (!url) throw new Error("分享链接生成失败");
      setShareUrl(url);
      let copied = false;
      try {
        await navigator.clipboard?.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
      setToast(copied ? "分享链接已复制；获得链接的人只能查看，不能生成或编辑" : "分享链接已生成，可在操作面板中复制");
    } catch (error) {
      setToast(error.message || "分享链接生成失败");
    } finally {
      setShareSaving(false);
    }
  };

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setToast("分享链接已复制");
    } catch {
      setToast("浏览器未允许自动复制，请手动复制链接");
    }
  };

  const openLibrary = () => {
    if (readOnlyShare) return;
    if (!currentUser) {
      setAuthMode("login");
      setAuthOpen(true);
      setToast("登录后才能查看账号中的“我的图谱”");
      return;
    }
    setLibraryOpen(true);
  };

  const submitAuth = async (form) => {
    if (readOnlyShare) return;
    setAuthLoading(true);
    try {
      const localCarry = atlases;
      const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload = await apiJson(endpoint, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setCurrentUser(payload.user);
      await loadAccountAtlases(localCarry);
      setAuthOpen(false);
      setToast(authMode === "register" ? "账号已创建，图谱已进入账号空间" : "已登录，图谱已切换到你的账号空间");
    } catch (error) {
      setToast(error.message);
    } finally {
      setAuthLoading(false);
      setAuthReady(true);
    }
  };

  const logout = async () => {
    if (readOnlyShare) return;
    try {
      await apiJson("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } catch {
      // 即使服务端退出失败，也清理当前前端视图，避免同机用户继续看到上一账号数据。
    }
    setCurrentUser(null);
    setAtlases([]);
    setLibraryOpen(false);
    setAdminOpen(false);
    collapseAtlas();
    setToast("已退出，账号图谱已从当前页面清空");
  };

  const runConceptRequest = async (concept, model, _useAcademicMode = false, expansion = false, expansionContext = null) => {
    const response = await fetch(apiUrl("/api/concepts"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ concept, lens: "balanced", model, academicMode: false, expansion, expansionContext }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.setup || payload.error || "DeepSeek 请求失败");
    if (payload.account) setCurrentUser(payload.account);
    return payload;
  };

  const generateAtlas = async (concept) => {
    if (readOnlyShare) return;
    if (!currentUserCanUseAi("generation")) return;
    setModelLoading(true);
    try {
      const payload = await runConceptRequest(concept, selectedModel, false, false);
      const atlas = createAtlas(payload, concept, selectedModel);
      setAtlases((current) => [atlas, ...current.filter((item) => item.saved)]);
      setActiveAtlasId(atlas.id);
      setSelectedId(atlas.rootId);
      setPanelOpen(true);
      setActiveTab("overview");
      setMode("understand");
      setView({ x: 0, y: 0, scale: 1 });
      setSearch("");
      setToast(`“${atlas.title}”图谱已生成；确认需要后再保存`);
    } catch (error) {
      setToast(error.message);
    } finally {
      setModelLoading(false);
    }
  };

  const submitSearch = (event) => {
    event.preventDefault();
    if (readOnlyShare) return;
    const concept = search.trim();
    if (!concept || modelLoading) return;

    const existing = atlases.find((atlas) => atlas.model === selectedModel && [atlas.query, atlas.title].some((value) => normalizeLabel(value) === normalizeLabel(concept)));
    if (existing) {
      openAtlas(existing.id);
      setSearch("");
      setToast(existing.saved ? "已打开过往图谱" : "已继续未保存草稿");
      return;
    }
    if (unsavedDraft) {
      setPendingSearch(concept);
      return;
    }
    generateAtlas(concept);
  };

  const expandNode = async (id) => {
    if (readOnlyShare) {
      setToast("公开分享为只读快照，不能继续发散");
      return;
    }
    if (!currentUserCanUseAi("expansion")) return;
    if (!activeAtlas || expandingNodeId) return;
    const node = activeAtlas.nodes[id];
    if (!node) return;
    if (activeAtlas.expandedIds.includes(id) && node.children.length) return;

    setExpandingNodeId(id);
    try {
      const expansionContext = buildExpansionContext(activeAtlas, id);
      const payload = await runConceptRequest(node.label, selectedModel, false, true, expansionContext);
      updateAtlas(activeAtlas.id, (atlas) => mergeExpansion(atlas, id, payload, selectedModel));
      const rootLabel = activeAtlas.nodes[activeAtlas.rootId]?.label || activeAtlas.title;
      setToast(`沿“${rootLabel}”的路径延伸了“${node.label}”`);
    } catch (error) {
      setToast(error.message);
    } finally {
      setExpandingNodeId(null);
    }
  };

  const verifyNodeSection = async (nodeId, section) => {
    if (readOnlyShare) {
      setToast("公开分享为只读快照，不能发起学术核实");
      return;
    }
    if (!currentUserCanUseAi("verification")) return;
    if (!activeAtlas || verifyingSection) return;
    const node = activeAtlas.nodes[nodeId];
    if (!node || !["theory", "history", "debate"].includes(section)) return;
    setVerifyingSection(section);
    try {
      const rootNode = activeAtlas.nodes[activeAtlas.rootId];
      const response = await fetch(apiUrl("/api/verify-section"), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section,
          model: selectedModel,
          rootConcept: { label: rootNode?.label || activeAtlas.title, domainLabel: activeAtlas.domainLabel, summary: rootNode?.summary || "" },
          node: {
            label: node.label,
            domainLabel: node.domainLabel,
            summary: node.summary,
            theoryLineage: node.theoryLineage || [],
            timeline: node.timeline || [],
            debate: node.debate || [],
          },
        }),
      });
      const rawPayload = await response.json();
      if (!response.ok) throw new Error(rawPayload.setup || rawPayload.error || "学术核实失败");
      if (rawPayload.account) setCurrentUser(rawPayload.account);
      const payload = namespaceSectionVerification(rawPayload, nodeId, section);
      updateAtlas(activeAtlas.id, (atlas) => mergeSectionVerification(atlas, nodeId, section, payload));
      setToast(`${VERIFY_SECTION_LABELS[section]}已补充 ${payload.references.length} 篇学术来源`);
    } catch (error) {
      setToast(error.message);
    } finally {
      setVerifyingSection(null);
    }
  };

  const activateNode = (id, allowExpansion = false) => {
    if (!activeAtlas?.nodes[id]) return;
    if (!readOnlyShare) {
      updateAtlas(activeAtlas.id, (atlas) => ({
        ...atlas,
        visits: { ...atlas.visits, [id]: (atlas.visits[id] || 0) + 1 },
        updatedAt: new Date().toISOString(),
      }));
    }
    setSelectedId(id);
    setActiveTab("overview");
    setPanelOpen(true);
    if (!readOnlyShare && allowExpansion && !activeAtlas.expandedIds.includes(id)) expandNode(id);
  };

  const activateNodeAfterPointer = (id) => {
    if (suppressNodeClickRef.current === id) {
      suppressNodeClickRef.current = null;
      return;
    }
    activateNode(id, false);
  };

  const selectedNode = activeAtlas?.nodes[selectedId] || (activeAtlas ? activeAtlas.nodes[activeAtlas.rootId] : null);
  const incomingEdge = selectedNode ? parentEdgeFor(activeAtlas, selectedNode.id) : null;
  const currentFocus = null;

  const visibleIds = useMemo(() => {
    if (!activeAtlas) return [];
    if (mode === "personal") return Object.keys(activeAtlas.nodes);
    const visible = new Set([activeAtlas.rootId]);
    activeAtlas.expandedIds.forEach((id) => {
      visible.add(id);
      activeAtlas.nodes[id]?.children.forEach((child) => visible.add(child));
    });
    activeAtlas.savedIds.forEach((id) => visible.add(id));
    let changed = true;
    while (changed) {
      changed = false;
      activeAtlas.edges.filter((edge) => edge.userLinked).forEach((edge) => {
        if ((visible.has(edge.source) || visible.has(edge.target)) && (!visible.has(edge.source) || !visible.has(edge.target))) {
          visible.add(edge.source);
          visible.add(edge.target);
          changed = true;
        }
      });
    }
    return [...visible].filter((id) => activeAtlas.nodes[id]);
  }, [activeAtlas, mode]);

  const visibleEdges = useMemo(() => activeAtlas ? activeAtlas.edges.filter((edge) => visibleIds.includes(edge.source) && visibleIds.includes(edge.target)) : [], [activeAtlas, visibleIds]);

  const focusNeighborhood = useMemo(() => {
    if (!activeAtlas || !selectedNode) {
      return { ids: new Set(), edgeKeys: new Set(), branches: new Set() };
    }
    const ids = new Set([selectedNode.id]);
    const edgeKeys = new Set();
    (selectedNode.children || []).forEach((childId) => {
      if (!activeAtlas.nodes[childId]) return;
      ids.add(childId);
      edgeKeys.add(`${selectedNode.id}>${childId}`);
    });
    const branchesInFocus = new Set([...ids].map((id) => activeAtlas.nodes[id]?.branch).filter((branch) => branch && branch !== "root"));
    return { ids, edgeKeys, branches: branchesInFocus };
  }, [activeAtlas, selectedNode]);

  const layoutSignature = useMemo(() => {
    if (!activeAtlas) return "empty";
    const nodes = visibleIds.slice().sort().join("|");
    const edges = visibleEdges.map((edge) => `${edge.source}>${edge.target}`).sort().join("|");
    return `${activeAtlas.id}:${mode}:${nodes}:${edges}:${layoutNonce}`;
  }, [activeAtlas?.id, mode, visibleIds, visibleEdges, layoutNonce]);

  useEffect(() => {
    let cancelled = false;
    let stopDynamicLayout = null;
    dynamicLayoutStopRef.current?.();
    dynamicLayoutStopRef.current = null;

    if (!activeAtlas || visibleIds.length < 2) {
      setLayoutPositions({});
      setLayoutPending(false);
      return undefined;
    }

    setLayoutPending(true);
    layoutKnowledgeGraph({ atlas: activeAtlas, visibleIds, visibleEdges, mode })
      .then((positions) => {
        if (cancelled) return;
        setLayoutPositions(positions);
        stopDynamicLayout = runDynamicKnowledgeLayout({
          atlas: activeAtlas,
          visibleIds,
          visibleEdges,
          mode,
          initialPositions: positions,
          onTick: (nextPositions) => {
            if (!cancelled) setLayoutPositions(nextPositions);
          },
          onDone: () => {
            if (!cancelled) setLayoutPending(false);
          },
          maxFrames: visibleIds.length > 42 ? 260 : 210,
        });
        dynamicLayoutStopRef.current = stopDynamicLayout;
      })
      .catch(() => {
        if (!cancelled) setLayoutPositions({});
      })
      .finally(() => {
        if (!cancelled && !stopDynamicLayout) setLayoutPending(false);
      });

    return () => {
      cancelled = true;
      stopDynamicLayout?.();
      if (dynamicLayoutStopRef.current === stopDynamicLayout) dynamicLayoutStopRef.current = null;
    };
  }, [layoutSignature]);

  const positionFor = (id) => activeAtlas?.nodePositions?.[mode]?.[id] || layoutPositions[id] || activeAtlas?.nodes[id]?.positions?.[mode] || ROOT_POSITION;

  const toggleSaved = () => {
    if (readOnlyShare) return;
    if (!activeAtlas || !selectedNode) return;
    updateAtlas(activeAtlas.id, (atlas) => ({
      ...atlas,
      savedIds: atlas.savedIds.includes(selectedNode.id) ? atlas.savedIds.filter((id) => id !== selectedNode.id) : [...atlas.savedIds, selectedNode.id],
      updatedAt: new Date().toISOString(),
    }));
  };

  const updateNote = (value) => {
    if (readOnlyShare) return;
    if (!activeAtlas || !selectedNode) return;
    updateAtlas(activeAtlas.id, (atlas) => ({ ...atlas, notes: { ...atlas.notes, [selectedNode.id]: value }, updatedAt: new Date().toISOString() }));
  };

  const addCustomChild = (parentId, name) => {
    if (readOnlyShare) return;
    if (!activeAtlas) return;
    const normalized = normalizeLabel(name);
    const duplicate = Object.values(activeAtlas.nodes).find((node) => normalizeLabel(node.label) === normalized);
    if (duplicate) {
      setSelectedId(duplicate.id);
      setPanelOpen(true);
      setToast("图谱中已有同名节点，已为你定位");
      return;
    }
    const parent = activeAtlas.nodes[parentId];
    if (!parent) return;
    const childId = makeId("custom-node");
    const branch = parent.branch === "root" ? "mechanism" : parent.branch;
    const child = {
      id: childId,
      label: name.trim(),
      domainLabel: parent.domainLabel,
      branch,
      color: branches[branch]?.color,
      role: "construct",
      edgeType: "extends",
      evidenceStatus: normalizeEvidenceStatus({ supportLevel: "insufficient", basis: "model_inference", caveat: "用户手动添加，尚未经过文献检索和来源核验。" }),
      researchUse: normalizeResearchUse({ whyItMatters: "这是用户主动认为值得纳入当前图谱的概念。", possibleUse: "点击展开后，可检验它是否真正属于当前理论路径。", nextReadingPriority: "medium" }),
      conceptBoundary: { includes: [], excludes: [], confusableWith: [] },
      summary: "这是你手动加入的概念名称，尚未生成事实性说明。点击该节点后，可由 DeepSeek 继续延伸并补充可核验来源。",
      summarySourceIds: [],
      keyPoints: [{ text: "该节点由用户添加，目前不包含未经核实的理论或文献陈述。", sourceIds: [] }],
      timeline: [],
      debate: [],
      theoryLineage: [],
      nextReadingPath: [],
      researchQuestionSeeds: [],
      provenance: "user",
      children: [],
      positions: makeManualPositions(parent, parent.children.length),
    };
    updateAtlas(activeAtlas.id, (atlas) => ({
      ...atlas,
      nodes: {
        ...atlas.nodes,
        [parentId]: { ...atlas.nodes[parentId], children: [...new Set([...atlas.nodes[parentId].children, childId])] },
        [childId]: child,
      },
      edges: [...atlas.edges, { source: parentId, target: childId, relation: "自定义关联", edgeType: "extends", reason: "由用户手动加入当前图谱。", sourceIds: [], evidenceStatus: normalizeEvidenceStatus({ supportLevel: "insufficient", basis: "model_inference", caveat: "用户手动添加，未形成文献证据。" }), branch }],
      expandedIds: [...new Set([...atlas.expandedIds, parentId])],
      visits: { ...atlas.visits, [childId]: 1 },
      updatedAt: new Date().toISOString(),
    }));
    setSelectedId(childId);
    setPanelOpen(true);
    setActiveTab("overview");
    setToast(`已添加子节点“${name.trim()}”`);
  };

  const linkNodes = (sourceId, targetId, relation = "自定义关联") => {
    if (readOnlyShare) return;
    if (!activeAtlas) return;
    if (!sourceId || !targetId || sourceId === targetId) {
      setToast("请选择两个不同的节点");
      return;
    }
    const source = activeAtlas.nodes[sourceId];
    const target = activeAtlas.nodes[targetId];
    if (!source || !target) return;
    if (activeAtlas.edges.some((edge) => edge.source === sourceId && edge.target === targetId)) {
      setToast("这两个节点已经存在同向关联");
      return;
    }
    const branch = target.branch && target.branch !== "root" ? target.branch : (source.branch === "root" ? "mechanism" : source.branch);
    updateAtlas(activeAtlas.id, (atlas) => ({
      ...atlas,
      edges: [...atlas.edges, {
        source: sourceId,
        target: targetId,
        relation,
        edgeType: "extends",
        reason: "由用户手动关联两个已有节点。",
        sourceIds: [],
        importance: 3,
        relationStrength: 70,
        evidenceStatus: normalizeEvidenceStatus({ supportLevel: "insufficient", basis: "model_inference", caveat: "用户手动关联，未形成文献证据。" }),
        branch,
        userLinked: true,
      }],
      updatedAt: new Date().toISOString(),
    }));
    setLayoutNonce((current) => current + 1);
    setToast(`已关联“${source.label}”与“${target.label}”`);
  };

  const deleteNode = (nodeId) => {
    if (readOnlyShare) return;
    if (!activeAtlas || nodeId === activeAtlas.rootId) {
      setToast("根概念不能删除");
      return;
    }
    const node = activeAtlas.nodes[nodeId];
    if (!node) return;
    if (!window.confirm(`删除“${node.label}”及其下游子节点？此操作会同时移除相关连线。`)) return;
    const parentId = parentEdgeFor(activeAtlas, nodeId)?.source || activeAtlas.rootId;
    const idsToDelete = new Set();
    const stack = [nodeId];
    while (stack.length) {
      const current = stack.pop();
      if (!current || idsToDelete.has(current)) continue;
      idsToDelete.add(current);
      (activeAtlas.nodes[current]?.children || []).forEach((childId) => stack.push(childId));
    }
    updateAtlas(activeAtlas.id, (atlas) => {
      const nodes = Object.fromEntries(Object.entries(atlas.nodes)
        .filter(([id]) => !idsToDelete.has(id))
        .map(([id, value]) => [id, { ...value, children: (value.children || []).filter((childId) => !idsToDelete.has(childId)) }]));
      const omitDeleted = (record = {}) => Object.fromEntries(Object.entries(record).filter(([id]) => !idsToDelete.has(id)));
      const nodePositions = Object.fromEntries(Object.entries(atlas.nodePositions || {}).map(([viewMode, positions]) => [viewMode, omitDeleted(positions)]));
      return {
        ...atlas,
        nodes,
        edges: atlas.edges.filter((edge) => !idsToDelete.has(edge.source) && !idsToDelete.has(edge.target)),
        expandedIds: atlas.expandedIds.filter((id) => !idsToDelete.has(id)),
        savedIds: atlas.savedIds.filter((id) => !idsToDelete.has(id)),
        visits: omitDeleted(atlas.visits),
        notes: omitDeleted(atlas.notes),
        nodePositions,
        selectionByNode: omitDeleted(atlas.selectionByNode),
        updatedAt: new Date().toISOString(),
      };
    });
    const nextSelected = idsToDelete.has(parentId) ? activeAtlas.rootId : parentId;
    setSelectedId(nextSelected);
    setActiveTab("overview");
    setPanelOpen(true);
    setLayoutNonce((current) => current + 1);
    setToast(`已删除“${node.label}”`);
  };

  const resetCurrentAtlas = () => {
    if (readOnlyShare) return;
    if (!activeAtlas) return;
    updateAtlas(activeAtlas.id, (atlas) => ({
      ...atlas,
      expandedIds: [atlas.rootId],
      savedIds: [],
      visits: { [atlas.rootId]: 1 },
      notes: {},
      nodePositions: {},
      updatedAt: new Date().toISOString(),
    }));
    setSelectedId(activeAtlas.rootId);
    setPanelOpen(true);
    setMode("understand");
    setView({ x: 0, y: 0, scale: 1 });
    setToast("当前图谱的探索轨迹已重置");
  };

  const eventToGraphPoint = (event) => {
    const svg = event.currentTarget.ownerSVGElement;
    const layer = event.currentTarget.closest(".map-transform");
    const matrix = layer?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(matrix.inverse());
  };

  const startNodeDrag = (event, id, position) => {
    if (event.button !== 0 || !activeAtlas) return;
    event.preventDefault();
    event.stopPropagation();
    const point = eventToGraphPoint(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    nodeDragRef.current = { id, atlasId: activeAtlas.id, mode, pointerId: event.pointerId, start: [point.x, point.y], origin: [...position], moved: false };
    suppressNodeClickRef.current = null;
    setDraggingNodeId(id);
  };

  const moveNodeDrag = (event, id) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.id !== id) return;
    event.preventDefault();
    event.stopPropagation();
    const point = eventToGraphPoint(event);
    if (!point) return;
    const dx = point.x - drag.start[0];
    const dy = point.y - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const nextPosition = [drag.origin[0] + dx, drag.origin[1] + dy];
    updateAtlas(drag.atlasId, (atlas) => ({
      ...atlas,
      nodePositions: { ...atlas.nodePositions, [drag.mode]: { ...(atlas.nodePositions[drag.mode] || {}), [id]: nextPosition } },
      updatedAt: new Date().toISOString(),
    }));
  };

  const endNodeDrag = (event, id) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.id !== id) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.moved) suppressNodeClickRef.current = id;
    if (event.currentTarget.hasPointerCapture?.(drag.pointerId)) event.currentTarget.releasePointerCapture(drag.pointerId);
    nodeDragRef.current = null;
    setDraggingNodeId(null);
    if (drag.moved) setLayoutNonce((current) => current + 1);
  };

  const restoreLayout = () => {
    if (readOnlyShare) return;
    if (!activeAtlas) return;
    updateAtlas(activeAtlas.id, (atlas) => {
      const nodePositions = { ...atlas.nodePositions };
      delete nodePositions[mode];
      return { ...atlas, nodePositions, updatedAt: new Date().toISOString() };
    });
    setLayoutNonce((current) => current + 1);
    setView({ x: 0, y: 0, scale: 1 });
    setToast(`${MODE_LABELS[mode]}正在重新排布`);
  };

  const onPointerDown = (event) => {
    if (event.target !== event.currentTarget) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startY: event.clientY, viewX: view.x, viewY: view.y };
  };
  const onPointerMove = (event) => {
    if (!dragRef.current) return;
    setView((current) => ({ ...current, x: dragRef.current.viewX + event.clientX - dragRef.current.startX, y: dragRef.current.viewY + event.clientY - dragRef.current.startY }));
  };
  const stopDragging = () => { dragRef.current = null; };

  const maxPanelWidth = () => Math.max(360, Math.min(860, window.innerWidth - 420));

  const startPanelResize = (event) => {
    if (!activeAtlas || !panelOpen) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    panelResizeRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: panelWidth };
    document.body.classList.add("is-resizing-panel");
  };

  const movePanelResize = (event) => {
    const drag = panelResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    setPanelWidth(clamp(drag.startWidth + drag.startX - event.clientX, 360, maxPanelWidth()));
  };

  const endPanelResize = (event) => {
    const drag = panelResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture?.(drag.pointerId)) event.currentTarget.releasePointerCapture(drag.pointerId);
    panelResizeRef.current = null;
    document.body.classList.remove("is-resizing-panel");
  };

  const zoomBy = (factor) => setView((current) => ({ ...current, scale: Math.min(1.6, Math.max(0.7, current.scale * factor)) }));

  const setModel = (model) => {
    if (readOnlyShare) return;
    setSelectedModel(model);
    if (activeAtlas) updateAtlas(activeAtlas.id, (atlas) => ({ ...atlas, model, updatedAt: new Date().toISOString() }));
  };

  const graphSavePendingLogin = activeAtlas?.syncStatus === "local-pending-login";
  const graphSaveLabel = graphSavePendingLogin ? "待登录保存" : activeAtlas?.saved ? "已保存" : "保存图谱";

  return (
    <div className={`app-shell ${activeAtlas && panelOpen ? "has-panel" : ""} ${!activeAtlas ? "is-home" : ""}`} style={activeAtlas && panelOpen ? { "--panel-width": `${panelWidth}px` } : undefined}>
      <header className="topbar">
        <button type="button" className="brand" onClick={collapseAtlas}>
          <strong>知识星图</strong>
          <span>探索，是人类的本质</span>
        </button>
        {activeAtlas && !readOnlyShare && (
          <SearchComposer id="top-concept-search" value={search} onChange={setSearch} onSubmit={submitSearch} model={selectedModel} onModel={setModel} loading={modelLoading} compact />
        )}
        <div className="topbar-actions">
          {readOnlyShare ? (
            <>
              <span className="share-view-badge">公开分享 · 只读</span>
              <button type="button" className="header-text-button" onClick={collapseAtlas}>返回首页</button>
            </>
          ) : (
            <>
              {activeAtlas && <button type="button" className="header-text-button" onClick={collapseAtlas}>收起当前图谱</button>}
              {currentUser ? (
                <button type="button" className="account-button" onClick={logout} title={`退出 ${currentUser.email}`}>
                  <span>{currentUser.name || currentUser.email}</span>
                  <i>退出</i>
                </button>
              ) : (
                <button type="button" className="account-button" onClick={() => { setAuthMode("login"); setAuthOpen(true); }}>登录/注册</button>
              )}
              {currentUser?.isAdmin && <button type="button" className="admin-entry-button" onClick={() => setAdminOpen(true)}>管理</button>}
              <button type="button" className="library-button" onClick={openLibrary}>我的图谱 <span>{currentUser ? savedAtlases.length : 0}</span></button>
            </>
          )}
        </div>
      </header>

      {!activeAtlas ? (
        readOnlyShare ? (
          <main className="share-state-stage">
            <section className="share-state-card">
              <span className="eyebrow">公开分享</span>
              <h1>{shareLoading ? "正在打开这张知识星图" : "分享链接无法打开"}</h1>
              <p>{shareLoading ? "正在载入只读图谱快照。获得链接的人可以阅读与缩放图谱，但不能调用模型生成或编辑内容。" : shareError || "这个分享链接不存在或已经失效。"}</p>
              {!shareLoading && <button type="button" className="auth-primary" onClick={collapseAtlas}>返回首页</button>}
            </section>
          </main>
        ) : (
          <main className="home-stage">
          <section className="home-hero" aria-labelledby="home-title">
            <span className="eyebrow">一张从零开始生长的知识地图</span>
            <h1 id="home-title">理念之于事物，犹如星座之于星辰。</h1>
            <p className="home-quote-source">Ideas are to objects as constellations are to stars. --Walter Benjamin</p>
            <SearchComposer id="home-concept-search" value={search} onChange={setSearch} onSubmit={submitSearch} model={selectedModel} onModel={setModel} loading={modelLoading} />
            <div className="model-explainer" aria-live="polite">
              <strong>{MODEL_OPTIONS[selectedModel].label}</strong>
              <span>{MODEL_OPTIONS[selectedModel].hint}</span>
            </div>
            {unsavedDraft && (
              <div className="draft-resume-card">
                <div><span>未保存草稿</span><strong>{unsavedDraft.title}</strong><small>{Object.keys(unsavedDraft.nodes).length} 个节点 · 尚未进入“我的图谱”</small></div>
                <button type="button" onClick={() => openAtlas(unsavedDraft.id)}>继续探索</button>
                <button type="button" className="discard-draft-button" onClick={() => deleteAtlas(unsavedDraft.id)}>舍弃</button>
              </div>
            )}
            {savedAtlases.length > 0 && (
              <div className="recent-atlases">
                <span>最近的图谱</span>
                <div>{savedAtlases.slice(0, 3).map((atlas) => <button type="button" key={atlas.id} onClick={() => openAtlas(atlas.id)}><i style={{ background: branches.history.color }} />{atlas.title}<small>{Object.keys(atlas.nodes).length} 节点</small></button>)}</div>
              </div>
            )}
          </section>
          <button type="button" className="home-about-button" onClick={() => setAboutOpen(true)} aria-label="打开关于页面"><span>✧</span><strong>关于</strong></button>
        </main>
        )
      ) : (
        <>
          <main className="map-stage">
            <nav className="mode-switcher" aria-label="地图模式">
              {Object.entries(MODE_LABELS).map(([id, label]) => <button key={id} type="button" className={mode === id ? "is-active" : ""} onClick={() => { setMode(id); setView({ x: 0, y: 0, scale: 1 }); }}>{label}</button>)}
            </nav>
            <div className="stage-heading">
              <div><h2>{activeAtlas.title}</h2></div>
            </div>

            <svg className="graph-canvas" viewBox="0 0 1080 720" preserveAspectRatio="xMidYMid meet" aria-label={`${activeAtlas.title} 概念知识地图`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stopDragging} onPointerCancel={stopDragging} onWheel={(event) => { event.preventDefault(); zoomBy(event.deltaY > 0 ? 0.92 : 1.08); }} onClick={(event) => { if (event.target === event.currentTarget) setPanelOpen(false); }}>
              <g className="map-transform" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
                {mode === "understand" && Object.entries(branches).map(([id, branch]) => {
                  const positions = { history: [95, 135], mechanism: [830, 115], evidence: [840, 650], application: [95, 650] };
                  const dimmed = focusNeighborhood.branches.size ? !focusNeighborhood.branches.has(id) : currentFocus && currentFocus !== id;
                  return <g className={`branch-heading ${dimmed ? "is-dimmed" : ""}`} key={id} transform={`translate(${positions[id][0]},${positions[id][1]})`}><text className="branch-label" fill={branch.color}>{branch.label}</text><text className="branch-hint" y="18">{branch.hint}</text></g>;
                })}

                <g className="edges">
                  {visibleEdges.map((edge) => {
                    const source = positionFor(edge.source);
                    const target = positionFor(edge.target);
                    const edgeKey = `${edge.source}>${edge.target}`;
                    const active = focusNeighborhood.edgeKeys.has(edgeKey) || (edge.target === selectedNode?.id && !focusNeighborhood.edgeKeys.size);
                    const inNeighborhood = focusNeighborhood.ids.has(edge.source) && focusNeighborhood.ids.has(edge.target);
                    const dimmed = mode === "personal" ? false : !active && (!inNeighborhood || (currentFocus && edge.branch !== currentFocus));
                    const relationStrength = clamp(Number(edge.relationStrength) || 60, 0, 100);
                    const strokeWidth = 0.7 + relationStrength / 55;
                    const opacity = mode === "personal" ? (active ? 0.88 : 0.42) : active ? 0.88 : inNeighborhood ? 0.56 : 0.08;
                    const showRelationLabel = active && selectedNode?.id !== activeAtlas.rootId;
                    return <g key={`${edge.source}-${edge.target}`} className={`${active ? "is-active" : ""} ${dimmed ? "is-dimmed" : ""}`}><line x1={source[0]} y1={source[1]} x2={target[0]} y2={target[1]} stroke={branches[edge.branch]?.color || "#73809a"} style={{ strokeWidth, opacity }} />{showRelationLabel && <text className="edge-label" x={(source[0] + target[0]) / 2} y={(source[1] + target[1]) / 2 - 8} textAnchor="middle">{edge.relation}</text>}</g>;
                  })}
                </g>

                <g className="nodes">
                  {visibleIds.map((id) => {
                    const node = activeAtlas.nodes[id];
                    if (!node) return null;
                    const expanded = activeAtlas.expandedIds.includes(id);
                    const inNeighborhood = focusNeighborhood.ids.has(id);
                    const dimmed = mode === "personal" ? false : !inNeighborhood || (currentFocus && node.branch !== currentFocus && node.branch !== "root" && !inNeighborhood);
                    return <GraphNode key={id} node={node} root={id === activeAtlas.rootId} position={positionFor(id)} expanded={expanded} selected={selectedNode?.id === id} dimmed={dimmed} dragging={draggingNodeId === id} loading={expandingNodeId === id} personalStrength={(activeAtlas.visits[id] || 0) + (activeAtlas.savedIds.includes(id) ? 1 : 0) + (activeAtlas.notes[id] ? 1 : 0)} readOnly={readOnlyShare} onActivate={activateNodeAfterPointer} onExpand={expandNode} onDragStart={startNodeDrag} onDragMove={moveNodeDrag} onDragEnd={endNodeDrag} />;
                  })}
                </g>
              </g>
            </svg>

            <div className="map-legend" aria-label="节点图例"><span><i className="legend-expanded" />已经探索</span><span><i className="legend-ghost" />未发散节点</span><span>{readOnlyShare ? "公开分享 · 单击查看 · 可缩放平移" : "单击查看 · 双击发散 · 可拖拽移动"}</span></div>
            <div className="map-controls"><button type="button" onClick={() => zoomBy(0.88)}>缩小</button>{!readOnlyShare && <button type="button" onClick={restoreLayout} disabled={layoutPending}>{layoutPending ? "动态排布中" : "重新排布"}</button>}<button type="button" onClick={() => zoomBy(1.12)}>放大</button></div>
            <div className={`stage-actions ${actionRailOpen ? "is-open" : ""}`}>
              <button type="button" className="stage-actions-toggle" aria-expanded={actionRailOpen} aria-controls="stage-action-menu" onClick={() => setActionRailOpen((open) => !open)}><span>{actionRailOpen ? "收起操作" : "图谱操作"}</span><i aria-hidden="true" /></button>
              {actionRailOpen && <div className="stage-actions-menu" id="stage-action-menu">
                {readOnlyShare ? (
                  <>
                    <div className="share-readonly-note">这是公开只读快照，不能调用模型生成或编辑图谱。</div>
                    {shareUrl && <button type="button" className="share-graph-button" onClick={copyShareUrl}>复制分享链接</button>}
                    <button type="button" className="why-button" onClick={() => setRationaleOpen(true)}>为什么是这些概念？</button>
                    {!panelOpen && <button type="button" className="reset-button" onClick={() => setPanelOpen(true)}>打开阅读层</button>}
                    <button type="button" className="reset-button collapse-stage-button" onClick={collapseAtlas}>返回首页</button>
                  </>
                ) : (
                  <>
                    <button type="button" className={`save-graph-button ${activeAtlas.saved ? "is-saved" : ""} ${graphSavePendingLogin ? "is-pending-login" : ""}`} onClick={() => saveAtlas(activeAtlas.id)} disabled={activeAtlas.saved && !graphSavePendingLogin}>{graphSaveLabel}</button>
                    <button type="button" className="share-graph-button" onClick={shareAtlas} disabled={shareSaving}>{shareSaving ? "生成链接中" : shareUrl ? "更新并复制分享链接" : "分享图谱"}</button>
                    {shareUrl && <a className="share-link-chip" href={shareUrl} target="_blank" rel="noreferrer">打开分享页</a>}
                    <button type="button" className="why-button" onClick={() => setRationaleOpen(true)}>为什么是这些概念？</button>
                    {!panelOpen && <button type="button" className="reset-button" onClick={() => setPanelOpen(true)}>打开阅读层</button>}
                    <button type="button" className="reset-button" onClick={resetCurrentAtlas}>重置这张图</button>
                    <button type="button" className="reset-button collapse-stage-button" onClick={collapseAtlas}>收起图谱</button>
                  </>
                )}
              </div>}
            </div>
          </main>

          {panelOpen && selectedNode && <div className="panel-resizer" role="separator" aria-orientation="vertical" aria-label="拖拽调整阅读层宽度" onPointerDown={startPanelResize} onPointerMove={movePanelResize} onPointerUp={endPanelResize} onPointerCancel={endPanelResize} />}
          {panelOpen && selectedNode && <DetailPanel atlas={activeAtlas} node={selectedNode} incomingEdge={incomingEdge} activeTab={activeTab} onTab={setActiveTab} saved={activeAtlas.savedIds.includes(selectedNode.id)} onSave={toggleSaved} canDelete={selectedNode.id !== activeAtlas.rootId} onDeleteNode={deleteNode} note={activeAtlas.notes[selectedNode.id] || ""} onNote={updateNote} onClose={() => setPanelOpen(false)} onJump={(id) => activateNode(id, false)} expanding={expandingNodeId === selectedNode.id} onExpand={expandNode} onAddChild={addCustomChild} onLinkNodes={linkNodes} verifyingSection={verifyingSection} onVerifySection={(section) => verifyNodeSection(selectedNode.id, section)} readOnly={readOnlyShare} />}
          {rationaleOpen && <SelectionRationale atlas={activeAtlas} nodeId={selectedNode?.id || activeAtlas.rootId} onClose={() => setRationaleOpen(false)} />}
        </>
      )}

      {!readOnlyShare && libraryOpen && <AtlasLibrary atlases={savedAtlases} activeId={activeAtlasId} onOpen={openAtlas} onDelete={deleteAtlas} onClose={() => setLibraryOpen(false)} />}
      {!readOnlyShare && adminOpen && currentUser?.isAdmin && <AdminPanel currentUser={currentUser} onCurrentUser={setCurrentUser} onToast={setToast} onClose={() => setAdminOpen(false)} />}
      {!readOnlyShare && authOpen && <AuthDialog mode={authMode} onMode={setAuthMode} onSubmit={submitAuth} onClose={() => setAuthOpen(false)} loading={authLoading} />}
      {!readOnlyShare && aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
      {!readOnlyShare && pendingSearch && unsavedDraft && <UnsavedDraftDialog atlas={unsavedDraft} onSave={() => { const concept = pendingSearch; saveAtlas(unsavedDraft.id, false); setPendingSearch(null); generateAtlas(concept); }} onDiscard={() => { const concept = pendingSearch; setAtlases((current) => current.filter((atlas) => atlas.id !== unsavedDraft.id)); if (activeAtlasId === unsavedDraft.id) collapseAtlas(); setPendingSearch(null); generateAtlas(concept); }} onCancel={() => setPendingSearch(null)} />}
      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
