import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { createAccountApi } from "./server/account-api.mjs";
import { retrieveAcademicSources, sourcesForPrompt } from "./server/academic-search.mjs";

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error("请求内容过大"));
    });
    request.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("请求不是有效 JSON"));
      }
    });
    request.on("error", reject);
  });
}

function sendJson(response, status, body) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
}

function normalizeBasePath(value = "/") {
  const raw = String(value || "/").trim();
  if (!raw || raw === "/") return "/";
  return `/${raw.replace(/^\/+|\/+$/g, "")}/`;
}

function cleanJsonText(text) {
  return text.trim().replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/```\s*$/, "");
}

function firstValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function publicationYear(item) {
  return item?.published?.["date-parts"]?.[0]?.[0]
    || item?.["published-print"]?.["date-parts"]?.[0]?.[0]
    || item?.["published-online"]?.["date-parts"]?.[0]?.[0]
    || item?.issued?.["date-parts"]?.[0]?.[0]
    || "n.d.";
}

function authorLabel(author = {}) {
  const family = author.family || author.name || "";
  const initials = (author.given || "")
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() || ""}.`)
    .join(" ");
  return [family, initials].filter(Boolean).join(", ");
}

function joinApaAuthors(authors = []) {
  const labels = authors.map(authorLabel).filter(Boolean);
  if (!labels.length) return "作者待核实";
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]}, & ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, & ${labels.at(-1)}`;
}

function formatCrossrefApa(item) {
  const authors = joinApaAuthors(item.author || []);
  const year = publicationYear(item);
  const title = firstValue(item.title) || "题名待核实";
  const container = firstValue(item["container-title"]);
  const volume = item.volume ? `, ${item.volume}` : "";
  const issue = item.issue ? `(${item.issue})` : "";
  const pages = item.page ? `, ${item.page}` : "";
  const publisher = item.publisher ? `. ${item.publisher}` : "";
  const doi = item.DOI ? ` https://doi.org/${item.DOI}` : "";
  const containerPart = container ? `. ${container}${volume}${issue}${pages}` : publisher;
  return `${authors} (${year}). ${title}${containerPart}.${doi}`.replace(/\.\./g, ".").trim();
}

function formatCandidateApa(reference = {}) {
  if (reference.apa) return reference.apa;
  const authors = Array.isArray(reference.authors) && reference.authors.length
    ? reference.authors.join(", ")
    : "作者待核实";
  const year = reference.year || "n.d.";
  const title = reference.title || "题名待核实";
  const source = reference.containerTitle || reference.publisher || "来源待核实";
  const doi = reference.doi ? ` https://doi.org/${String(reference.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}` : "";
  const url = !doi && reference.url ? ` ${reference.url}` : "";
  return `${authors} (${year}). ${title}. ${source}.${doi}${url}`.replace(/\.\./g, ".").trim();
}

function normalizedTitle(value = "") {
  return String(value).toLocaleLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
}

function titleSimilarity(left, right) {
  const a = normalizedTitle(left);
  const b = normalizedTitle(right);
  if (!a || !b) return 0;
  if (a.includes(b) || b.includes(a)) return 1;
  const bigrams = (text) => new Set([...Array(Math.max(0, text.length - 1))].map((_, index) => text.slice(index, index + 2)));
  const aa = bigrams(a);
  const bb = bigrams(b);
  const intersection = [...aa].filter((item) => bb.has(item)).length;
  const union = new Set([...aa, ...bb]).size;
  return union ? intersection / union : 0;
}

function claimedSurname(value = "") {
  const text = String(value).trim();
  if (!text) return "";
  if (/^[\u3400-\u9fff·]+$/.test(text)) return normalizedTitle(text);
  if (text.includes(",")) return normalizedTitle(text.split(",")[0]);
  return normalizedTitle(text.split(/\s+/).at(-1));
}

function crossrefMatchIsCredible(reference, item) {
  const titleScore = titleSimilarity(reference?.title, firstValue(item.title));
  const claimedAuthor = claimedSurname(reference?.authors?.[0]);
  const crossrefAuthor = normalizedTitle(item?.author?.[0]?.family || item?.author?.[0]?.name || "");
  const authorMatches = !claimedAuthor || (crossrefAuthor && claimedAuthor === crossrefAuthor);
  const claimedYear = Number(reference?.year);
  const matchedYear = Number(publicationYear(item));
  const yearMatches = !claimedYear || !matchedYear || Math.abs(claimedYear - matchedYear) <= 1;
  const looksLikeBook = Boolean(reference?.publisher && !reference?.containerTitle);
  const bookTypes = new Set(["book", "monograph", "edited-book", "reference-book", "book-chapter", "book-section"]);
  const typeMatches = !looksLikeBook || bookTypes.has(item?.type);
  return titleScore >= 0.62 && authorMatches && yearMatches && typeMatches;
}

async function fetchCrossref(url, headers) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
      if (response.status === 429 && attempt < 2) {
        const retryAfter = Number(response.headers.get("retry-after"));
        await new Promise((resolve) => setTimeout(resolve, Number.isFinite(retryAfter) ? retryAfter * 1000 : 900 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`Crossref ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError || new Error("Crossref 请求失败");
}

async function verifyReference(reference, crossrefMailto) {
  const rawDoi = String(reference?.doi || "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim();
  const params = new URLSearchParams();
  if (crossrefMailto) params.set("mailto", crossrefMailto);
  let url;
  if (rawDoi) {
    url = `https://api.crossref.org/works/${encodeURIComponent(rawDoi)}${params.size ? `?${params}` : ""}`;
  } else {
    params.set("query.bibliographic", [reference?.title, reference?.authors?.join(" "), reference?.year].filter(Boolean).join(" "));
    params.set("rows", "1");
    url = `https://api.crossref.org/works?${params}`;
  }

  try {
    const payload = await fetchCrossref(url, { "User-Agent": crossrefMailto ? `KnowledgeAtlas/0.1 (mailto:${crossrefMailto})` : "KnowledgeAtlas/0.1" });
    const item = rawDoi ? payload?.message : payload?.message?.items?.[0];
    if (!item) throw new Error("Crossref 未找到记录");
    if (!crossrefMatchIsCredible(reference, item)) throw new Error("题名、首位作者、年份或文献类型匹配不足");
    return {
      ...reference,
      authors: (item.author || []).map((author) => [author.given, author.family].filter(Boolean).join(" ")),
      year: publicationYear(item),
      title: firstValue(item.title) || reference.title,
      containerTitle: firstValue(item["container-title"]) || reference.containerTitle,
      publisher: item.publisher || reference.publisher,
      volume: item.volume,
      issue: item.issue,
      pages: item.page,
      doi: item.DOI || rawDoi || undefined,
      url: item.DOI ? `https://doi.org/${item.DOI}` : item.URL || reference.url,
      apa: formatCrossrefApa(item),
      verified: true,
      verificationProvider: "Crossref",
    };
  } catch (error) {
    return {
      ...reference,
      doi: rawDoi || reference?.doi,
      apa: formatCandidateApa(reference),
      verified: false,
      verificationProvider: "未核验",
      verificationNote: error.message,
    };
  }
}

function cleanGeneratedResult(result, cleanIds) {
  const cleanEvidenceStatus = (status = {}) => {
    const safeStatus = status && typeof status === "object" ? status : {};
    return {
      supportLevel: ["strong", "moderate", "emerging", "contested", "insufficient"].includes(safeStatus.supportLevel) ? safeStatus.supportLevel : "insufficient",
      basis: ["systematic_review", "classic_theory", "empirical", "metadata_only", "model_inference"].includes(safeStatus.basis) ? safeStatus.basis : "model_inference",
      caveat: typeof safeStatus.caveat === "string" ? safeStatus.caveat : "证据状态仍需进一步核实。",
      sourceIds: cleanIds(safeStatus.sourceIds),
    };
  };
  const cleanResearchUse = (value = {}) => {
    const safeValue = value && typeof value === "object" ? value : {};
    return {
      whyItMatters: typeof safeValue.whyItMatters === "string" ? safeValue.whyItMatters : "",
      possibleUse: typeof safeValue.possibleUse === "string" ? safeValue.possibleUse : "",
      nextReadingPriority: ["high", "medium", "low"].includes(safeValue.nextReadingPriority) ? safeValue.nextReadingPriority : "medium",
    };
  };
  const cleanBoundary = (boundary = {}) => ({
    includes: Array.isArray(boundary.includes) ? boundary.includes.filter((item) => typeof item === "string").slice(0, 6) : [],
    excludes: Array.isArray(boundary.excludes) ? boundary.excludes.filter((item) => typeof item === "string").slice(0, 6) : [],
    confusableWith: Array.isArray(boundary.confusableWith)
      ? boundary.confusableWith.slice(0, 6).map((item) => ({
        name: item?.name || "",
        difference: item?.difference || "",
        sourceIds: cleanIds(item?.sourceIds),
      })).filter((item) => item.name)
      : [],
  });
  const keyPoints = (result.keyPoints || []).map((item) => typeof item === "string" ? { text: item, sourceIds: [] } : { ...item, sourceIds: cleanIds(item.sourceIds) });
  const timeline = (result.timeline || []).map((item) => ({ ...item, sourceIds: cleanIds(item.sourceIds) }));
  const debate = (result.debate || []).map((item) => ({ ...item, sourceIds: cleanIds(item.sourceIds) }));
  const selected = (result.selected || []).map((item) => ({
    ...item,
    role: item.role || "construct",
    edgeType: item.edgeType || "extends",
    sourceIds: cleanIds(item.sourceIds),
    evidenceStatus: cleanEvidenceStatus(item.evidenceStatus),
    researchUse: cleanResearchUse(item.researchUse),
    conceptBoundary: cleanBoundary(item.conceptBoundary),
  }));
  return {
    ...result,
    summarySourceIds: cleanIds(result.summarySourceIds),
    evidenceStatus: cleanEvidenceStatus(result.evidenceStatus),
    researchUse: cleanResearchUse(result.researchUse),
    conceptBoundary: cleanBoundary(result.conceptBoundary),
    theoryLineage: Array.isArray(result.theoryLineage)
      ? result.theoryLineage.slice(0, 6).map((item) => ({ ...item, representativeSourceIds: cleanIds(item.representativeSourceIds) }))
      : [],
    nextReadingPath: Array.isArray(result.nextReadingPath)
      ? result.nextReadingPath.slice(0, 6).map((item) => ({ ...item, sourceIds: cleanIds(item.sourceIds) }))
      : [],
    researchQuestionSeeds: Array.isArray(result.researchQuestionSeeds)
      ? result.researchQuestionSeeds.slice(0, 5).map((item) => ({ ...item, sourceIds: cleanIds(item.sourceIds) }))
      : [],
    keyPoints,
    timeline,
    debate,
    selected,
  };
}

async function verifyReferences(result, crossrefMailto) {
  const references = Array.isArray(result?.references) ? result.references.slice(0, 10) : [];
  const verifiedReferences = [];
  for (let index = 0; index < references.length; index += 1) {
    verifiedReferences.push(await verifyReference({ id: references[index].id || `ref-${index + 1}`, ...references[index] }, crossrefMailto));
  }
  const knownIds = new Set(verifiedReferences.map((reference) => reference.id));
  const cleanIds = (ids) => [...new Set((Array.isArray(ids) ? ids : []).filter((id) => knownIds.has(id)))];
  const cleaned = cleanGeneratedResult(result, cleanIds);
  const verifiedCount = verifiedReferences.filter((reference) => reference.verified).length;
  return {
    ...cleaned,
    references: verifiedReferences,
    citationAudit: {
      total: verifiedReferences.length,
      verified: verifiedCount,
      unverified: verifiedReferences.length - verifiedCount,
      provider: "Crossref",
    },
  };
}

async function verifyRetrievedReferences(references, crossrefMailto) {
  const selected = references.slice(0, 18);
  const verified = new Array(selected.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < selected.length) {
      const index = cursor;
      cursor += 1;
      const reference = selected[index];
      if (reference.sourceIndex === "Crossref") {
        verified[index] = { ...reference, verified: true, verificationProvider: "Crossref" };
      } else if (reference.sourceIndex === "arXiv" && !reference.doi) {
        verified[index] = { ...reference, verified: false, verificationProvider: "arXiv", verificationNote: "预印本尚未匹配到正式 DOI 版本" };
      } else {
        verified[index] = await verifyReference(reference, crossrefMailto);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return verified;
}

function bindRetrievedReferences(result, references, retrievalAudit) {
  const knownIds = new Set(references.map((reference) => reference.id));
  const cleanIds = (ids) => [...new Set((Array.isArray(ids) ? ids : []).filter((id) => knownIds.has(id)))];
  const cleaned = cleanGeneratedResult(result, cleanIds);
  const verifiedCount = references.filter((reference) => reference.verified).length;
  return {
    ...cleaned,
    references,
    retrievalAudit,
    citationAudit: {
      total: references.length,
      verified: verifiedCount,
      unverified: references.length - verifiedCount,
      abstractBacked: references.filter((reference) => reference.evidenceBasis === "abstract").length,
      provider: "Semantic Scholar / OpenAlex + Crossref",
    },
  };
}

const SECTION_LABELS = {
  theory: "理论谱系",
  history: "历史脉络",
  debate: "争议与使用边界",
};

function sectionItemsForPrompt(section, node = {}) {
  if (section === "theory") {
    return (Array.isArray(node.theoryLineage) ? node.theoryLineage : []).map((item, index) => ({
      index,
      stage: safePromptText(item?.stage, 80),
      claim: safePromptText([item?.conceptualMove, item?.keyScholars?.join("、"), item?.influence].filter(Boolean).join("；"), 520),
    })).filter((item) => item.claim);
  }
  if (section === "history") {
    return (Array.isArray(node.timeline) ? node.timeline : []).map((item, index) => ({
      index,
      time: safePromptText(item?.time, 80),
      claim: safePromptText(item?.event, 520),
    })).filter((item) => item.claim);
  }
  if (section === "debate") {
    return (Array.isArray(node.debate) ? node.debate : []).map((item, index) => ({
      index,
      title: safePromptText(item?.title, 120),
      claim: safePromptText(item?.body, 520),
    })).filter((item) => item.claim);
  }
  return [];
}

function cleanSectionVerificationResult(rawResult, references, section) {
  const knownIds = new Set(references.map((reference) => reference.id));
  const cleanIds = (ids) => [...new Set((Array.isArray(ids) ? ids : []).filter((id) => knownIds.has(id)))];
  const items = Array.isArray(rawResult?.items)
    ? rawResult.items.slice(0, 12).map((item) => ({
      index: Number(item?.index),
      sourceIds: cleanIds(item?.sourceIds),
      evidenceNote: safePromptText(item?.evidenceNote, 220),
    })).filter((item) => Number.isInteger(item.index))
    : [];
  return {
    section,
    items,
    verificationQueries: Array.isArray(rawResult?.verificationQueries)
      ? rawResult.verificationQueries.map((item) => safePromptText(item, 220)).filter(Boolean).slice(0, 6)
      : [],
  };
}

async function callDeepSeekJson({ baseUrl, apiKey, model, system, prompt, temperature = 0.2, onUsage = null }) {
  const upstream = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      temperature,
      stream: false,
    }),
  });
  const payload = await upstream.json();
  if (!upstream.ok) throw new Error(payload?.error?.message || "DeepSeek 请求失败");
  if (payload?.usage && typeof onUsage === "function") onUsage(payload.usage);
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) throw new Error("DeepSeek 未返回文本内容");
  return JSON.parse(cleanJsonText(content));
}

function safePromptText(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeContextNode(node) {
  if (!node || typeof node !== "object") return null;
  const label = safePromptText(node.label, 120);
  if (!label) return null;
  return {
    label,
    branch: safePromptText(node.branch, 40),
    branchLabel: safePromptText(node.branchLabel, 40),
    domainLabel: safePromptText(node.domainLabel, 80),
    summary: safePromptText(node.summary, 360),
    relationFromParent: safePromptText(node.relationFromParent, 60),
    reasonFromParent: safePromptText(node.reasonFromParent, 220),
  };
}

function normalizeExpansionContext(raw) {
  if (!raw || typeof raw !== "object") return null;
  const currentNode = normalizeContextNode(raw.currentNode);
  const rootLabel = safePromptText(raw.rootConcept?.label || raw.rootConcept?.originalQuery, 120);
  if (!rootLabel || !currentNode) return null;
  const cleanNodeList = (value, limit) => Array.isArray(value)
    ? value.map(normalizeContextNode).filter(Boolean).slice(0, limit)
    : [];
  const existingConcepts = Array.isArray(raw.existingConcepts)
    ? raw.existingConcepts.map((item) => ({
      label: safePromptText(item?.label, 120),
      branch: safePromptText(item?.branch, 40),
      branchLabel: safePromptText(item?.branchLabel, 40),
    })).filter((item) => item.label).slice(0, 64)
    : [];
  return {
    rootConcept: {
      label: rootLabel,
      originalQuery: safePromptText(raw.rootConcept?.originalQuery, 120),
      domainLabel: safePromptText(raw.rootConcept?.domainLabel, 80),
      summary: safePromptText(raw.rootConcept?.summary, 420),
    },
    currentNode,
    parentNode: normalizeContextNode(raw.parentNode),
    path: cleanNodeList(raw.path, 10),
    branchFrame: raw.branchFrame && typeof raw.branchFrame === "object"
      ? {
        id: safePromptText(raw.branchFrame.id, 40),
        label: safePromptText(raw.branchFrame.label, 40),
        hint: safePromptText(raw.branchFrame.hint, 180),
      }
      : null,
    sameBranchConcepts: cleanNodeList(raw.sameBranchConcepts, 18),
    existingConcepts,
  };
}

function contextualSearchConcept(concept, expansionContext) {
  if (!expansionContext?.rootConcept?.label) return concept;
  const parts = [
    expansionContext.rootConcept.label,
    expansionContext.parentNode?.label,
    expansionContext.currentNode?.label || concept,
    expansionContext.branchFrame?.label,
  ].filter(Boolean);
  return [...new Set(parts)].join(" ");
}

function expansionContextPrompt(expansionContext) {
  if (!expansionContext) return "";
  const pathLabel = expansionContext.path.map((node) => node.label).join(" → ");
  return `\n\n本轮是“路径锚定展开”，不是把当前节点当成新的独立根概念重新建图。
根概念：${expansionContext.rootConcept.label}
当前节点：${expansionContext.currentNode.label}
所属维度：${expansionContext.branchFrame?.label || expansionContext.currentNode.branchLabel || "未定"}
父链路径：${pathLabel || `${expansionContext.rootConcept.label} → ${expansionContext.currentNode.label}`}

路径锚定规则：
1. selected 必须回答：“为了理解根概念『${expansionContext.rootConcept.label}』，当前节点『${expansionContext.currentNode.label}』还需要哪些下位、相邻、方法或情境概念？”
2. 不得切换到当前节点在其他学科或日常语义中的独立知识图谱；若当前节点有多重含义，只保留与根概念、父链和所属维度一致的含义。
3. canonicalName 应返回当前节点的规范名，而不是根概念名。
4. reason 必须说明候选概念如何帮助理解“${pathLabel || expansionContext.rootConcept.label}”这条路径。
5. 避免重复已有节点；若需要保留同名或近义概念，必须说明它在路径中的新增解释功能。

当前图谱上下文 JSON：
${JSON.stringify(expansionContext)}`;
}

async function planAcademicSearch({ concept, baseUrl, apiKey, model, expansionContext = null, onUsage = null }) {
  try {
    const contextInstruction = expansionContext
      ? `\n当前是子节点展开检索。根概念为“${expansionContext.rootConcept.label}”，当前节点为“${expansionContext.currentNode.label}”，父链为“${expansionContext.path.map((node) => node.label).join(" → ")}”。primarySearchTerm 必须同时约束根概念与当前节点，避免只检索当前节点的泛化含义。`
      : "";
    return await callDeepSeekJson({
      baseUrl,
      apiKey,
      model,
      system: "你是学术检索策略助手，只负责概念消歧与生成跨数据库检索词。",
      temperature: 0,
      onUsage,
      prompt: `为概念“${concept}”生成学术数据库检索计划。只输出 JSON：
{
  "canonicalName": "中文规范名",
  "primarySearchTerm": "最适合跨学科论文数据库的英文检索短语",
  "aliases": ["英文同义词或常用缩写，最多5个"],
  "fieldHint": "最可能所属的一级学科",
  "ambiguityNote": "如有同名歧义则简述，否则为空"
}
不得输出虚构论文、作者或 DOI。${contextInstruction}`,
    });
  } catch {
    return { canonicalName: concept, primarySearchTerm: concept, aliases: [], fieldHint: "", ambiguityNote: "" };
  }
}

function addUsageTotals(items = []) {
  return items.reduce((total, item = {}) => {
    const promptTokens = Number(item.promptTokens) || Number(item.prompt_tokens) || 0;
    const completionTokens = Number(item.completionTokens) || Number(item.completion_tokens) || 0;
    const totalTokens = Number(item.totalTokens) || Number(item.total_tokens) || promptTokens + completionTokens;
    return {
      promptTokens: total.promptTokens + promptTokens,
      completionTokens: total.completionTokens + completionTokens,
      totalTokens: total.totalTokens + totalTokens,
    };
  }, { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
}

function trimSelectedForQuota(result, remainingChildNodes) {
  if (remainingChildNodes === null || remainingChildNodes === undefined) return result;
  const limit = Math.max(0, Math.floor(Number(remainingChildNodes) || 0));
  return {
    ...result,
    selected: Array.isArray(result?.selected) ? result.selected.slice(0, limit) : [],
  };
}

function deepseekProxy(env, { basePath = "/" } = {}) {
  const apiKey = env.DEEPSEEK_API_KEY;
  const baseUrl = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/$/, "");
  const defaultModel = env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  const availableModels = ["deepseek-v4-flash", "deepseek-v4-pro"];
  const crossrefMailto = env.CROSSREF_MAILTO || "";
  const semanticScholarApiKey = env.SEMANTIC_SCHOLAR_API_KEY || "";
  const openAlexApiKey = env.OPENALEX_API_KEY || "";
  const openAlexMailto = env.OPENALEX_POLITE_EMAIL || crossrefMailto;
  const appBasePath = normalizeBasePath(basePath);
  const appBasePrefix = appBasePath === "/" ? "" : appBasePath.replace(/\/$/, "");
  const accountApi = createAccountApi(env, { basePath: appBasePath });

  const conceptHandler = async (request, response) => {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "只支持 POST 请求" });
      return;
    }
    if (!apiKey) {
      sendJson(response, 503, {
        error: "尚未配置 DEEPSEEK_API_KEY",
        setup: "复制 .env.example 为 .env.local，填入密钥后重启开发服务器。",
      });
      return;
    }

    try {
      const usageEvents = [];
      const {
        concept,
        lens = "balanced",
        model: requestedModel,
        academicMode = false,
        expansion = false,
        expansionContext: rawExpansionContext = null,
      } = await readJsonBody(request);
      if (!concept || typeof concept !== "string" || concept.trim().length > 80) {
        sendJson(response, 400, { error: "请输入 1–80 个字符的概念名称" });
        return;
      }
      const conceptText = concept.trim();
      const model = availableModels.includes(requestedModel) ? requestedModel : defaultModel;
      const aiUser = await accountApi.requireAiAccess(request, response, {
        action: expansion ? "expansion" : "generation",
        requestedChildNodes: expansion ? 12 : 16,
      });
      if (!aiUser) return;
      const expansionContext = expansion ? normalizeExpansionContext(rawExpansionContext) : null;
      const searchConcept = expansionContext ? contextualSearchConcept(conceptText, expansionContext) : conceptText;
      const contextPacket = expansionContextPrompt(expansionContext);
      const analysisTarget = expansionContext
        ? `根概念“${expansionContext.rootConcept.label}”路径下的当前节点“${conceptText}”`
        : `概念“${conceptText}”`;
      const searchContextLabel = expansionContext
        ? `路径锚定检索语义为“${searchConcept}”`
        : `规范检索词为“${conceptText}”`;

      const searchPlan = academicMode
        ? await planAcademicSearch({ concept: searchConcept, baseUrl, apiKey, model, expansionContext, onUsage: (usage) => usageEvents.push(usage) })
        : null;
      const academicCorpus = academicMode
        ? await retrieveAcademicSources({
          concept: searchConcept,
          primarySearchTerm: searchPlan?.primarySearchTerm,
          aliases: searchPlan?.aliases,
          semanticScholarApiKey,
          openAlexApiKey,
          politeEmail: openAlexMailto,
        })
        : { references: [], retrievalAudit: null };
      const evidencePacket = academicCorpus.references.length
        ? `\n\n以下是本轮联网检索得到的学术文献包。只能使用这些精确 id 作为 sourceIds，不得另造参考文献：\n${JSON.stringify(sourcesForPrompt(academicCorpus.references))}`
        : "";
      const selectionRule = expansion
        ? expansionContext?.branchFrame
          ? `selected 给 8到12个；优先延续当前节点所属维度“${expansionContext.branchFrame.label}”，通常至少6个属于该维度；其余可作为必要的跨维桥接，但必须服务于根概念路径。继续展开应比根层克制，避免重复上层已有节点。`
          : "selected 给 8到12个；必须服务于根概念路径，不得把当前节点当作新根概念发散。继续展开应比根层克制，避免重复上层已有节点。"
        : "selected 给 12到16个；四个维度各至少3个、通常3到4个，只有证据与解释价值都充足时某维度可到5个。不要机械等分，也不要只保留每维最强的两个。";

      const prompt = `请为知识地图分析${analysisTarget}。当前探索镜头是“${lens}”。
目标不是罗列所有相关词，而是建立一张兼具理论结构、研究证据与教育情境的学术心智模型。

${academicMode ? `本轮启用学术检索模式。${searchContextLabel}；数据库 primarySearchTerm 为“${searchPlan?.primarySearchTerm || searchConcept}”，可能学科为“${searchPlan?.fieldHint || "待判断"}”。` : "本轮未启用学术检索模式。"}
${contextPacket}

请采用资深教育研究者、理论综述作者、方法审稿人和文献导航员的思考方式。你的任务不是生成百科式相关词，而是帮助研究者构建一张“可追溯、可核验、可继续读文献”的理论图谱。

必须同时完成四件事：
1. 概念定位：澄清定义、边界、相近/混淆概念，以及所属理论传统；
2. 理论谱系：识别奠基文献、关键学者、理论转向、竞争理论或批判传统；
3. 证据结构：区分系统综述、经典理论、近期实证、测量工具、方法争议、证据强弱；
4. 研究导航：说明每个节点如何帮助用户形成研究问题、理论框架、变量模型、方法选择或文献阅读路径。

对教育研究优先追问：学习者、教师、家庭、课堂、学校、组织、制度、政策、文化与公平伦理。对非教育概念可以寻找教育研究桥梁，但相关性不足时不要硬套教育术语。

先产生候选概念，再按以下原则筛选：理论中心性 20%、文献证据质量 20%、研究可操作性 18%、解释增益 16%、教育情境价值 14%、跨域桥梁与新颖性 12%。惩罚泛泛相关、脱离当前路径、只是流行词、证据薄弱、边界混乱、与已有节点重复、认知负荷过高的概念。

四个 branch 的含义固定为：
- history：理论与谱系——定义边界、概念史、代表学者、理论转向；
- mechanism：构念与机制——核心构念、变量关系、因果路径、中介调节、相邻与对立概念；
- evidence：证据与方法——操作化、测量工具、研究设计、证据一致性、效度、偏差与争议；
- application：情境与实践——教育层级、人群场域、文化政策、实施、公平、伦理与实践。
branch 必须按节点在知识结构中的认识论功能分类，而不是按论文题名或表面关键词分类：前因、预测变量、中介和调节归 mechanism；量表、访谈、研究设计、证据综合和方法局限归 evidence；课堂、学校、政策、干预和实施场景归 application；理论源流与概念转向才归 history。

role 只能使用这些值之一：origin, classic_text, turning_point, competing_theory, construct, antecedent, outcome, mediator, moderator, boundary_condition, measurement, method, systematic_review, validity_threat, setting, population, intervention, policy, equity_ethics。
edgeType 只能使用这些值之一：originates_from, extends, critiques, operationalizes, measures, predicts, mediates, moderates, contrasts_with, applies_to, contextualizes, methodologically_depends_on。
evidenceStatus.supportLevel 只能使用：strong, moderate, emerging, contested, insufficient。
evidenceStatus.basis 只能使用：systematic_review, classic_theory, empirical, metadata_only, model_inference。

只输出一个 JSON 对象，不要 Markdown。严格使用这个结构：
{
  "canonicalName": "消歧后的规范概念名",
  "domainLabel": "2到8字领域名",
  "summary": "80到140字，给出定义、位置和重要边界；涉及理论、人物或史实时须有来源",
  "summarySourceIds": ["lit-1"],
  "evidenceStatus": {"supportLevel":"moderate", "basis":"systematic_review|classic_theory|empirical|metadata_only|model_inference", "caveat":"证据限制或待核实点", "sourceIds":["lit-1"]},
  "researchUse": {"whyItMatters":"它为什么对研究者重要", "possibleUse":"可用于理论框架/变量选择/方法设计/文献综述/研究问题生成", "nextReadingPriority":"high|medium|low"},
  "conceptBoundary": {
    "includes": ["这个概念包含什么，最多6条"],
    "excludes": ["不应该混入什么，最多6条"],
    "confusableWith": [{"name":"容易混淆的概念", "difference":"关键差异", "sourceIds":["lit-1"]}]
  },
  "theoryLineage": [{
    "stage":"奠基/发展/转向/当代争议",
    "conceptualMove":"这个阶段解决或改变了什么理论问题",
    "keyScholars":["作者或学派"],
    "influence":"它如何影响后续研究",
    "representativeSourceIds":["lit-1"]
  }],
  "keyPoints": [{"text":"关键要点，每条20到45字", "sourceIds":["lit-1"]}],
  "timeline": [{"time":"时期", "event":"可核实的关键变迁", "sourceIds":["lit-1"]}],
  "debate": [{"title":"争议标题", "body":"争议或使用边界", "sourceIds":["lit-2"]}],
  "selected": [{
    "name":"概念名",
    "relation":"2到6字关系类型",
    "edgeType":"受控 edgeType 值",
    "branch":"history|mechanism|evidence|application 四选一",
    "role":"受控 role 值",
    "reason":"为什么它能帮助理解当前根概念路径",
    "researchUse":{"whyItMatters":"为什么对研究者重要", "possibleUse":"理论框架/变量模型/方法设计/阅读路径中的用途", "nextReadingPriority":"high|medium|low"},
    "evidenceStatus":{"supportLevel":"strong|moderate|emerging|contested|insufficient", "basis":"systematic_review|classic_theory|empirical|metadata_only|model_inference", "caveat":"证据限制", "sourceIds":["lit-1"]},
    "conceptBoundary":{"includes":[], "excludes":[], "confusableWith":[]},
    "score": 86,
    "importance": 5,
    "relationStrength": 92,
    "summary":"40到80字的概念说明",
    "sourceIds":["lit-1"]
  }],
  "deferred": [{"name":"暂缓概念", "score":45, "reason":"为什么此轮不展开", "whenUseful":"什么时候再展开"}],
  "nextReadingPath": [{"purpose":"先理解定义/再看经典/再看综述/再看方法争议", "note":"为什么这样读", "sourceIds":["lit-1"]}],
  "researchQuestionSeeds": [{"question":"可发展的研究问题", "derivedFromPath":["根概念","节点A","节点B"], "methodHint":"可能的方法或数据", "sourceIds":["lit-1"]}],
  "verificationQueries": ["3到5条用于外部检索核实的查询语句"],
  "references": []
}

${selectionRule} deferred 给 6个。theoryLineage 给 3到5段，nextReadingPath 给 3到5步，researchQuestionSeeds 给 2到4个。importance 与 relationStrength 必须独立判断：一个概念可能学术上重要但与当前父概念关系较弱，也可能直接相关但学术层级较低。references 必须保持空数组，参考文献由服务器注入。

引用铁律：
1. 每一条涉及理论、关键人物、历史变迁、争议或研究结论的陈述都必须通过 sourceIds 指向文献包中的 id。
2. 具体研究结论优先使用 evidenceBasis 为 abstract 的来源；metadata-only 只能证明书目存在与研究主题，不足以证明论文的具体结论。
3. 系统综述、奠基经典、近期权威与领域核心来源的身份必须依据 categories，不得仅凭题名或印象自行判定。
4. 若文献包不足以支持陈述，正文明确写“待阅读全文核实”，sourceIds 为空。
5. categories 含 preprint 的 arXiv 来源必须明确视为预印本，不能描述成已经同行评议或权威定论。
6. 不得编造作者、题名、年份、期刊、出版社、DOI、URL 或文献 id。${evidencePacket}`;

      const rawResult = await callDeepSeekJson({
        baseUrl,
        apiKey,
        model,
        system: "你是一位资深教育研究者、理论综述作者、方法审稿人与知识图谱架构师。你的首要目标是帮助研究者追踪理论脉络、厘清概念边界、判断证据强弱，并形成可继续阅读和发展研究问题的路径。先尊重检索证据，再组织理论、构念、方法与情境；区分相关、预测、调节、中介和因果，证据不足时主动降低断言强度。",
        prompt,
        onUsage: (usage) => usageEvents.push(usage),
      });
      const quotaLimitedResult = trimSelectedForQuota(rawResult, aiUser.aiQuota?.remainingChildNodes);
      const result = academicCorpus.references.length
        ? bindRetrievedReferences(
          quotaLimitedResult,
          await verifyRetrievedReferences(academicCorpus.references, crossrefMailto),
          { ...academicCorpus.retrievalAudit, searchPlan },
        )
        : await verifyReferences(quotaLimitedResult, crossrefMailto);
      const childNodes = Array.isArray(result.selected) ? result.selected.length : 0;
      const account = await accountApi.recordAiUsage(aiUser.id, {
        action: expansion ? "expansion" : "generation",
        childNodes,
        usage: addUsageTotals(usageEvents),
      });
      sendJson(response, 200, {
        model,
        academicMode: Boolean(academicCorpus.references.length),
        expansionContext,
        result,
        account,
      });
    } catch (error) {
      sendJson(response, 500, { error: error.message || "概念生成失败" });
    }
  };


  const verifySectionHandler = async (request, response) => {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "只支持 POST 请求" });
      return;
    }
    if (!apiKey) {
      sendJson(response, 503, {
        error: "尚未配置 DEEPSEEK_API_KEY",
        setup: "复制 .env.example 为 .env.local，填入密钥后重启服务。",
      });
      return;
    }

    try {
      const usageEvents = [];
      const { section, node = {}, rootConcept = {}, model: requestedModel } = await readJsonBody(request);
      if (!SECTION_LABELS[section]) {
        sendJson(response, 400, { error: "只支持谱系、历史、争议三个章节的学术核实" });
        return;
      }
      const nodeLabel = safePromptText(node.label, 120);
      if (!nodeLabel) {
        sendJson(response, 400, { error: "缺少需要核实的节点名称" });
        return;
      }
      const model = availableModels.includes(requestedModel) ? requestedModel : defaultModel;
      const aiUser = await accountApi.requireAiAccess(request, response, { action: "verification", requestedChildNodes: 0 });
      if (!aiUser) return;
      const rootLabel = safePromptText(rootConcept.label, 120) || nodeLabel;
      const sectionItems = sectionItemsForPrompt(section, node).slice(0, 10);
      const sectionLabel = SECTION_LABELS[section];
      const searchPlan = await callDeepSeekJson({
        baseUrl,
        apiKey,
        model,
        system: "你是学术数据库检索策略助手，只负责把待核实章节改写成高质量检索式。",
        temperature: 0,
        onUsage: (usage) => usageEvents.push(usage),
        prompt: `请为知识图谱中的一个章节生成学术检索计划。只输出 JSON：
{
  "canonicalName": "节点规范名",
  "primarySearchTerm": "英文数据库检索式，优先包含核心概念、章节主题和必要领域限定",
  "aliases": ["英文同义词、经典术语或缩写，最多6个"],
  "fieldHint": "可能领域",
  "ambiguityNote": "如何避免同名歧义"
}
根概念：${rootLabel}
当前节点：${nodeLabel}
章节：${sectionLabel}
节点摘要：${safePromptText(node.summary, 420)}
待核实条目：${JSON.stringify(sectionItems)}
要求：检索式应优先找到系统综述、奠基经典、近期权威研究和核心期刊论文；不要输出论文、作者或 DOI。`,
      });
      const academicCorpus = await retrieveAcademicSources({
        concept: `${rootLabel} ${nodeLabel} ${sectionLabel}`,
        primarySearchTerm: searchPlan?.primarySearchTerm || `${rootLabel} ${nodeLabel}`,
        aliases: searchPlan?.aliases,
        semanticScholarApiKey,
        openAlexApiKey,
        politeEmail: openAlexMailto,
      });
      const references = await verifyRetrievedReferences(academicCorpus.references, crossrefMailto);
      const rawResult = references.length
        ? await callDeepSeekJson({
          baseUrl,
          apiKey,
          model,
          system: "你是严谨的学术证据核实助手。你只能根据给定文献包给章节条目补充 sourceIds，不能编造来源。",
          temperature: 0,
          onUsage: (usage) => usageEvents.push(usage),
          prompt: `请判断哪些检索到的文献可以支持当前知识图谱章节中的具体条目。只输出 JSON：
{
  "items": [{"index": 0, "sourceIds": ["lit-1"], "evidenceNote": "这些来源支持或限制该条目的原因"}],
  "verificationQueries": ["可继续外部复核的检索式"]
}
根概念：${rootLabel}
当前节点：${nodeLabel}
章节：${sectionLabel}
待核实条目：${JSON.stringify(sectionItems)}
文献包：${JSON.stringify(sourcesForPrompt(references))}
规则：
1. sourceIds 只能使用文献包里的 id。
2. metadata-only 来源只能证明主题相关，不得支撑具体结论；具体结论优先使用 abstract 来源。
3. 如果没有足够证据，sourceIds 为空，并在 evidenceNote 写明需要阅读全文核实。
4. 不改写原章节，只补充可追踪证据。`,
        })
        : { items: [], verificationQueries: [searchPlan?.primarySearchTerm].filter(Boolean) };
      const sectionPatch = cleanSectionVerificationResult(rawResult, references, section);
      const account = await accountApi.recordAiUsage(aiUser.id, {
        action: "verification",
        childNodes: 0,
        usage: addUsageTotals(usageEvents),
      });
      sendJson(response, 200, {
        section,
        model,
        searchPlan,
        references,
        retrievalAudit: { ...academicCorpus.retrievalAudit, searchPlan },
        sectionPatch,
        account,
      });
    } catch (error) {
      sendJson(response, 500, { error: error.message || "学术核实失败" });
    }
  };

  const statusHandler = (request, response) => {
    sendJson(response, 200, {
      configured: Boolean(apiKey),
      defaultModel,
      availableModels,
      academicRetrieval: {
        defaultEnabled: false,
        providers: ["Semantic Scholar", "arXiv", "Crossref", ...(openAlexApiKey ? ["OpenAlex"] : [])],
        openAlexConfigured: Boolean(openAlexApiKey),
      },
    });
  };

  const attach = (server) => {
    server.middlewares.use(accountApi);
    server.middlewares.use((request, response, next) => {
      const pathname = decodeURIComponent(new URL(request.url || "/", "http://localhost").pathname);
      const normalizedPathname = appBasePrefix && pathname.startsWith(`${appBasePrefix}/`)
        ? pathname.slice(appBasePrefix.length) || "/"
        : pathname;
      if (normalizedPathname === "/api/concepts") return conceptHandler(request, response);
      if (normalizedPathname === "/api/verify-section") return verifySectionHandler(request, response);
      if (normalizedPathname === "/api/model-status") return statusHandler(request, response);
      return next();
    });
  };

  return {
    name: "deepseek-local-proxy",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const basePath = normalizeBasePath(env.APP_BASE_PATH || (mode === "production" ? "/explore/" : "/"));
  const allowedHosts = ["www.edudatachat.com", "edudatachat.com", "62.234.72.143"];
  return {
    base: basePath,
    optimizeDeps: {
      include: ["react", "react-dom/client"],
    },
    server: {
      allowedHosts,
      warmup: {
        clientFiles: ["./src/main.jsx"],
      },
    },
    preview: {
      allowedHosts,
    },
    plugins: [react(), deepseekProxy(env, { basePath })],
  };
});
