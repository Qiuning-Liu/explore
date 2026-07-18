# Design QA

## Comparison target

- Source visual truth:
  - `/Users/qiuning/Desktop/INTP无限延伸画布/audit/01-star-map.png`
  - `/Users/qiuning/Desktop/INTP无限延伸画布/audit/02-detail-panel.png`
- Rendered implementation:
  - `/Users/qiuning/Desktop/INTP无限延伸画布/knowledge-atlas-prototype/screenshots/11-save-citations.png`
- Full-view comparison evidence:
  - `/Users/qiuning/Desktop/INTP无限延伸画布/knowledge-atlas-prototype/qa/full-comparison-v3.png`
- Focused panel comparison evidence:
  - `/Users/qiuning/Desktop/INTP无限延伸画布/knowledge-atlas-prototype/qa/panel-comparison-v3.png`

## Viewport and state

- Source graph: 1378 × 1322, MBTI/Jung sample.
- Source reading layer: 672 × 1304, Jung history state.
- Implementation: 1055 × 994 application-browser viewport, “社会认同理论” saved graph, one manually added child, APA reference tab open.

Content and aspect ratios differ; comparison focuses on the established visual language, graph readability, reading-layer hierarchy, control density, and reference presentation.

## Findings

- No actionable P0, P1, or P2 findings remain.
- [P3] Long APA references produce dense cards in the narrow reading layer.
  - Evidence: the cards remain readable and scroll correctly, but book-chapter entries can occupy substantial vertical space.
  - Follow-up: add collapsed one-line citation cards with an expand affordance when the bibliography becomes larger.
- [P3] Third-ring graphs will still need automatic label collision handling.
  - Evidence: the current nine-node root view is clean; previous sixteen-node states already approached the density limit.
  - Follow-up: introduce semantic label suppression or a collision-aware graph engine in a later iteration.

## Required fidelity surfaces

- Fonts and typography: the Songti-style display face, restrained sans-serif controls, gold section labels, and large reading-layer heading preserve the scholarly tone. APA cards use smaller system type but remain legible.
- Spacing and layout rhythm: the graph and fixed reading layer remain clearly separated. Save state, rationale, reset, collapse, and zoom controls occupy distinct levels without covering nodes.
- Colors and visual tokens: deep navy, warm gold, teal, muted violet, and subtle borders remain consistent. Verified Crossref sources use teal; unverified sources use gold to avoid false certainty.
- Image quality and asset fidelity: the local raster starfield remains sharp. No decorative source asset was replaced with inline SVG, emoji, placeholder art, or improvised icons.
- Copy and content: “已保存”, “参考文献”, “Crossref 已核验”, and “待核实” make persistence and evidence status explicit without long instructions in the main canvas.
- Interactions: generation creates an unsaved draft; “我的图谱” count does not change until save; save changes the state and count; manual child creation adds a ghost node; reference tab exposes APA entries and source links.
- Accessibility: save and add-child controls have text names, the child input has a label, reference links are keyboard reachable, graph nodes retain keyboard focus, and status changes use a live region.

## Patches made during QA

- Changed new graphs from auto-saved records to explicit drafts.
- Added a saved/draft field and backend-ready ownership/sync metadata.
- Added an unsaved-draft decision dialog before generating another graph.
- Added contextual manual child-node creation.
- Added source IDs to summaries, key points, history, debates, candidate nodes, and relationships.
- Added APA 7 candidate formatting, strict Crossref metadata matching, serial requests, 429 retry handling, and visible unverified states.
- Prevented title-only Crossref matches from treating reviews as the cited original work by requiring title, first-author, year, and type compatibility.

## Verification evidence

- Production build completed successfully.
- Live DeepSeek test for “社会认同理论”: 7 references, 4 Crossref-verified, 3 explicitly unverified; all 8 selected concepts had source IDs.
- Browser flow: library count stayed at 3 before save and became 4 after save; “身份复杂性” was added manually as a child node; APA reference panel rendered and exposed DOI links.

## Verification gaps

- Crossref metadata matching verifies bibliographic identity, not whether the cited work semantically supports each generated sentence. Production should add retrieval and passage-level claim checking.
- User login, server-side ownership, cloud sync, and GitHub deployment are intentionally deferred; the proposed architecture is documented separately.

## Latest academic-retrieval pass — 2026-07-03

- Functional scope added: Semantic Scholar, arXiv, Crossref, optional OpenAlex, explicit academic/model-only toggle, retrieval audit, evidence-basis labels, literature-category badges, and arXiv preprint labeling.
- Production build passed after the changes.
- Live end-to-end API test for “强化学习” returned 14 references: 4 systematic-review candidates, 4 foundational works, 4 recent formal works, 3 topic-leading-source candidates, and 3 arXiv preprints (categories overlap after DOI/title deduplication).
- Eleven records matched Crossref metadata; the three unmatched arXiv records remained visibly marked as preprints rather than being promoted to verified journal articles.
- DeepSeek returned exactly 8 selected concepts and every selected concept retained at least one server-issued source ID.
- The implementation screenshot for this latest state could not be captured because the in-app browser connection repeatedly timed out while listing DOM and taking a screenshot. The previous visual comparison remains valid for the unchanged graph and panel system, but it does not prove the newest search toggle and retrieval-audit cards render without visual regression.
- Required follow-up: refresh the existing local preview, generate an academic graph, open “参考文献”, and capture the search header plus retrieval-audit cards for a final visual comparison.

## Education-research density pass — 2026-07-03

- Source visual truth: `/Users/qiuning/Desktop/INTP无限延伸画布/audit/01-star-map.png`
- Implementation screenshot: `/Users/qiuning/Desktop/INTP无限延伸画布/knowledge-atlas-prototype/screenshots/14-education-research-final.png`
- Full-view comparison evidence: `/Users/qiuning/Desktop/INTP无限延伸画布/knowledge-atlas-prototype/qa/education-density-comparison.png`
- Viewport: 1198 × 994 application-browser viewport.
- State: isolated localhost origin, “教师能动性” academic graph, 15 generated child nodes, root selected, reading layer collapsed.
- Focused-region comparison: not required for this pass because the changed surface is the full graph distribution; node circles, labels, branch headings, line weights, and top controls are legible at the captured viewport.

### Findings

- No actionable P0, P1, or P2 findings remain.
- [P3] A third expansion ring will still need collision-aware layout or selective label suppression; the current first ring is readable but uses most of the available quadrant capacity.

### Required fidelity surfaces

- Fonts and typography: the Songti-style concept title and restrained sans-serif graph labels preserve the original scholarly star-map tone. Longer research-branch hints remain legible without dominating node labels.
- Spacing and layout rhythm: fifteen child nodes occupy four balanced quadrants with three to five nodes each. Root labels no longer trigger a central pile-up of fifteen relation labels.
- Colors and visual tokens: existing gold, teal, violet, and green branch colors remain unchanged; the new hierarchy is communicated through radius and line width rather than new colors.
- Image quality and asset fidelity: the existing deep-space raster remains sharp and unchanged; no source visual asset was replaced or approximated.
- Copy and content: branch labels now read “理论与谱系 / 构念与机制 / 证据与方法 / 情境与实践”, matching the education-research framing.
- Interaction and accessibility: tooltips and accessible names expose importance and relation strength; nodes remain draggable and keyboard focusable.

### Patches made during this pass

- Raised root output from a fixed eight nodes to 12–16, with at least three nodes per branch; deeper expansion uses 8–12.
- Added independently generated `importance` and `relationStrength` values.
- Mapped node radius to combined importance/strength and edge width to relation strength.
- Expanded layout slots from two to five per branch.
- Hid relation labels while the root is selected and moved “打开阅读层” into the action row to remove visual collisions.

### Verification evidence

- Live “教师能动性” API test: 15 nodes; branch distribution 3 / 5 / 3 / 4; zero missing importance fields, zero missing relation-strength fields, and zero unsourced selected nodes.
- Browser render: 16 visible graph nodes including the root; child radius range 14.19–18 px; edge width range 1.88–2.52 px; zero root-level relation-label collisions.
- Production build completed successfully.

final result: passed
