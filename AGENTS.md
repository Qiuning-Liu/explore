# Prototype Instructions

Run the local server yourself and open the preview in the in-app browser. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

## Prototype-specific design decisions

- Preserve the supplied deep-navy, restrained, scholarly “knowledge star map” visual language.
- The default home is an empty starting point. Never force-open MBTI or any other demo concept.
- Each successful concept search creates a separate local draft. Search results enter the canvas directly rather than appearing in a detached result modal.
- A draft enters “我的图谱” only after the user explicitly chooses “保存图谱”. Collapsing a draft must not silently discard it.
- Users can add a named child node under any selected node. User-created nodes contain no generated factual claims until explicitly expanded.
- Every AI-generated factual claim about theories, literature, people, history, evidence, or controversy must link to source IDs. References use APA 7 candidate formatting; Crossref-matched metadata is distinguished from unverified references, and uncertain claims are marked “待核实”.
- Academic retrieval is the default. A concept is disambiguated into database search terms, then grounded in Semantic Scholar and Crossref records, with OpenAlex available when its API key is configured.
- Search arXiv on every academic query. Keep arXiv records visibly labeled as preprints; never imply that arXiv presence alone means peer review or authoritative consensus, and prefer a matched DOI journal version when available.
- Prefer systematic reviews, foundational/highly cited older works, influential recent works, and topic-leading venues. Keep those categories visible and explain that topic-leading venues are a retrieval heuristic rather than a universal core-journal list.
- Abstract-backed evidence and metadata-only records must remain visibly distinct. Metadata-only records may establish bibliographic existence and topical relevance, but cannot support substantive claims about findings.
- Past saved graphs live in “我的图谱”; users can collapse the current graph, return home, and reopen any saved root concept.
- Users choose `deepseek-v4-flash` or `deepseek-v4-pro` beside the search input. Flash is positioned as the quick everyday option; Pro as the deeper complex-concept option.
- The DeepSeek key stays server-side in `.env.local`; no secret is stored in browser state or bundled client code.
- Progressive ghost nodes remain, but local exploration is organized into four semantic branches: history, mechanism, evidence, and application.
- Present those branches to users as “理论与谱系 / 构念与机制 / 证据与方法 / 情境与实践”. This is the default senior-education-researcher frame: clarify boundaries and lineage, model constructs and mechanisms, inspect operationalization and methods, then test transfer across learners, institutions, policy, culture, equity, and implementation.
- A root concept should normally expose 12–16 selected concepts, with at least three in each branch and up to five only when evidence and explanatory value justify it. Deeper expansions should be more restrained at 8–12 nodes.
- Node radius encodes a combination of academic importance and direct relation strength; edge width encodes relation strength. These values must be separately generated and persisted instead of treating rank score as the only visual signal.
- Dense graphs use a dynamic force-relaxation layer after the AntV initial layout: semantic branch targets, link springs, label-aware collision radius, and manual drag anchors should work together so nodes keep avoiding overlap as the graph grows.
- Nodes must preserve research-grade metadata: controlled role, controlled edge type, evidence status, concept boundary, research use, theory lineage, next reading path, and research question seeds. Do not collapse these back into a single free-text summary.
- Concept expansion is a theory-navigation task, not a generic encyclopedia task: every selected node should help the user trace a theoretical lineage, inspect operationalization/evidence, or form a research question.
- Evidence status must remain visible to users. Distinguish systematic review, classic theory, empirical evidence, metadata-only support, and model inference; weak or contested support must be explicitly labeled.
- Clicking a ghost node asks the selected DeepSeek model for its next ring and merges the result into the same graph.
- Nodes remain manually draggable, and per-graph positions are persisted locally.
- The product has three semantic zoom modes: understand a concept, view domains, and view the user's explored knowledge territory.
- A concept is not selected merely because it is associated. Selection must maximize explanatory value and role coverage while penalizing redundancy, distance, ambiguity, weak evidence, and cognitive overload.
- Keep graph records backend-ready with schema version, owner id, saved/draft state, timestamps, provenance, source metadata, and claim-to-source links. Saved graphs are account-scoped through the local Node account API; unsaved drafts must not be written to backend storage.
- Current authentication is a pragmatic self-hosted transition layer: email/password with scrypt password hashes, HttpOnly SameSite cookies, session-token hashes, and JSON file storage under `ACCOUNT_DATA_DIR`. Treat this as deployable for small-scale Tencent Cloud validation, but plan a later SQLite/PostgreSQL migration before broader multi-user use.
- Production deployment target is the existing domain subdirectory `https://www.edudatachat.com/explore/`, not a new subdomain and not the domain root. Keep Vite `base` and frontend API URLs compatible with `APP_BASE_PATH=/explore/`; local dev can continue to use `/`.
