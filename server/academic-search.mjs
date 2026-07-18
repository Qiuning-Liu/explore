const CURRENT_YEAR = new Date().getUTCFullYear();
const RECENT_FROM_YEAR = CURRENT_YEAR - 5;

function compactText(value = "") {
  return String(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDoi(value = "") {
  return String(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim();
}

function normalizeTitle(value = "") {
  return compactText(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function uniqueBy(items, keyFor) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFor(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function authorLabel(author = {}) {
  return author.name || [author.given, author.family].filter(Boolean).join(" ") || "";
}

function apaCandidate(item) {
  const authors = item.authors?.length ? item.authors.join(", ") : "作者待核实";
  const year = item.year || "n.d.";
  const venue = item.containerTitle || "来源待核实";
  const doi = item.doi ? ` https://doi.org/${item.doi}` : "";
  return `${authors} (${year}). ${item.title}. ${venue}.${doi}`.replace(/\.\./g, ".").trim();
}

async function fetchJson(url, { headers = {}, timeout = 12000, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
      if (response.status === 429 && attempt < retries) {
        const retryAfter = Number(response.headers.get("retry-after"));
        await new Promise((resolve) => setTimeout(resolve, Number.isFinite(retryAfter) ? retryAfter * 1000 : 1000 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }
  throw lastError || new Error("学术数据库请求失败");
}

async function fetchText(url, { headers = {}, timeout = 16000, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
      if (response.status === 429 && attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 3000 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 3000 * (attempt + 1)));
    }
  }
  throw lastError || new Error("学术数据库请求失败");
}

function semanticScholarWork(item, retrievalQuery) {
  const doi = normalizeDoi(item?.externalIds?.DOI);
  const journalName = item?.journal?.name || item?.publicationVenue?.name || item?.venue || "";
  return {
    sourceRecordId: item.paperId,
    sourceIndex: "Semantic Scholar",
    retrievalQuery,
    title: compactText(item.title),
    authors: (item.authors || []).map(authorLabel).filter(Boolean),
    year: item.year || item.publicationDate?.slice(0, 4) || null,
    publicationDate: item.publicationDate || null,
    containerTitle: compactText(journalName),
    doi: doi || undefined,
    url: doi ? `https://doi.org/${doi}` : item.url,
    abstract: compactText(item.abstract).slice(0, 1800),
    citationCount: Number(item.citationCount) || 0,
    influentialCitationCount: Number(item.influentialCitationCount) || 0,
    publicationTypes: item.publicationTypes || [],
    fieldsOfStudy: item.fieldsOfStudy || [],
    openAccessUrl: item.openAccessPdf?.url || undefined,
  };
}

async function searchSemanticScholar(query, apiKey) {
  const params = new URLSearchParams({
    query,
    limit: "80",
    fields: "paperId,title,abstract,authors,year,citationCount,influentialCitationCount,referenceCount,url,externalIds,venue,publicationVenue,publicationTypes,publicationDate,journal,fieldsOfStudy,openAccessPdf",
  });
  const headers = apiKey ? { "x-api-key": apiKey } : {};
  const payload = await fetchJson(`https://api.semanticscholar.org/graph/v1/paper/search?${params}`, { headers, retries: 3 });
  return (payload.data || []).map((item) => semanticScholarWork(item, query)).filter((item) => item.title);
}

function crossrefYear(item) {
  return item?.issued?.["date-parts"]?.[0]?.[0]
    || item?.published?.["date-parts"]?.[0]?.[0]
    || item?.["published-print"]?.["date-parts"]?.[0]?.[0]
    || item?.["published-online"]?.["date-parts"]?.[0]?.[0]
    || null;
}

function crossrefWork(item, retrievalQuery) {
  const doi = normalizeDoi(item.DOI);
  return {
    sourceRecordId: doi || item.URL,
    sourceIndex: "Crossref",
    retrievalQuery,
    title: compactText(Array.isArray(item.title) ? item.title[0] : item.title),
    authors: (item.author || []).map(authorLabel).filter(Boolean),
    year: crossrefYear(item),
    publicationDate: null,
    containerTitle: compactText(Array.isArray(item["container-title"]) ? item["container-title"][0] : item["container-title"]),
    publisher: item.publisher,
    doi: doi || undefined,
    url: doi ? `https://doi.org/${doi}` : item.URL,
    abstract: compactText(item.abstract).slice(0, 1800),
    citationCount: Number(item["is-referenced-by-count"]) || 0,
    influentialCitationCount: 0,
    publicationTypes: item.type ? [item.type] : [],
    fieldsOfStudy: [],
  };
}

async function searchCrossref(query, mailto) {
  const params = new URLSearchParams({
    "query.bibliographic": query,
    rows: "80",
    filter: "type:journal-article",
    select: "DOI,title,author,issued,published,published-print,published-online,container-title,publisher,URL,abstract,is-referenced-by-count,type",
  });
  if (mailto) params.set("mailto", mailto);
  const headers = { "User-Agent": mailto ? `KnowledgeAtlas/0.2 (mailto:${mailto})` : "KnowledgeAtlas/0.2" };
  const payload = await fetchJson(`https://api.crossref.org/works?${params}`, { headers });
  return (payload?.message?.items || []).map((item) => crossrefWork(item, query)).filter((item) => item.title);
}

function decodeXml(value = "") {
  return String(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmlTag(xml, tag) {
  return decodeXml(xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] || "");
}

function arxivWork(entry, retrievalQuery) {
  const idUrl = compactText(xmlTag(entry, "id"));
  const arxivId = idUrl.replace(/^https?:\/\/arxiv\.org\/abs\//i, "").replace(/v\d+$/i, "");
  const published = compactText(xmlTag(entry, "published"));
  const doi = normalizeDoi(xmlTag(entry, "arxiv:doi"));
  const journalRef = compactText(xmlTag(entry, "arxiv:journal_ref"));
  const authors = [...entry.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)]
    .map((match) => compactText(decodeXml(match[1])))
    .filter(Boolean);
  const categories = [...entry.matchAll(/<category[^>]*term=["']([^"']+)["'][^>]*\/?\s*>/gi)].map((match) => match[1]);
  return {
    sourceRecordId: arxivId,
    sourceIndex: "arXiv",
    retrievalQuery,
    title: compactText(xmlTag(entry, "title")),
    authors,
    year: published ? Number(published.slice(0, 4)) : null,
    publicationDate: published ? published.slice(0, 10) : null,
    containerTitle: journalRef || "arXiv",
    doi: doi || undefined,
    url: idUrl || `https://arxiv.org/abs/${arxivId}`,
    preprintUrl: idUrl || `https://arxiv.org/abs/${arxivId}`,
    abstract: compactText(xmlTag(entry, "summary")).slice(0, 1800),
    citationCount: 0,
    influentialCitationCount: 0,
    publicationTypes: ["preprint"],
    fieldsOfStudy: categories,
  };
}

async function searchArxiv(query) {
  const escaped = String(query).replace(/["():]/g, " ").replace(/\s+/g, " ").trim();
  const params = new URLSearchParams({
    search_query: `all:\"${escaped}\"`,
    start: "0",
    max_results: "40",
    sortBy: "relevance",
    sortOrder: "descending",
  });
  const xml = await fetchText(`https://export.arxiv.org/api/query?${params}`, {
    headers: { "User-Agent": "KnowledgeAtlas/0.2 (academic concept mapping)" },
    retries: 1,
  });
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)]
    .map((match) => arxivWork(match[1], query))
    .filter((item) => item.title);
}

function openAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const words = [];
  Object.entries(invertedIndex).forEach(([word, positions]) => {
    (positions || []).forEach((position) => { words[position] = word; });
  });
  return compactText(words.join(" ")).slice(0, 1800);
}

function openAlexWork(item, retrievalQuery) {
  const doi = normalizeDoi(item.doi);
  const source = item.primary_location?.source;
  return {
    sourceRecordId: item.id,
    sourceIndex: "OpenAlex",
    retrievalQuery,
    title: compactText(item.title),
    authors: (item.authorships || []).map((authorship) => authorship.author?.display_name).filter(Boolean),
    year: item.publication_year || null,
    publicationDate: item.publication_date || null,
    containerTitle: compactText(source?.display_name),
    doi: doi || undefined,
    url: doi ? `https://doi.org/${doi}` : item.primary_location?.landing_page_url || item.id,
    abstract: openAlexAbstract(item.abstract_inverted_index),
    citationCount: Number(item.cited_by_count) || 0,
    influentialCitationCount: 0,
    publicationTypes: item.type ? [item.type] : [],
    fieldsOfStudy: (item.topics || []).slice(0, 4).map((topic) => topic.display_name).filter(Boolean),
    openAccessUrl: item.best_oa_location?.pdf_url || undefined,
  };
}

async function searchOpenAlex(query, apiKey, mailto) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    api_key: apiKey,
    search: query,
    "per-page": "80",
    filter: "is_retracted:false",
    select: "id,doi,title,publication_year,publication_date,type,cited_by_count,authorships,primary_location,best_oa_location,topics,abstract_inverted_index",
  });
  if (mailto) params.set("mailto", mailto);
  const payload = await fetchJson(`https://api.openalex.org/works?${params}`, { retries: 2 });
  return (payload.results || []).map((item) => openAlexWork(item, query)).filter((item) => item.title);
}

function reviewLike(item) {
  const types = (item.publicationTypes || []).join(" ").toLocaleLowerCase();
  return /(review|meta-analysis|meta analysis)/i.test(types)
    || /(systematic review|meta-analysis|meta analysis|scoping review|umbrella review|research synthesis|系统综述|系統綜述|元分析|荟萃分析)/i.test(item.title);
}

function venueInfluence(items) {
  const venues = new Map();
  items.forEach((item) => {
    if (item.sourceIndex === "arXiv") return;
    const venue = item.containerTitle?.trim();
    if (!venue) return;
    const key = venue.toLocaleLowerCase();
    const current = venues.get(key) || { name: venue, count: 0, citationSignal: 0 };
    current.count += 1;
    current.citationSignal += Math.log10(1 + item.citationCount);
    venues.set(key, current);
  });
  return [...venues.values()]
    .filter((venue) => venue.count >= 2)
    .sort((a, b) => (b.count * 2 + b.citationSignal) - (a.count * 2 + a.citationSignal))
    .slice(0, 5);
}

function rankAndBucket(items) {
  const deduped = uniqueBy(items, (item) => item.doi ? `doi:${item.doi.toLocaleLowerCase()}` : `title:${normalizeTitle(item.title)}`);
  const reviews = deduped.filter(reviewLike).sort((a, b) => {
    const peerReviewedDelta = Number(a.sourceIndex === "arXiv") - Number(b.sourceIndex === "arXiv");
    return peerReviewedDelta || b.citationCount - a.citationCount;
  });
  const classics = deduped
    .filter((item) => item.sourceIndex !== "arXiv" && Number(item.year) && Number(item.year) <= CURRENT_YEAR - 10)
    .sort((a, b) => b.citationCount - a.citationCount);
  const recent = deduped
    .filter((item) => item.sourceIndex !== "arXiv" && Number(item.year) >= RECENT_FROM_YEAR)
    .sort((a, b) => (b.influentialCitationCount * 4 + b.citationCount) - (a.influentialCitationCount * 4 + a.citationCount));
  const leadingVenues = venueInfluence(deduped);
  const venueNames = new Set(leadingVenues.map((venue) => venue.name.toLocaleLowerCase()));
  const venueWorks = deduped
    .filter((item) => venueNames.has(item.containerTitle?.toLocaleLowerCase()))
    .sort((a, b) => b.citationCount - a.citationCount);
  const preprints = deduped
    .filter((item) => item.sourceIndex === "arXiv")
    .sort((a, b) => String(b.publicationDate || "").localeCompare(String(a.publicationDate || "")));

  const selections = [
    ...reviews.slice(0, 4).map((item) => ({ ...item, categories: ["systematic-review"] })),
    ...classics.slice(0, 4).map((item) => ({ ...item, categories: ["foundational"] })),
    ...recent.slice(0, 4).map((item) => ({ ...item, categories: ["recent-authoritative"] })),
    ...preprints.slice(0, 3).map((item) => ({ ...item, categories: ["preprint"] })),
    ...venueWorks.slice(0, 3).map((item) => ({ ...item, categories: ["field-leading-source"] })),
  ];

  const merged = new Map();
  selections.forEach((item) => {
    const key = item.doi ? `doi:${item.doi.toLocaleLowerCase()}` : `title:${normalizeTitle(item.title)}`;
    const existing = merged.get(key);
    merged.set(key, existing ? { ...existing, categories: [...new Set([...existing.categories, ...item.categories])] } : item);
  });

  return {
    selected: [...merged.values()].slice(0, 18),
    bucketCounts: {
      systematicReview: reviews.length,
      foundational: classics.length,
      recentAuthoritative: recent.length,
      fieldLeadingSource: venueWorks.length,
      preprint: preprints.length,
    },
    leadingVenues,
    totalCandidates: deduped.length,
  };
}

export async function retrieveAcademicSources({
  concept,
  primarySearchTerm,
  aliases = [],
  semanticScholarApiKey = "",
  openAlexApiKey = "",
  politeEmail = "",
}) {
  const mainQuery = compactText(primarySearchTerm || concept);
  const reviewQuery = `${mainQuery} systematic review meta analysis`;
  const warnings = [];
  const all = [];
  const providers = [];

  try {
    const general = await searchSemanticScholar(mainQuery, semanticScholarApiKey);
    if (!semanticScholarApiKey) await new Promise((resolve) => setTimeout(resolve, 1100));
    const reviews = await searchSemanticScholar(reviewQuery, semanticScholarApiKey);
    all.push(...general, ...reviews);
    providers.push("Semantic Scholar");
  } catch (error) {
    warnings.push(`Semantic Scholar 暂不可用：${error.message}`);
  }

  try {
    all.push(...await searchArxiv(mainQuery));
    providers.push("arXiv");
  } catch (error) {
    warnings.push(`arXiv 暂不可用：${error.message}`);
  }

  if (openAlexApiKey) {
    try {
      all.push(...await searchOpenAlex(mainQuery, openAlexApiKey, politeEmail));
      providers.push("OpenAlex");
    } catch (error) {
      warnings.push(`OpenAlex 暂不可用：${error.message}`);
    }
  } else {
    warnings.push("OpenAlex 未配置 API key，本轮未调用；不影响 Semantic Scholar 与 Crossref 检索。");
  }

  try {
    const [general, reviews] = await Promise.all([searchCrossref(mainQuery, politeEmail), searchCrossref(reviewQuery, politeEmail)]);
    all.push(...general, ...reviews);
    providers.push("Crossref");
  } catch (error) {
    warnings.push(`Crossref 检索暂不可用：${error.message}`);
  }

  const ranked = rankAndBucket(all);
  const references = ranked.selected.map((item, index) => ({
    ...item,
    id: `lit-${index + 1}`,
    apa: apaCandidate(item),
    verified: false,
    verificationProvider: item.sourceIndex,
    evidenceBasis: item.abstract ? "abstract" : "metadata-only",
  }));

  return {
    references,
    retrievalAudit: {
      mode: "academic",
      searchedAt: new Date().toISOString(),
      query: mainQuery,
      aliases: aliases.slice(0, 5),
      reviewQuery,
      providers: [...new Set(providers)],
      candidateCount: ranked.totalCandidates,
      selectedCount: references.length,
      bucketCounts: ranked.bucketCounts,
      leadingVenues: ranked.leadingVenues,
      warnings,
      limitation: "当前为题名、摘要与引文元数据检索；metadata-only 文献不能单独支撑具体研究结论，需阅读全文后复核。",
    },
  };
}

export function sourcesForPrompt(references = []) {
  return references.map((reference) => ({
    id: reference.id,
    categories: reference.categories,
    title: reference.title,
    authors: reference.authors,
    year: reference.year,
    journal: reference.containerTitle,
    doi: reference.doi,
    citationCount: reference.citationCount,
    influentialCitationCount: reference.influentialCitationCount,
    fieldsOfStudy: reference.fieldsOfStudy,
    evidenceBasis: reference.evidenceBasis,
    abstract: reference.abstract || "",
  }));
}
