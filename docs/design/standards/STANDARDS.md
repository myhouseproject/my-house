# my-house – Standards and rules reference (consolidated)

Status: 2026-12-01. Generated from the research notes `01`–`05` and the rule packs in `rules/`. Poland first, then EU / EN.
**Not legal advice.** The platform shows every rule with its legal basis and a confidence badge; rules marked *verify* must be checked against the primary text before they are relied on.

Contents
1. Legal landscape (confirmed WT status)
2. How rule packs work
3. Rule-pack inventory
4. Key rules per domain
5. Drawing and document requirements
6. What changed WT2002 → WT2026 (pack diff)
7. Element catalogue decisions that the packs assume
8. Open questions to verify
9. Sources

---

## 1. Legal landscape

### 1.1 Technical conditions (warunki techniczne, WT) – confirmed status on 2026-12-01

| Code | Act | Status | Used by a project when |
|---|---|---|---|
| **`pl-wt2026`** (default) | Rozporządzenie Ministra Finansów i Gospodarki z dnia 20 listopada 2026 r. w sprawie warunków technicznych, jakim powinny odpowiadać budynki i ich usytuowanie, oraz warunków technicznych użytkowania budynków mieszkalnych – **Dz.U. 2026 poz. 1579** | **Confirmed on the official register** (dziennikustaw.gov.pl/DU/2026/1579). Published 2026-11-30, **in force 2026-12-01** (§395). Later dates: §358 ust. 2 and 4 (solar, non-residential) from 2026-12-31; §358 ust. 3 (solar on residential buildings and carports) from 2029-12-31. EP limit 70 → 63 kWh/(m²·a) and zero-emission sources from 2030-01-01. | Always, unless the project selects WT2002T. |
| **`pl-wt2002t`** (opt-in) | Rozporządzenie Ministra Infrastruktury z 12.04.2002 (t.j. Dz.U. 2022 poz. 1225 z późn. zm.), **wording in force on 2026-09-19/20** | Lost force 2026-09-20/21; applicable only by transitional rules. | (a) **art. 102a–102c Prawo budowlane** (added by Dz.U. 2026 poz. 1161, in force 2026-09-02): investor declaration that PZT + PAB follow WT2002; usable until **2028-03-20** (art. 102b: works needing neither permit nor zgłoszenie; art. 102c: use of existing homes). (b) **§394 WT2026**: applications and proceedings filed before 2026-12-01 continue under WT2002 unless the applicant asks for WT2026. |
| *(gap)* | – | 2026-09-21 … 2026-11-30: no building WT in force; designers relied on art. 102a–c and art. 5 ust. 1 PB. | Projects filed in that window are flagged for manual review (`pb.fact.gap-window`). |

**Value provenance.** WT2026 values in `pl-wt2026.yaml` were extracted from the published text through model-summarised reads and partly from the August 2026 draft (TRIS 2026/28411). Every row therefore keeps its own `confidence`; rows marked *verify* say "verify against final text". The pack header carries `status: in-force` and `default: true`.

Also lapsed on 2026-09-20 together with WT2002: the gas-network WT (Dz.U. 2013 poz. 640 – not covered by art. 102a–c; its distances are kept as *practice* in `landscape.yaml`) and the telecom-power WT (replaced by Dz.U. 2026 poz. 1461, in force 2026-11-06).

### 1.2 Other acts used by the packs

| Act | Reference | Pack |
|---|---|---|
| Prawo budowlane (PB) | t.j. Dz.U. 2026 poz. 524, amended incl. Dz.U. 2026 poz. 1161 (art. 102a–102c) | `pl-prawo-budowlane` (permit / zgłoszenie classifier, procedure facts) |
| Regulation on the scope and form of the projekt budowlany (MRiT 11.09.2020) | t.j. Dz.U. 2022 poz. 1679, amended Dz.U. 2024 poz. 473 and Dz.U. 2026 poz. 597 (PZT dimensions to 0.01 m; accessibility parts from 2026-11-04) | `pl-projekt-budowlany` |
| Planning act (upzp) after the 2023 reform | Dz.U. 2023 poz. 1688 (current t.j. to verify). Studia lapsed 2026-08-31; without a plan ogólny a gmina can issue no new WZ and adopt no new MPZP | `pl-planning` |
| Sector law – fire detectors (Dz.U. 2024 poz. 1716), environmental noise, nature protection (trees), water law, geology, forests, public roads (zjazd) | see each rule | `pl-sector-law`, `landscape` |
| EU – REACH annex XVII entry 77 (formaldehyde), VOC directive 2004/42, CPR 305/2011 → 2024/3110, F-gas 2024/573, ecodesign, EPBD | see each rule | `eu-product-law` |
| Standards referenced by WT (binding by reference): PN-83/B-03430/Az3:2000 (ventilation), PN-B-02151-2/-3 (acoustics); chimney outlets per PN-89/B-10425 (reference in WT2026 §141 to verify) | WT annex 1 | `pn-en-installations`, `pl-wt2026` |
| Standards as "zasady wiedzy technicznej" (art. 5 PB): PN-HD 60364 (electrical), PN-EN 806 / 1717 / 12056 / 752 / 12566 / 12831-1 / 1264 / 16798-1 / 12464-1 / 17037, EN 14411, EN 13300, EN 13501-1, EN 13813, EN 1176-1177, … | – | `pn-hd-60364`, `pn-en-installations`, `finishes`, `landscape` |

### 1.3 Law, standard, practice – how the platform treats them
- **law** – a binding act (WT, PB, upzp, MPZP of the plot). Can be `error`, but a law rule with `confidence: verify` is downgraded to `warning`.
- **standard** – PN / EN / HD. `error` only where a law references the standard (e.g. PN-HD 60364 core protection, PN-83/B-03430, PN-B-02151, EN 1264 surface temperatures) and confidence is at least medium; otherwise `warning`.
- **practice** – ergonomics, trade practice, manufacturer data, N SEP-E guidelines. Never `error`; packs can be switched off per project. Product data (DoP, installation manual) always overrides a practice default.

---

## 2. How rule packs work

Full schema and expression grammar: [`rules/SCHEMA.md`](rules/SCHEMA.md). In short:

1. **One WT pack per project.** Every workspace has `legal_basis` ∈ {`pl-wt2026` (default), `pl-wt2002t`}, an `application_date` (planned or actual) and, for WT2002T, `wt2002_declaration` ∈ {`art102a`, `art102b`, `par394`}. The engine loads the selected WT pack, all always-on legal packs, the standards packs and the enabled practice packs.
2. **Time windows.** Each rule's `legal_basis.in_force_from/to` is compared with `project.application_date`, so the 2030 EP step, the 2029 solar duty and the 2028-03-20 end of WT2002T apply by themselves. The engine warns from 2027-12-20 that the WT2002T window is closing and blocks `art102a` for applications after 2028-03-20.
3. **Switching the basis** re-runs all checks and shows a pack diff: `pl-wt2002t.yaml` is complete (the WT2002 § numbers must be cited), but each rule carries `diff_vs_wt2026: same | differs | wt2002-only`, and the header has `pack_diff` (125 same, 26 differ, 7 WT2002-only, 31 WT2026-only) plus `transitional_basis_detail`.
4. **Rules** (`check` mode) iterate over an element scope (`wall`, `room`, `stair`, `opening`, `plant`, `circuit`…) with an expression `guard => requirement`; **classifiers** (`classify` mode) decide procedure (permit / zgłoszenie / nothing) and required documents for each element of the plot.
5. **Three-valued logic keeps components standalone.** A missing attribute never errors: an unknown guard skips the element, an unknown requirement yields an *info* "data missing" Problem. A Finishes component with free-form walls or a Floor plan without survey can be checked as far as its data goes.
6. **Defaults** (218) fill unset values when an element is created (socket heights, design temperatures, build-ups, plant spacing…) with status `assumed` and provenance `default:<id>`; they never overwrite measured, ordered or project values.
7. **Drawing requirements** (31) list the required contents of a deliverable (PZT, PAB, PT, tiler sheet set, plumber sheet, planting plan…) and drive sheet-set templates and the issued-sheet pre-flight.
8. **Waivers.** A Problem can be accepted with a reason; waiving an `error` on a `law` rule needs the designer role and appears in the pre-flight.
9. **Learning layer.** Every rule's `title`, `message`, `fix_hint`, `legal_basis` and `sources` feed the "Dowiedz się" popups, the self-explaining checks and the Building-mode quests (see `backlog-additions-summary.md`, E52).
10. **Classification.** `classification.yaml` maps 134 element kinds to the owning component type, IFC 4.3 entity + predefined type, Uniclass EF and Uniformat II; every element carries a `classification` object (default per kind).

---

## 3. Rule-pack inventory

| Pack | Family | Status | Selected | Rules | Defaults | Drawing req. | Confidence high / medium / verify |
|---|---|---|---|---|---|---|---|
| `pl-wt2026` | legal | in-force | default | 182 | 12 | 2 | 144 / 18 / 20 |
| `pl-wt2002t` | legal | lapsed-transitional | opt-in | 158 | 8 | 0 | 114 / 33 / 11 |
| `pl-prawo-budowlane` | legal | in-force | always | 59 | 0 | 3 | 56 / 3 / 0 |
| `pl-projekt-budowlany` | legal | in-force | always | 7 | 0 | 10 | 2 / 5 / 0 |
| `pl-planning` | legal | in-force | always | 19 | 0 | 0 | 15 / 4 / 0 |
| `pl-sector-law` | legal | in-force | always | 20 | 0 | 0 | 10 / 8 / 2 |
| `eu-product-law` | legal | in-force | always | 9 | 0 | 0 | 3 / 5 / 1 |
| `pn-hd-60364` | standard | in-force (voluntary; referenced by WT for electrical installations) | always | 39 | 0 | 0 | 18 / 18 / 3 |
| `pn-en-installations` | standard | in-force (voluntary unless referenced by WT – marked 'standard-ref' in notes) | always | 49 | 0 | 0 | 9 / 32 / 8 |
| `finishes` | standard+practice | standard/practice | optional, on by default | 65 | 31 | 7 | 5 / 56 / 4 |
| `installations-practice` | practice | practice | optional, on by default | 26 | 100 | 2 | 0 / 19 / 7 |
| `interior-practice` | practice | practice | optional, on by default | 65 | 41 | 0 | 2 / 61 / 2 |
| `landscape` | standard+practice | standard/practice | optional, on by default | 62 | 26 | 7 | 3 / 52 / 7 |
| **Total** | | | | **760** | **218** | **31** | |

Counts include `pl-wt2002t`; a project evaluates either `pl-wt2026` or `pl-wt2002t`, never both. Reference files: `classification.yaml` (134 element kinds), `sources.yaml` (113 source keys).

---

## 4. Key rules per domain

Per domain, the most binding rules first (law → standard → practice, error → warning → info), at most 14 rows; the full set is in the packs. "WT2002T value" is shown only where the WT2002T equivalent differs ("– (new in WT2026)" = no WT2002 equivalent). Units are in the param suffix (`_m`, `_mm`, `_pct`, `_db`, `_c`…).

### Procedure (58 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Deadline for using WT2002 (art. 102a) | – |  | art. 102a–102c | law / error | high | `pb.fact.transitional-deadline` |
| Investor declaration for WT2002 | – |  | art. 102a | law / error | high | `pb.fact.declaration-present` |
| 70 m² route – footprint measured as built-up area | max_m2=70 |  | art. 29 ust. 1 pkt 1a | law / error | high | `pb.fact.70-footprint-basis` |
| Material deviation from the approved design | footprint_pct=5.0, dim_pct=2.0 |  | art. 36a ust. 5–6 | law / warning | high | `pb.fact.deviation` |
| Application filed 2026-09-21 to 2026-11-30 (no WT in force) | – |  | art. 5 ust. 1; art. 102a–102c | law / warning | high | `pb.fact.gap-window` |
| Notification – 21 days for objection | – |  | art. 30 ust. 5 | law / warning | high | `pb.fact.zgloszenie-21d` |
| Permit / notification validity – 3 years | – |  | art. 37 | law / warning | high | `pb.fact.permit-expiry` |
| Site manager (kierownik budowy) | – |  | art. 42 ust. 2 | law / warning | high | `pb.fact.kierownik` |
| SFH ≤ 70 m² footprint – simplified notification | max_m2=70 |  | art. 29 ust. 1 pkt 1a; art. 30 ust. 2a, 5k; art. 42 | law / info | high | `pb.proc.house-70` |
| Detached SFH – notification with full design | – |  | art. 29 ust. 1 pkt 1; art. 29 ust. 5 | law / info | high | `pb.proc.house-std` |
| SFH with impact area beyond own plot – permit | – |  | art. 3 pkt 20; art. 29 ust. 1 pkt 1 | law / info | high | `pb.proc.house-impact` |
| Derogation from WT – permit only | – |  | art. 9; art. 29 ust. 5a | law / info | high | `pb.proc.derogation` |
| Public-use building ≤ 200 m² – notification | max_m2=200 |  | art. 29 ust. 1 pkt 1b | law / info | high | `pb.proc.public-200` |
| Home shelter ≤ 35 m² | max_m2=35 |  | art. 29 ust. 1 pkt 2a | law / info | high | `pb.proc.shelter` |

_+44 more: pl-prawo-budowlane 44._

### Zoning (19 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Building intensity | – |  | art. 15 ust. 2 pkt 6 | law / error | high | `plan.intensity` |
| Built-up area share | – |  | art. 15 ust. 2 pkt 6; PN-ISO 9836 | law / error | high | `plan.coverage` |
| Biologically active area share | – |  | art. 15 ust. 2 pkt 6; art. 2 pkt 28 | law / error | high | `plan.pbc` |
| PBC counting – factors | – |  | upzp art. 2 pkt 28 | law / error | medium | `plan.pbc-factor` |
| Maximum building height | – |  | MPZP / WZ | law / error | high | `plan.height` |
| Number of storeys | – |  | MPZP / WZ | law / error | high | `plan.storeys` |
| Roof geometry per plan | – |  | MPZP / WZ | law / error | high | `plan.roof-geometry` |
| Mandatory building line | – |  | MPZP | law / error | high | `plan.line-mandatory` |
| Non-exceedable building line | – |  | MPZP | law / error | high | `plan.line-max` |
| Minimum number of parking spaces | – |  | MPZP / WZ (WT §15 refers to it) | law / error | high | `plan.parking-count` |
| Distance from the carriageway edge (no local plan) | – |  | ustawa o drogach publicznych art. 43 ust. 1 | law / error | medium | `plan.road-setback` |
| Zoning source for the plot | – |  | art. 13a, 61 | law / warning | high | `plan.zoning-source` |
| No general plan – no new WZ decisions | – |  | upzp transitional provisions; art. 13a ust. 5 | law / warning | high | `plan.no-general-plan` |
| Ridge direction | – |  | MPZP / WZ | law / warning | high | `plan.ridge-direction` |

_+5 more: pl-planning 5._

### Site (33 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Building wall – distance to plot boundary | min_m=3.0 |  | §11 ust. 1 | law / error | high | `wt26.site.bnd-wall` |
| Window/door facing the boundary – distance | min_m=4.0 | min_m=4.0 | §11 ust. 2 pkt 1 | law / error | high | `wt26.site.bnd-opening` |
| Roof window facing the boundary | min_m=4.0 |  | §11 ust. 2 pkt 2 | law / error | high | `wt26.site.bnd-roof-window` |
| Eaves, balcony, canopy, terrace, external stair – distance to boundary | min_m=1.5 |  | §11 ust. 2 pkt 4 | law / error | high | `wt26.site.bnd-projection` |
| Wall on the boundary or at 1.5 m – conditions | min_m=1.5 |  | §11 ust. 3 | law / error | high | `wt26.site.bnd-reduced` |
| 1.5 m / boundary exception requires the local plan | – |  | §11 ust. 3 pkt 1 | law / error | high | `wt26.site.bnd-reduced-mpzp` |
| Narrow plot – exception condition | – | max_width_m=16.0 | §11 ust. 3 pkt 3a | law / error | high | `wt26.site.bnd-narrow-plot` |
| One-storey extension near the boundary – blank wall | limit_m=4.0 | – (new in WT2026) | §11 ust. 3 pkt 3b | law / error | medium | `wt26.site.bnd-extension` |
| Garage/outbuilding on the boundary – size limits | max_len_m=7.0, max_h_m=3.5 | max_len_m=6.5, max_h_m=3.0 | §11 ust. 3 pkt 3c | law / error | high | `wt26.site.bnd-outbuilding` |
| Eaves of a building at 1.5 m | min_m=1.0 |  | §11 ust. 4 | law / error | high | `wt26.site.bnd-eaves-reduced` |
| Livestock/farm building with opening – to neighbour's residential wall | min_m=8.0 |  | §11 ust. 5 | law / error | high | `wt26.site.bnd-livestock` |
| Vehicle access to the plot – width (one-way) | min_m=3.0 |  | §13 ust. 2 | law / error | high | `wt26.site.access-vehicle` |
| Two-way / shared vehicle-pedestrian access | min_m=5.0 | min_m=5.0 | §13 ust. 2, 5–6 | law / error | high | `wt26.site.access-two-way` |
| Pedestrian access to the plot – width | min_m=1.8, narrow_m=1.2 | min_m=1.5 | §13 ust. 3, 7 | law / error | high | `wt26.site.access-pedestrian` |

_+19 more: pl-wt2026 15, pl-sector-law 3, landscape 1._

### Building (8 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Technical space > 2.0 m counts as a storey | h_m=2.0 |  | §3 pkt 6 | law / error | high | `wt26.building.storey-technical-space` |
| Building height group | n_max_m=12.0, n_max_storeys=4 |  | §7–8 | law / error | high | `wt26.building.height-group` |
| Accessible flat roof – guard | min_m=1.1 | – (new in WT2026) | §336 ust. 5–6 | law / error | high | `wt26.building.roof-guard-flat` |
| Gutters – small-building exemption | max_h_m=4.5, max_area_m2=100 |  | §347 ust. 3 | law / error | high | `wt26.building.gutters-exemption` |
| Waterproofing of ground-contact elements | – |  | §343–346 | law / error | high | `wt26.building.ground-waterproofing` |
| Mezzanine – area share | max_share=0.5 |  | §3 pkt 2 | law / warning | high | `wt26.building.mezzanine` |
| Roof access of a single-family house | – | – (new in WT2026) | §336 ust. 2 | law / warning | medium | `wt26.building.roof-access` |
| Radon – mitigation in designated areas | – | – (new in WT2026) | §341 | law / info | medium | `wt26.building.radon` |

### Spaces (14 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Habitable room clear height | min_m=2.5 |  | §67 ust. 1 | law / error | high | `wt26.spaces.h-habitable` |
| Attic room clear height in a single-family house | min_m=2.2 |  | §67 ust. 1 (tab.) | law / error | high | `wt26.spaces.h-attic` |
| Bathroom/WC clear height | min_m=2.5, min_mech_m=2.2 |  | §71 ust. 2–3 | law / error | high | `wt26.spaces.h-sanitary` |
| Technical/auxiliary room clear height | min_m=2.0, min_under_m=1.9 | min_m=2.2, min_under_m=1.9 | §94 | law / error | high | `wt26.spaces.h-auxiliary` |
| Garage clear height | min_m=2.2, min_under_m=2.0 |  | §100 pkt 1 | law / error | high | `wt26.spaces.h-garage` |
| Daylight – window-to-floor ratio | min_ratio=0.125 |  | §53 ust. 2 | law / error | high | `wt26.spaces.daylight-ratio` |
| Habitable rooms and kitchen – direct daylight | – |  | §87 ust. 1 | law / warning | high | `wt26.spaces.daylight-direct` |
| Shower – size | min_area_m2=0.9, min_w_m=0.9 |  | §75 | law / warning | medium | `wt26.spaces.shower-size` |
| Separate WC – width and space in front of the bowl | w_m=0.9 |  | verify (cf. WT2002 §83) | law / warning | verify | `wt26.spaces.wc-compartment` |
| Sloped ceiling – average height method | – |  | §67 przypis | law / info | medium | `wt26.spaces.h-sloped-method` |
| Hall/corridor width in a house | min=0.9 |  | WT2026 §89 / WT2002 §95 (multi-family, used as reference) | practice / warning | medium | `int.hall.width` |
| Bathroom – practical minimum | min_m2=3.0, min_w=1.6 |  | practice | practice / info | medium | `int.bath.min-size` |
| Dwelling completeness | – |  | WT2026 §86 / WT2002 §92 (multi-family, used as checklist) | practice / info | medium | `int.dwelling.contents` |
| Storage share | share=0.1 |  | practice | practice / info | verify | `int.storage.share` |

### Stairs (16 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Stairs – usable flight width | min_m=0.8 |  | §63 ust. 1, 4 | law / error | high | `wt26.stairs.stair-width` |
| Stairs – landing width | min_m=0.8 |  | §63 ust. 1 | law / error | high | `wt26.stairs.stair-landing` |
| Stairs – riser height | max_m=0.19 |  | §63 ust. 1 | law / error | high | `wt26.stairs.stair-riser` |
| Internal stairs – 2h + s rule | min_m=0.6, max_m=0.65 |  | §64 ust. 4 | law / error | high | `wt26.stairs.stair-2hs` |
| Winders – going at 0.40 m from the inner edge | min_m=0.25 |  | §64 ust. 7 | law / error | high | `wt26.stairs.stair-winder` |
| Guard at stairs and edges with drop > 0.5 m | drop_m=0.5 |  | §324 ust. 1–2 | law / error | high | `wt26.stairs.stair-guard` |
| Guard height | min_m=0.9 |  | §326 ust. 2 | law / error | high | `wt26.stairs.guard-height` |
| Ramp to an individual garage | max_pct=25 |  | §65 | law / error | high | `wt26.stairs.ramp-garage` |
| External stairs to the building – width | min_m=1.2 |  | §63 ust. 3 | law / warning | medium | `wt26.stairs.stair-external-width` |
| External stairs – risers and steps | max_n=10, max_riser_m=0.15, min_going_m=0.32 | max_n=10, max_riser_m=0.175, min_going_m=0.3 | §64 ust. 3 | law / warning | verify | `wt26.stairs.stair-external-steps` |
| Outdoor uncovered ramp – slope | p1=15, p2=8, p3=6 |  | §65 | law / warning | high | `wt26.stairs.ramp-slope-outdoor` |
| Indoor or covered ramp – slope | p1=15, p2=10, p3=8 |  | §65 | law / warning | high | `wt26.stairs.ramp-slope-indoor` |
| Ramp – landings | max_run_m=9.0, landing_m=1.5 | max_run_m=9.0, landing_m=1.4 | §65 | law / warning | high | `wt26.stairs.ramp-landing` |
| Risers per flight | max_n=18 | max_n=17 | §64 ust. 1–2 | law / info | high | `wt26.stairs.stair-flight-risers` |

_+2 more: interior-practice 2._

### Openings (9 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Door to habitable room and kitchen – clear size | w_m=0.8, h_m=2.0 |  | §70 ust. 1 | law / error | high | `wt26.openings.door-habitable` |
| Building entrance door – clear size | w_m=0.9, h_m=2.0 |  | §58 ust. 1 | law / error | high | `wt26.openings.door-entrance` |
| Entrance door – threshold | max_mm=20 | – (new in WT2026) | §58 ust. 3–5 | law / error | high | `wt26.openings.door-entrance-threshold` |
| Bathroom/WC door – size and swing | w_m=0.8, h_m=2.0 |  | §74 ust. 1–2 | law / error | high | `wt26.openings.door-sanitary` |
| Window sill height (fall protection) | exempt_m=0.5, min_m=0.85 |  | §329 | law / error | high | `wt26.openings.window-sill` |
| Internal doors without thresholds | max_mm=0 |  | §70 (verify) | law / warning | verify | `wt26.openings.door-no-threshold` |
| Garage door – clear size | w_m=2.6, h_m=2.0 | w_m=2.3, h_m=2.0 | §100 pkt 2 | law / error | high | `wt26.openings.garage-door` |
| Low glazing (< 0.8 m) – safety glass | – |  | practice | practice / warning | medium | `int.kids.low-glazing` |
| Upper-floor windows – child restrictors | – |  | practice | practice / info | medium | `int.kids.window` |

### Energy (30 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Ground-mounted PV – distance to boundary and forest | min_m=1.5 | – (new in WT2026) | §283 ust. 22 | law / error | high | `wt26.energy.pv-ground-boundary` |
| Building PV – fire safety | – | – (new in WT2026) | §303–306 | law / error | high | `wt26.energy.pv-building` |
| Battery storage – location and protection | bms_kwh=2 | – (new in WT2026) | §311–319; §283 ust. 16–21 | law / error | medium | `wt26.energy.bess` |
| Primary-energy indicator EP of a single-family house | max=70 |  | §357 tab. 1 | law / error | high | `wt26.energy.ep-limit` |
| SFH primary-energy indicator from 2030 | max=63 | – (new in WT2026) | §357 tab. 1 | law / error | high | `wt26.energy.ep-limit-2030` |
| External wall U-value | max_u=0.2 |  | zał. 7 pkt 1.1 | law / error | high | `wt26.energy.u-wall` |
| Roof / ceiling under unheated attic U-value | max_u=0.15 |  | zał. 7 §1.1 | law / error | high | `wt26.energy.u-roof` |
| Floor on ground U-value | max_u=0.3 |  | zał. 7 §1.1 | law / error | high | `wt26.energy.u-floor-ground` |
| Ceiling over unheated space U-value | max_u=0.25 |  | zał. 7 §1.1 | law / error | high | `wt26.energy.u-ceiling-unheated` |
| Internal wall to unheated space U-value | max_u=0.3 |  | zał. 7 §1.1 | law / error | high | `wt26.energy.u-internal-unheated` |
| Window and balcony-door U-value | max_u=0.9 |  | zał. 7 §1.2 | law / error | high | `wt26.energy.u-window` |
| Roof-window U-value | max_u=1.1 |  | zał. 7 §1.2 | law / error | high | `wt26.energy.u-roof-window` |
| External door U-value | max_u=1.3 |  | zał. 7 pkt 1.2 | law / error | high | `wt26.energy.u-door` |
| Insulation of heating and DHW pipes | – |  | zał. 7 §1.5 | law / error | high | `wt26.energy.pipe-insulation` |

_+16 more: pl-wt2026 7, pl-prawo-budowlane 1, eu-product-law 2, pn-en-installations 2, installations-practice 4._

### Fire (20 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Fire separation distance between buildings | min_m=8.0 |  | §283–284 | law / error | high | `wt26.fire.fire-dist-buildings` |
| Building distance to forest boundary | min_m=4.0 | min_m=12.0 | §283 ust. 9 | law / error | medium | `wt26.fire.fire-forest` |
| Building on the boundary – fire wall | – | – (new in WT2026) | §284 ust. 3 | law / error | high | `wt26.fire.fire-boundary-wall` |
| More than 2 houses on one plot – distances | max_n=2, min_m=8.0 | – (new in WT2026) | §285 ust. 1–2 | law / error | medium | `wt26.fire.fire-multi-sfh-plot` |
| Wall between semi-detached/terraced houses | rei=60 |  | §228 | law / error | high | `wt26.fire.fire-attached-wall` |
| Integral garage – REI 60 / EI 30 separation | rei=60, ei=30 | – (new in WT2026) | §287 ust. 5 | law / error | high | `wt26.fire.fire-garage-separation` |
| Gas boiler room > 30 kW – fire resistance | kw=30 | – (new in WT2026) | §231 | law / error | high | `wt26.fire.fire-gas-boiler-room` |
| Ventilation ducts – reaction-to-fire | ei=30 | – (new in WT2026) | §279 ust. 3–4 | law / error | high | `wt26.fire.fire-vent-ducts` |
| Garage – no inspection chambers, gas pipes, flue cleanouts | – | – (new in WT2026) | §294 | law / error | high | `wt26.fire.garage-no-installations` |
| Metal stove, flue pipe – distance to combustibles | min_m=0.6, min_prot_m=0.3 |  | §277 | law / error | high | `wt26.fire.stove-clearance` |
| Smoke alarm in a dwelling | min_n=1 |  | §28a ust. 1–2 | law / error | medium | `sec.fire.smoke-detector` |
| CO alarm in a room with fuel combustion | – |  | §28a ust. 3–4 | law / error | high | `sec.fire.co-detector` |
| Open fire within 100 m of a forest | min_m=100 |  | art. 30 ust. 3 | law / error | medium | `sec.forest.fire-100m` |
| SFH ≤ 3 above-ground storeys – fire-resistance class exemption | max_storeys=3 |  | §223–224 | law / warning | high | `wt26.fire.fire-sfh-class` |

_+6 more: pl-sector-law 1, pn-en-installations 3, landscape 1, installations-practice 1._

### Acoustics (6 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Acoustic class AQ-0 (semi-detached, terraced, 2 dwellings) | – | – (new in WT2026) | §351 ust. 3 | law / error | high | `wt26.acoustics.acoustic-aq0` |
| Equipment noise at the plot boundary (single-family area) | day_db=50, night_db=40 |  | zał. 1 tab. 1 | law / error | medium | `sec.noise.equipment-boundary` |
| Equipment and pipes – vibration/noise isolation | – |  | §351–355 | law / warning | medium | `wt26.acoustics.acoustic-equipment` |
| Wall between semi-detached houses – sound insulation | min=52 |  |  | standard / error | medium | `pn.acoustics.semi-detached-wall` |
| Building-services noise in rooms | day=30, night=25 |  |  | standard / warning | verify | `pn.acoustics.services-noise` |
| Partitions inside the house – sound insulation (recommended) | rooms=30, sanit=35 |  |  | standard / info | verify | `pn.acoustics.internal-partitions` |

### Electrical (61 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Separate electrical circuits | – |  | §192 | law / error | high | `wt26.electrical.elec-circuits` |
| RCDs and overcurrent protection | – |  | §187 | law / error | high | `wt26.electrical.elec-rcd` |
| Surge protection | – |  | §187 | law / error | high | `wt26.electrical.elec-spd` |
| Copper conductors up to 10 mm² | – |  | §187 | law / error | high | `wt26.electrical.elec-copper` |
| Main switch | – |  | verify | law / warning | verify | `wt26.electrical.elec-main-switch` |
| TN-S in final circuits | – |  | verify | law / warning | verify | `wt26.electrical.elec-tns` |
| Cables routed horizontally/vertically | – |  | verify | law / warning | verify | `wt26.electrical.elec-routing` |
| Concealed cables – ≥ 5 mm plaster cover | min_mm=5 |  | §191 ust. 2 | law / warning | high | `wt26.electrical.elec-plaster-cover` |
| Main and supplementary equipotential bonding | – |  | verify | law / warning | verify | `wt26.electrical.elec-bonding` |
| Fire switch | max_m3=1000 |  | verify | law / warning | verify | `wt26.electrical.elec-fire-switch` |
| Telecom duct to the house | – | – (new in WT2026) | §201 | law / warning | medium | `wt26.electrical.telecom-duct` |
| RCD ≤ 30 mA for sockets ≤ 32 A | ma=30 |  | 411.3.3 | standard / error | high | `hd.41.rcd-sockets` |
| RCD ≤ 30 mA for mobile outdoor equipment | ma=30 |  | 411.3.3 | standard / error | high | `hd.41.rcd-outdoor` |
| RCD ≤ 30 mA for lighting circuits in dwellings | ma=30 |  | 411.3.4 | standard / error | high | `hd.41.rcd-lighting` |

_+47 more: pn-hd-60364 36, installations-practice 10, landscape 1._

### Lighting (9 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Artificial lighting of rooms and circulation | – |  | §54–55 | law / warning | high | `wt26.lighting.artificial-light` |
| Lighting at residential building entrances | – | – (new in WT2026) | §60 | law / warning | high | `wt26.lighting.entrance-light` |
| Daylight per PN-EN 17037 (recommended) | – |  |  | standard / info | medium | `pn.lighting.17037-daylight` |
| Home office – desk illuminance | lux=500 |  |  | standard / info | medium | `pn.lighting.12464-office` |
| Recessed luminaires vs ceiling void | – |  | practice | practice / warning | high | `fin.ceiling.downlight-depth` |
| Illuminance vs room target | – |  | practice | practice / info | verify | `prac.lighting.lux-estimate` |
| Outdoor lighting – light pollution | cct=3000 |  | practice | practice / info | medium | `prac.lighting.light-pollution` |
| Stair lighting | – |  | practice | practice / info | medium | `int.stair.lighting-control` |
| Path and step lighting | – |  | practice | practice / info | medium | `land.el.path-lighting` |

### Water (18 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Water pressure at draw-off points | min_mpa=0.05, max_mpa=0.6 |  | §111 | law / error | high | `wt26.water.water-pressure` |
| DHW protection against pressure and temperature | – |  | §119 (verify) | law / error | medium | `wt26.water.dhw-safety` |
| Backflow protection | – |  | §111 (verify) | law / warning | verify | `wt26.water.backflow` |
| Domestic hot water temperature at taps | min_c=55, max_c=60 |  | §119 | law / warning | high | `wt26.water.dhw-temperature` |
| Hot water on the left of mixers | – |  | §119 ust. 7 | law / warning | high | `wt26.water.dhw-hot-left` |
| Rain/grey-water system separate from potable water | – |  |  | standard / error | high | `pn.water.rain-separate` |
| Water pressure test and flushing | – |  |  | standard / warning | high | `pn.water.pressure-test` |
| Cold water ≤ 25 °C – separate from hot pipes | – |  | 3.6 | standard / warning | verify | `pn.water.cold-temp` |
| Water flow velocity in pipes | max=2.0 |  |  | standard / warning | verify | `pn.water.velocity` |
| Garden taps – HA/EA backflow device | – |  | zał. B | standard / warning | medium | `pn.water.backflow-garden` |
| Heating fill connection – BA/CA device | – |  |  | standard / warning | medium | `pn.water.backflow-heating-fill` |
| Water service below frost depth | margin_m=0.2 |  |  | standard / warning | medium | `pn.water.frost-depth` |
| Irrigation – backflow protection | – |  | practice | standard / warning | medium | `land.irr.backflow` |
| DHW circulation for long branches (recommended) | max_l=3.0 |  |  | standard / info | medium | `pn.water.circulation-volume` |

_+4 more: landscape 3, interior-practice 1._

### Sewage (27 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Holding tank – vent height | min_m=0.5 |  | §28 | law / error | high | `wt26.sewage.tank-vent` |
| Holding tank – distance to windows and doors | class_max_m3=15.0, min_m=5.0 | class_max_m3=10.0, min_m=5.0 | §29 ust. 1–2 | law / error | high | `wt26.sewage.tank-openings` |
| Holding tank – distance to boundary, road, footway | class_max_m3=15.0, min_m=2.0 | class_max_m3=10.0, min_m=2.0 | §29 ust. 1–2 | law / error | high | `wt26.sewage.tank-boundary` |
| Settling tank at the house – vent via stack | min_m=0.6 |  | §30 | law / error | high | `wt26.sewage.settling-tank-vent` |
| Separators/neutralisers – distance to windows and doors | min_m=5.0 |  | §31 | law / error | high | `wt26.sewage.separator-distance` |
| Soil stack vent above windows within 4 m | – |  | §124 | law / error | high | `wt26.sewage.stack-vent-windows` |
| Air admittance valves on stacks | – |  | verify | law / warning | verify | `wt26.sewage.stack-aav` |
| No sewer venting into chimneys/ducts | – |  | verify | law / warning | verify | `wt26.sewage.stack-no-flue` |
| Rooms below the backflow level | – |  | verify | law / warning | verify | `wt26.sewage.sewer-backflow` |
| Effluent infiltration – 1.5 m above groundwater | min_m=1.5 |  | Rozp. 2019 (Dz.U. 2019 poz. 1311) – verify § | law / warning | verify | `sec.water.wwtp-groundwater` |
| Trap water seal | min=50 |  | 6.5 | standard / warning | high | `pn.sewage.trap-seal` |
| Minimum drain branch diameters | – |  | tab. 5–6 | standard / warning | medium | `pn.sewage.min-dn` |
| Unvented branch limits | l_wc=10, l_small=4, bends=3, drop=1.0, min_grad=1.0 |  | tab. 5 (system I) | standard / warning | medium | `pn.sewage.unvented-branch` |
| Drain gradients | max_pct=5.0 |  |  | standard / warning | medium | `pn.sewage.gradient` |

_+13 more: pn-en-installations 6, landscape 7._

### Heating (28 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Heat-pump outdoor unit – distance to boundary | min_m=3.0 | – (new in WT2026) | §138 | law / error | high | `wt26.heating.hp-outdoor-boundary` |
| Heating-oil tank – distance to building wall | min_m=10.0, min_rei_m=3.0 | – (new in WT2026) | §285 ust. 3–6 | law / error | medium | `wt26.heating.oil-tank-distance` |
| Heating – maximum medium temperature | max_c=90 |  | §134 ust. 5 | law / error | high | `wt26.heating.heating-max-temp` |
| Solid-fuel boiler – room | small_kw=10, min_vol_m3=30, per_kw_m3=4, max_kw=25 |  | §135 ust. 1–2 | law / error | high | `wt26.heating.solid-boiler-room` |
| Oil boiler – room | kw=30 |  | §135 ust. 4, 10 | law / error | high | `wt26.heating.oil-boiler-room` |
| Fireplace – room volume and combustion air | min_m3=30, per_kw_m3=4, air_per_kw=10 |  | §130 ust. 3–4 | law / error | high | `wt26.heating.fireplace-room` |
| Smoke flue – minimum section | fp_m2=0.0378, stove_m2=0.0196 |  | §144 | law / error | high | `wt26.heating.flue-size` |
| Anti-downdraught cowls in wind zones II and III | – |  | §142 | law / error | high | `wt26.heating.chimney-cowl` |
| Flue outlet – distance to tree crown | min_m=6.0 |  | §278 ust. 4 | law / error | high | `wt26.heating.chimney-tree` |
| Hearth base and non-combustible zone | base_m=0.15, strip_m=0.5 | base_m=0.15, strip_m=0.3 | §277 | law / error | high | `wt26.heating.hearth` |
| GSHP boreholes > 30 m – geological procedure | min_m=30 |  | art. 85, 92 | law / error | high | `sec.geology.gshp-borehole` |
| Chimney outlet above the roof | – |  | §141 | law / warning | verify | `wt26.heating.chimney-outlet-height` |
| Emitter output ≥ room heat load | – |  |  | standard / error | high | `pn.heating.emitter-output` |
| UFH – maximum floor surface temperature | occ=29, perim=35, bath=33 |  |  | standard / error | high | `pn.heating.ufh-surface-temp` |

_+14 more: pn-en-installations 9, installations-practice 4, interior-practice 1._

### Ventilation (28 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Bathroom/WC door – transfer openings | – | min_m2=0.022 | §74 ust. 1 | law / error | medium | `wt26.ventilation.door-sanitary-vent` |
| Unheated garage – ventilation openings | per_space_m2=0.04 |  | §106 ust. 2 pkt 1 | law / error | high | `wt26.ventilation.garage-ventilation` |
| Gravity ventilation duct – section and height | min_m2=0.016, min_side_m=0.1, min_h_m=1.5 |  | §139 ust. 4 | law / error | high | `wt26.ventilation.vent-duct-section` |
| Outdoor air per occupant | per_person=20 |  | §148 | law / error | high | `wt26.ventilation.vent-supply-rate` |
| No mechanical exhaust with open-flue appliances | – |  | §149 ust. 9 | law / error | high | `wt26.ventilation.vent-open-flue-exhaust` |
| Heat recovery in mechanical ventilation | min_flow_m3h=250, min_eff_pct=73 | min_flow_m3h=500, min_eff_pct=50 | §150 | law / error | high | `wt26.ventilation.vent-heat-recovery` |
| Natural ventilation – openable windows and inlets | share=0.5 |  | §157 | law / error | high | `wt26.ventilation.vent-openable-windows` |
| Air flows from living rooms to kitchen and wet rooms | – |  | §149 ust. 1–2 | law / warning | high | `wt26.ventilation.vent-flow-direction` |
| Ventilation of kitchen, bathroom and WC | – |  | §146 ust. 2; §149 ust. 2 | law / warning | medium | `wt26.ventilation.vent-wet-rooms` |
| No mixing of gravity and mechanical ventilation | – |  | verify | law / warning | verify | `wt26.ventilation.vent-no-mixing` |
| Air intake – location | min_m=8.0 |  | §151 | law / warning | medium | `wt26.ventilation.vent-intake` |
| Kitchen exhaust – distance to living-room window in the same wall | min_m=0.5 | – (new in WT2026) | §152 ust. 6; §153 | law / warning | high | `wt26.ventilation.vent-exhaust-window` |
| Extract: kitchen with gas cooker | min=70 |  | 2.3.2 | standard / error | medium | `pn.ventilation.extract-kitchen-gas` |
| Extract: electric kitchen, dwelling ≤ 3 persons | min=30 |  | 2.3.2 | standard / error | medium | `pn.ventilation.extract-kitchen-el-small` |
| Extract: electric kitchen, > 3 persons or windowless | min=50 |  | 2.3.2 | standard / error | medium | `pn.ventilation.extract-kitchen-el-large` |

_+14 more: pn-en-installations 7, installations-practice 5, interior-practice 2._

### Gas (18 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| LPG tank – distances to building and boundary | – |  | §182 ust. 4–6 | law / error | high | `wt26.gas.lpg-tank-distance` |
| Height of a room with a gas appliance | min_m=2.2 |  | §174 ust. 4 | law / error | high | `wt26.gas.h-gas-room` |
| Bathroom door with open-flue gas appliance – 0.022 m² | min_m2=0.022 | – (new in WT2026) | §74 ust. 1 | law / error | high | `wt26.gas.door-sanitary-vent-gas` |
| Room with a gas appliance – volume | min_ab_m3=8.0, min_c_m3=6.5 |  | §172–174 | law / error | high | `wt26.gas.gas-room-volume` |
| Gas heat-input density in a room | – |  | §172–174 | law / error | medium | `wt26.gas.gas-load-density` |
| Gas appliances type A/B not in habitable rooms | – |  | §172–174 | law / error | high | `wt26.gas.gas-open-flue-habitable` |
| Gas cooker – distance to window; shut-off within reach | min_m=0.5 |  | §175 | law / error | high | `wt26.gas.gas-cooker-window` |
| Gas meter – location | – |  | §169–170 | law / error | high | `wt26.gas.gas-meter-location` |
| Main gas shut-off valve | – |  | §161 | law / error | high | `wt26.gas.gas-main-valve` |
| Balanced flue through the external wall | max_kw=30, win_m=1.0 | max_kw=21, win_m=0.5 | §177 | law / error | high | `wt26.gas.gas-wall-flue` |
| Gas boiler – room by output | – |  | §178 | law / error | high | `wt26.gas.gas-boiler-location` |
| LPG cylinders in a dwelling | – |  | §180 | law / error | high | `wt26.gas.gas-lpg-cylinders` |
| Gas appliances in bathrooms – type C only | – |  | verify | law / warning | verify | `wt26.gas.gas-bathroom-type-c` |
| Gas pipes – separation from other services | – |  | verify | law / warning | verify | `wt26.gas.gas-pipe-separation` |

_+4 more: pl-wt2026 1, landscape 3._

### Utilities (15 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Well – distance to plot boundary | min_m=5.0 |  | §25 ust. 1 | law / error | high | `wt26.utilities.well-boundary` |
| Well – distance to road ditch axis | min_m=7.5 |  | §25 ust. 1 | law / error | high | `wt26.utilities.well-ditch` |
| Well – distance to livestock building, holding tank, compost | min_m=15.0 |  | §25 ust. 1 | law / error | high | `wt26.utilities.well-tank` |
| Well – distance to biological WWTP infiltration | min_m=20.0 | min_m=30.0 | §25 ust. 1 | law / error | high | `wt26.utilities.well-wwtp-drain` |
| Well – distance to manure store | min_m=25.0 | – (new in WT2026) | §25 ust. 1 | law / error | high | `wt26.utilities.well-manure` |
| Well – distance to untreated infiltration | min_m=70.0 |  | §25 ust. 1 | law / error | high | `wt26.utilities.well-untreated` |
| Dug well – head height above ground | min_m=0.9, min_pump_m=0.2 |  | §26 | law / error | high | `wt26.utilities.well-head` |
| Well – hard apron with fall | min_w_m=1.0, min_fall_pct=2.0 | – (new in WT2026) | §26–27 | law / error | high | `wt26.utilities.well-apron` |
| Own-needs well – ordinary water use | max_depth_m=30, max_m3d=5 |  | art. 33; pgg art. 4 | law / warning | verify | `sec.water.well-ordinary-use` |
| Own water intake / tank where there is no network | max_m3d=5.0 | – (new in WT2026) | §22 ust. 2–3 | law / info | high | `wt26.utilities.water-own-intake` |
| Buried cable – depth | green=0.7, drive=1.0 |  | practice | practice / warning | verify | `land.el.cable-depth` |
| Cable – separation from other networks | par=0.5, cross=0.25 |  | practice | practice / warning | verify | `land.el.cable-separation` |
| Overhead lines – protection strip | – |  | practice | practice / warning | verify | `land.ut.overhead` |
| Utilities from foundations | min=1.5 |  | practice | practice / info | medium | `land.ut.building-sep` |

_+1 more: landscape 1._

### Finishes (67 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Bathroom, WC, laundry – washable walls to 2.0 m | min_h_m=2.0 |  | §72 | law / error | high | `wt26.finishes.sanitary-walls` |
| Bathroom, WC, laundry – washable, non-absorbent, non-slip floor | – |  | §73 | law / error | high | `wt26.finishes.sanitary-floor` |
| Balconies, loggias, terraces – surface | – |  | §348 | law / error | high | `wt26.finishes.balcony-surface` |
| Circulation, stair and garage floors – non-slip | – |  | §333 | law / warning | high | `wt26.finishes.floor-slip-circulation` |
| Wall tile used on a floor | – |  | practice | practice / warning | high | `fin.tile.wall-on-floor` |
| PEI abrasion class of glazed floor tiles | – |  | practice | practice / warning | medium | `fin.tile.pei` |
| Outdoor tiles – frost-resistant | max_eb=0.5 |  | practice | practice / warning | high | `fin.tile.frost` |
| Joint width | rect=2, calib=3, outdoor=4 |  | practice | practice / warning | medium | `fin.tile.joint-width` |
| Movement joints in floor tiling | in_m2=40, in_run=8, out_m2=16, out_run=4 |  | practice | practice / warning | medium | `fin.tile.movement-joints` |
| Large format – substrate flatness | max=2.0 |  | practice | practice / warning | medium | `fin.tile.lft-flatness` |
| Large format – running-bond offset ≤ 1/3 | – |  | practice | practice / warning | medium | `fin.tile.lft-offset` |
| Slip – bathroom, WC, laundry | – |  | practice | practice / warning | medium | `fin.slip.bathroom` |
| Slip – level shower floor | – |  | practice | practice / warning | medium | `fin.slip.shower` |
| Slip – vestibule/entrance | – |  | practice | practice / warning | medium | `fin.slip.entrance` |

_+53 more: finishes 52, interior-practice 1._

### Furniture (41 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Kitchen – aisle between runs | min=1.0, with_doors=1.2 |  | practice | practice / warning | medium | `int.kit.aisle` |
| Kitchen – aisle < 0.90 m | hard=0.9 |  | practice | practice / warning | medium | `int.kit.aisle-hard` |
| Free worktop beside the hob | min=0.3 |  | practice | practice / warning | medium | `int.kit.landing-hob` |
| Prep zone between sink and hob | min=0.6 |  | practice | practice / warning | medium | `int.kit.prep-zone` |
| Hood – height above the hob | – |  | practice | practice / warning | high | `int.kit.hood-height` |
| Hob not under a window / near curtains | min=0.3 |  | practice | practice / warning | medium | `int.kit.hob-window` |
| Hob/oven away from the fridge | min=0.3 |  | practice | practice / warning | medium | `int.kit.hob-fridge` |
| Space in front of an open dishwasher/oven | min=1.0 |  | practice | practice / warning | medium | `int.kit.door-clearance` |
| Corner fronts do not clash | – |  | practice | practice / warning | medium | `int.kit.corner-clash` |
| Island – size and clearances | clear=1.0 |  | practice | practice / warning | medium | `int.kit.island` |
| Cabinets vs ceiling height (D-CEILING) | gap=0.0 |  | practice | practice / warning | high | `int.kit.ceiling-clash` |
| Space in front of the WC | min=0.6 |  | practice | practice / warning | medium | `int.bath.wc-front` |
| WC axis to side wall | min=0.35 |  | practice | practice / warning | medium | `int.bath.wc-axis` |
| Space in front of the basin | min=0.55 |  | practice | practice / warning | medium | `int.bath.basin-front` |

_+27 more: interior-practice 27._

### Accessibility (10 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Turning circle Ø150 | – |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.turning` |
| Door clear width (accessible profile) | min=0.9 |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.door-width` |
| Wall space beside the handle | min=0.5 |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.door-side` |
| Thresholds ≤ 2 cm | max=20 |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.thresholds` |
| Corridor ≥ 120 cm | min=1.2 |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.corridor` |
| Accessible bathroom | – |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.bathroom` |
| Switches and sockets – reach | – |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.controls` |
| Accessible worktop | – |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.worktop` |
| Surface LRV contrast | min=30 |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.lrv-contrast` |
| Blocking for grab bars | – |  | ISO 21542:2021; MIiR 2017 | practice / warning | medium | `int.acc.grab-blocking` |

### Landscape (50 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| Fence – no sharp elements low down | min_m=2.2 | min_m=1.8 | §36 ust. 2 | law / error | high | `wt26.landscape.fence-sharp` |
| Gates and wickets must not open onto the road | – |  | §37 ust. 1 | law / error | high | `wt26.landscape.gate-swing` |
| Gate and wicket – clear width | gate_m=2.6, wicket_m=1.0 | – (new in WT2026) | §38 | law / error | high | `wt26.landscape.gate-width` |
| Shrubs ≤ 25 m² – no notification | max_m2=25 |  | art. 83f ust. 1 | law / error | high | `sec.nature.shrubs` |
| No planting of invasive alien species | – |  | zał. 1–2 | law / error | high | `sec.nature.invasive-banned` |
| No change of water conditions to the neighbour's detriment | – |  | art. 234 | law / error | high | `sec.water.runoff` |
| Tree removal – notification (private person, non-business) | – |  | art. 83f ust. 1 pkt 3a, ust. 4 | law / warning | high | `sec.nature.tree-notification` |
| Tree removal – permit (business use) | – |  | art. 83, 83a, 84 | law / warning | medium | `sec.nature.tree-permit` |
| Nesting season – tree and hedge removal | – |  | art. 52 + rozp. o ochronie gatunkowej | law / warning | medium | `sec.nature.nesting` |
| Protecting trees during works | – |  | art. 87a | law / warning | medium | `sec.nature.tree-protection-works` |
| Fee for reduced natural retention | min_m2=3500, sealed_pct=70 |  | art. 269–270 | law / info | medium | `sec.water.retention-fee` |
| Load class of gratings and channels | – |  | practice | standard / warning | high | `land.hs.drain-class` |
| Paver thickness by use | foot=60, car=80, hgv=100 |  | practice | practice / warning | medium | `land.hs.block-thickness` |
| Footpath build-up | base=100 |  | practice | practice / warning | medium | `land.hs.buildup-foot` |

_+36 more: landscape 36._

### Documentation (8 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| PZT on the map for design purposes | – |  | PB art. 34 ust. 3 pkt 1 | law / error | high | `pbr.pzt.base-map` |
| PZT – distances to 0.01 m | p=0.01 |  | (2026 amendment) | law / warning | high | `pbr.pzt.precision` |
| PZT at 1:500 | max_den=500 |  | § (verify) | law / warning | medium | `pbr.pzt.scale` |
| PAB elevations show colours and materials | – |  | § (verify) | law / warning | medium | `pbr.pab.elevation-materials` |
| Setting out and as-built survey | – |  | PB art. 43 | law / warning | medium | `sec.geodesy.setout` |
| PAB drawings at 1:100 | max_den=100 |  | § (verify) | law / info | medium | `pbr.pab.scale` |
| Area schedule – PN-ISO 9836 and tax convention | – |  | PN-ISO 9836:2022; ustawa o podatkach i opłatach lokalnych | law / info | medium | `pbr.areas-two-conventions` |
| Age of the map for design purposes | max_days=365 |  | practice | practice / warning | medium | `pbr.pzt.map-age` |

### Products (9 rules)

| Rule | Value (params) | WT2002T value if different | Basis | Kind / severity | Conf. | Pack |
|---|---|---|---|---|---|---|
| VOC in paints and varnishes (phase II) | – |  | Annex II | law / error | high | `eu.voc.paints` |
| Ecodesign of ventilation units | – |  | Reg. 1253/2014 | law / error | medium | `eu.ecodesign.mvhr` |
| Ecodesign of solid-fuel boilers and local heaters | – |  | Reg. 2015/1189; 2015/1185 | law / error | medium | `eu.ecodesign.solid-fuel` |
| Formaldehyde – REACH Annex XVII entry 77 | max_furn=0.062 |  | Annex XVII entry 77 | law / warning | high | `eu.reach.formaldehyde` |
| Formaldehyde – other articles | max=0.08 |  | Annex XVII entry 77 | law / warning | high | `eu.reach.formaldehyde-other` |
| F-gases – refrigerant of heat pumps/AC | gwp=150 |  | Annex IV | law / warning | verify | `eu.fgas.refrigerant` |
| Declaration of performance (CE/DoP) | – |  | CPR 305/2011; CPR 2024/3110 | law / info | medium | `eu.cpr.dop` |
| Wood-based boards declared E1 only | – |  | practice | practice / info | medium | `fin.hcho.e1-only` |
| Ventilation period before occupancy (recommended) | – |  | practice | practice / info | medium | `fin.iaq.ventilate-before-occupancy` |

---

## 5. Drawing and document requirements

| Deliverable | Requirement | Component | Kind / conf. | Basis | Id |
|---|---|---|---|---|---|
| finish schedule | Finish schedule per room (7 items) | schedule | practice / high |  | `doc.finish-schedule` |
| tiler sheet set | Tiling layout drawings (6 items) | sheet | practice / high |  | `doc.tiling-layout` |
| bathroom sheets | Waterproofing zones on plan and elevation (3 items) | sheet | practice / medium |  | `doc.waterproofing-zones` |
| floor plan – screed | Screed joints and CM measuring points (3 items) | sheet | practice / medium |  | `doc.ufh-screed` |
| kitchen sheets | Kitchen elevations with heights (6 items) | sheet | practice / high |  | `doc.kitchen-elevations` |
| bathroom sheets | Bathroom elevations (5 items) | sheet | practice / high |  | `doc.bathroom-elevations` |
| door/window schedule | Door schedule (6 items) | schedule | practice / high |  | `doc.door-schedule` |
| electrical plan | Symbol legend on electrical plans (3 items) | sheet | practice / high |  | `doc.electrical-legend` |
| plumbing sheet set | Plumber sheet (6 items) | sheet | practice / medium |  | `doc.plumber-sheet` |
| tree inventory | Tree inventory (8 items) | schedule | practice / medium |  | `doc.land.tree-inventory` |
| grading plan | Grading plan (6 items) | sheet | practice / medium |  | `doc.land.grading` |
| planting plan | Planting plan and schedule (6 items) | schedule | practice / medium |  | `doc.land.planting` |
| hardscape plan | Hard-landscape plan and sections (4 items) | sheet | practice / medium |  | `doc.land.hardscape` |
| irrigation plan | Irrigation plan (7 items) | sheet | practice / medium |  | `doc.land.irrigation` |
| outdoor lighting plan | Outdoor lighting plan (4 items) | sheet | practice / medium |  | `doc.land.outdoor-lighting` |
| utilities plan | Site utilities plan (5 items) | sheet | practice / medium |  | `doc.land.utilities` |
| completion notification | Completion (as-built) package (7 items) | documents | law / medium | art. 57 | `pb.doc.as-built-package` |
| projekt budowlany | Parts of the building design (3 items) | sheet | law / high | art. 33–34; art. 42 ust. 1 pkt 1 | `pb.doc.parts` |
| permits & notifications schedule | Formalities list per element (6 items) | schedule | practice / high | art. 29–30 | `pb.doc.legal-list` |
| projekt budowlany | Design title page (8 items) | sheet | law / medium |  | `pbr.doc.title-page` |
| PZT | PZT – description (7 items) | site | law / medium |  | `pbr.doc.pzt-description` |
| PZT | PZT – drawing (11 items, scale 1:500 (1:1000 for large plots)) | sheet | law / medium |  | `pbr.doc.pzt-drawing` |
| PZT | Site indices table (8 items) | site | practice / high |  | `pbr.doc.indices` |
| PAB | PAB – description (11 items) | documents | law / medium |  | `pbr.doc.pab-description` |
| PAB | PAB – drawings (5 items, scale 1:100 (details 1:50)) | sheet | law / medium |  | `pbr.doc.pab-drawings` |
| PAB | PAB – attachments (3 items) | documents | law / high |  | `pbr.doc.pab-attachments` |
| PT | Technical design – contents (5 items) | documents | law / medium |  | `pbr.doc.pt` |
| PT – electrical | Electrical design – contents (8 items) | lighting | practice / medium |  | `pbr.doc.electrical-design` |
| PT – heating | Heating design – contents (6 items) | heating | practice / medium |  | `pbr.doc.heating-design` |
| as-built package | Gas installation tightness protocol (3 items) | documents | law / high | §373–374, §377 | `wt26.doc.gas-tightness` |
| PAB description | Statement of the WT basis in the design (1 items) | documents | practice / high | §394–395 | `wt26.doc.declaration-102a-none` |

---

## 6. What changed WT2002 → WT2026 (pack diff, SFH-relevant)

| Topic | WT2002T | WT2026 | Rule slug |
|---|---|---|---|
| 4 m distance for walls with windows/doors facing the boundary | measured from the wall | measured from the outer edge of the opening (§11 ust. 2) | `site.bnd-opening` |
| Narrow-plot exception | plot width ≤ 16 m | no 16 × 16 m square fits on the plot | `site.bnd-narrow-plot` |
| Garage / outbuilding on the boundary | ≤ 6.5 m long, ≤ 3 m high | ≤ 7 m long, ≤ 3.5 m high | `site.bnd-outbuilding` |
| One-storey extension on the boundary | – | new (§11 ust. 3 pkt 3b) | `site.bnd-extension` |
| Daylight obstruction reference height | lower edge of the lowest window | lower window edge, not below 0.85 m (§12) | `site.obstruction-60` |
| Sunlight | 3 h between 7:00 and 17:00 | 3 h within ±5 h of solar noon at the equinox; 12° incidence; 2 + 2 h split (§56) | `site.sunlight` |
| Parking bay | 2.3 × 5.0 m (to verify) | 2.5 × 5.0 m (§18) | `site.park-bay` |
| Bin place distances (10 m windows / 3 m boundary) | SFH exempt (to verify) | no SFH exemption found (to verify in final text) | `site.waste-windows`, `site.waste-boundary` |
| Rainwater | may drain onto own plot | retain / infiltrate on the plot first (§22 ust. 4–5) | `site.rain-onsite` |
| Heat-pump outdoor unit | – | ≥ 3 m from the boundary (§138) | `heating.hp-outdoor-boundary` |
| Max risers per flight | 17 | 18 (SFH stairs exempt in both) | `stairs.stair-flight-risers` |
| Attached garage | to verify | REI 60 walls and slab, EI 30 door, or a separate fire zone (§287 ust. 5) | `fire.fire-garage-separation` |
| PV, BESS fire rules | – | §303–319, §283 ust. 16–22 | `energy.pv-building`, `energy.bess` |
| EP limit SFH | 70 kWh/(m²·a) | 70, then 63 from 2030-01-01 + zero-emission sources | `energy.ep-limit-2030`, `energy.zero-emission-sources` |
| Solar equipment on residential buildings and adjacent carports | – | from 2029-12-31 (§358 ust. 3) | `energy.solar-obligation` |
| Acoustic class AQ-0 (semi-detached / terraced SFH, SFH with 2 dwellings) | PN reference only | explicit (§351 ust. 3) | `acoustics.acoustic-aq0` |
| Radon measures | – | new | `building.radon` |

The machine-readable diff is `pack.pack_diff` in `rules/pl-wt2002t.yaml`.

---

## 7. Element catalogue decisions the packs assume

Owner decisions of 2026-12-01 (from `05-element-catalogue.md` §16 and the design docs). The `component` field of every rule uses these owners.

| Decision | Effect on rules and model |
|---|---|
| Separate component types **heating** and **ventilation** (no longer inside plumbing) | WT §132–155 rules and PN-EN 12831 / 1264 / 16798 / PN-83/B-03430 rules are owned by `heating` / `ventilation` |
| New types **energy** (PV, battery, EV, earthing, lightning protection, solar thermal), **casework** (kitchen runs, wardrobes, vanities – kitchen bundle becomes a preset), **roofing** (covering, battens, flashings, gutters, downpipes, snow guards), **site-utilities** (connections, meters, tanks, soakaways, treatment plant, site cables, ground collectors) | PV / BESS fire rules → `energy`; rainwater outlets from `roofing` feed `site-utilities`; WT §31, §36 distances → `site-utilities` |
| **Structure in the kernel / building model** (foundations, columns, beams, lintels, ring beams, chimneys, railings) – no separate structure type | stairs, railings, chimneys, fire separation rules → `model` / `floorplan` |
| **Driveways and parking in site; paths and terraces in garden** | WT §14–19 access and parking rules → `site`; hardscape, steps and garden rules → `garden` |
| **Detached garage = second building model** placed by `site`; light structures (shed, carport, pergola) = garden objects | boundary-garage rules scope `building` with `kind: garage-detached` |
| **Earthworks inside site** (existing vs proposed terrain), retaining walls in garden | grading rules → `site` |
| **Classification code on every element** (IFC 4.3, Uniclass EF, Uniformat II) | `classification.yaml` default per kind; required by IFC export and schedules |
| **Finishes of every kind first-class** (floors, walls, ceilings, façade, roof surfaces, trims, build-ups, waterproofing) | `finishes.yaml` rules owned by `cladding` |
| **Site context** from Geoportal (EGiB, KIUT, MPZP, NMT), Google (3D tiles, imagery), OSM / BDOT10k | `pl-planning` limits come from the plot's zoning source (MPZP / WZ / plan ogólny), entered or imported |
| **Every component standalone, all inputs optional**; authoring by file / YAML / drawing / other interaction / external connector | rules evaluate on whatever data exists (three-valued logic) |

---

## 8. Open questions to verify

### 8.1 Legal and standards questions (ranked by impact)

| # | Question | Affects | Source note |
|---|---|---|---|
| 1 | Re-read every WT2026 row marked *verify* against the official text Dz.U. 2026 poz. 1579 (values partly from the August 2026 draft); confirm §394–395 wording | `pl-wt2026` (20 verify rows, 18 medium) | 01 §11.1 |
| 2 | Waste-bin place for SFH (§20): really no SFH exemption? Big impact on small plots | `wt26.site.waste-windows` | 01 §11.5; 04 §13.1 |
| 3 | Window-area limit A0max – still in WT2026 annex 7? If not, keep only in WT2002T | `energy` | 01 §11.2 |
| 4 | Chimney / flue outlet heights (WT2026 §141 → PN-89/B-10425 or PN-EN 15287-1?) | `model`, `heating` | 01 §11.3; 02 §16.10 |
| 5 | Stair headroom – no value found in either WT | `stairs` | 01 §11.4 |
| 6 | Exact scope of art. 102a–102c PB (Dz.U. 2026 poz. 1161): which proceedings, how the declaration is made | selection algorithm | 01 §0.1; 02 §16.2 |
| 7 | Smoke / CO detector obligation in SFH (Dz.U. 2024 poz. 1716, "lokal mieszkalny"): one per dwelling or per storey? | `pl-sector-law`, `lighting` | 02 §16.3 |
| 8 | ~~Garage gate 2.6 m for single-bay SFH garages~~ – settled 2026-12-01: §100 pkt 2 has no SFH or per-bay exception (§ 8.3). Open: external stairs 1.2 m / ≤ 10 risers for terrace steps | `openings`, `stairs` | 01 §11.6, 11.8 |
| 9 | Attic height rule (WT2002 §72 area share) and PN-ISO 9836:2022 height thresholds; is PN-ISO 9836 still required by the 2026 design regulation? | `spaces`, measures | 01 §11.7, 11.9 |
| 10 | Current WZ regulation and plan ogólny zone codes / standards (min PBC, max intensity), obszar uzupełnienia zabudowy | `pl-planning`, spatial development epic | 01 §11.11; 04 §13.10 |
| 11 | Gas-network regulation replacement (2013 regulation lapsed, not covered by art. 102a–c) | `landscape`, `site-utilities` | 01 §11.12 |
| 12 | Per-room ventilation airflows and transfer openings – PN-83/B-03430/Az3 still referenced by WT2026 annex 1? | `ventilation` | 01 §11.14; 02 §16.7 |
| 13 | PN-HD 60364-7-701 – current PKN edition (2010 vs newer HD adopting IEC 60364-7-701:2019) | `pn-hd-60364` | 02 §16.4 |
| 14 | N SEP-E-002 / N SEP-E-004 values (socket counts, install zones, cable depths, distances to trees) – paywalled | `installations-practice`, `landscape` | 02 §16.5; 04 §13.8 |
| 15 | PN-B-02151-2/-3 numeric tables and the editions referenced by WT | `acoustics` | 02 §16.6 |
| 16 | Design outdoor temperatures – national annex to PN-EN 12831-1 and municipality → climate zone map | `heating` defaults | 02 §16.9 |
| 17 | PV roof setbacks (SBF Polska / PSP / CNBOP guidance), energy-storage fire guidance | `energy` | 02 §16.15 |
| 18 | Septic tank / treatment plant notification articles; wells ≤ 30 m (zgłoszenie?); 1.5 m groundwater separation | `site-utilities`, `pl-prawo-budowlane` | 02 §16.13; 04 §13.3–13.4 |
| 19 | Tree-law amendment (60-day tacit consent) – in force? | `landscape` | 04 §13.5 |
| 20 | Zjazd geometry – performance-based road regulation (Dz.U. 2022 poz. 1518, amended 2025 poz. 1352); collect typical road-manager conditions | `site` | 04 §13.6 |
| 21 | VOC implementing regulation and Polish indoor-air limits (M.P. 1996) – current status | `eu-product-law`, `finishes` | 03 §17.7–17.8 |
| 22 | New CPR (EU) 2024/3110 transitional timeline for finishes hENs → DoP data model | `eu-product-law`, library | 03 §17.11 |
| 23 | Slip resistance has no binding PL class for dwellings – keep R10 bathroom rule as warning (proposed) | `finishes` | 03 §17.6 |
| 24 | Home play equipment default: EN 71-8 vs EN 1176/1177 | `landscape` | 04 §13.9 |
| 25 | IFC 4.3 predefined-type enums and full Uniclass codes – verify against IFC4X3_ADD2 and the NBS toolkit | `classification.yaml` | 05 §18.6, 18.8 |
| 26 | Default dimension units per sheet type (cm on plans, mm on details?) | sheets | 05 §18.9 |

### 8.2 Law / standard rules currently marked *verify*

| Rule | Title | Basis | Note |
|---|---|---|---|
| `wt26.site.waste-windows` | Waste-bin place – distance to windows and doors | §20 ust. 1 | No SFH exemption found in WT2026 §20 – verify the final text; until then a warning. |
| `wt26.site.waste-boundary` | Waste-bin place – distance to the boundary | §20 ust. 1–2 |  |
| `wt26.openings.door-no-threshold` | Internal doors without thresholds | §70 (verify) |  |
| `wt26.spaces.wc-compartment` | Separate WC – width and space in front of the bowl | verify (cf. WT2002 §83) |  |
| `wt26.stairs.stair-external-steps` | External stairs – risers and steps | §64 ust. 3 |  |
| `wt26.water.backflow` | Backflow protection | §111 (verify) |  |
| `wt26.sewage.stack-aav` | Air admittance valves on stacks | verify |  |
| `wt26.sewage.stack-no-flue` | No sewer venting into chimneys/ducts | verify |  |
| `wt26.sewage.sewer-backflow` | Rooms below the backflow level | verify |  |
| `wt26.heating.chimney-outlet-height` | Chimney outlet above the roof | §141 |  |
| `wt26.ventilation.vent-no-mixing` | No mixing of gravity and mechanical ventilation | verify |  |
| `wt26.gas.gas-bathroom-type-c` | Gas appliances in bathrooms – type C only | verify |  |
| `wt26.gas.gas-pipe-separation` | Gas pipes – separation from other services | verify |  |
| `wt26.gas.gas-lpg-below-ground` | Heavier-than-air gas – not below ground | verify |  |
| `wt26.electrical.elec-main-switch` | Main switch | verify |  |
| `wt26.electrical.elec-tns` | TN-S in final circuits | verify |  |
| `wt26.electrical.elec-routing` | Cables routed horizontally/vertically | verify |  |
| `wt26.electrical.elec-bonding` | Main and supplementary equipotential bonding | verify |  |
| `wt26.electrical.elec-fire-switch` | Fire switch | verify |  |
| `wt02.site.access-pedestrian` | Pedestrian access to the plot – width | §14 (verify) |  |
| `wt02.site.access-building` | Vehicle access to the building – width | §14 ust. 3 (verify) |  |
| `wt02.site.park-bay` | Parking bay – dimensions | §21 ust. 1 | Sources disagree for WT2002: 2.5 × 5.0 m (secondary, 2024 text) vs 2.3 × 5.0 m (older edit |
| `wt02.building.storey-technical-space` | Technical space > 2.0 m counts as a storey | §3 pkt 16 (verify) |  |
| `wt02.building.mezzanine` | Mezzanine – area share | §3 pkt 13 (verify) |  |
| `wt02.stairs.stair-external-steps` | External stairs – risers and steps | §69 ust. 3 |  |
| `wt02.heating.chimney-outlet-height` | Chimney outlet above the roof | §142 |  |
| `wt02.gas.gas-bathroom-type-c` | Gas appliances in bathrooms – type C only | §170–171 (verify) |  |
| `wt02.gas.gas-detection` | Gas detection with automatic shut-off | §158 |  |
| `wt02.building.ground-waterproofing` | Waterproofing of ground-contact elements | §315–317 (verify) |  |
| `sec.water.well-ordinary-use` | Own-needs well – ordinary water use | art. 33; pgg art. 4 |  |
| `sec.water.wwtp-groundwater` | Effluent infiltration – 1.5 m above groundwater | Rozp. 2019 (Dz.U. 2019 poz. 1311) – verify § |  |
| `eu.fgas.refrigerant` | F-gases – refrigerant of heat pumps/AC | Annex IV |  |
| `hd.703.sauna` | Sauna – temperature zones and cables | 703 |  |
| `hd.714.outdoor-ip` | Outdoor luminaires – minimum IP | 7-714 |  |
| `lps.risk-assessment` | Lightning risk assessment (PN-EN 62305-2) | PN-EN 62305-2; WT §53 ust. 2 (WT2002) |  |
| `pn.water.cold-temp` | Cold water ≤ 25 °C – separate from hot pipes | 3.6 |  |
| `pn.water.velocity` | Water flow velocity in pipes |  |  |
| `pn.ventilation.transfer-openings` | Transfer openings in doors of extract rooms | 3.2 |  |
| `pn.ventilation.16798-categories` | Ventilation per PN-EN 16798-1 (alternative) |  |  |
| `pn.acoustics.internal-partitions` | Partitions inside the house – sound insulation (recommended) |  |  |
| `pn.acoustics.services-noise` | Building-services noise in rooms |  |  |

### 8.3 WT 2026 paragraphs verified for the building checks (2026-12-01)

Read in the published text of Dz.U. 2026 poz. 1579 (WT 2026) and in the consolidated WT 2002 (Dz.U. 2022 poz. 1225).
The rows carry `verified: '2026-12-01'` in `rules/pl-wt2026.yaml`; Problems cite them as "WT 2026 § … (dawniej WT 2002 § …)".

| Check (rule id) | WT 2026 | Requirement | WT 2002 (dawniej) |
|---|---|---|---|
| Habitable room clear height (`wt26.spaces.h-habitable`) | §67 ust. 1 (tabela lp. 1 lit. a) | ≥ 2,5 m in a residential building | §72 ust. 1 |
| Window-to-floor ratio (`wt26.spaces.daylight-ratio`) | §53 ust. 2 | ≥ 1:8, window area in the clear frame opening | §57 ust. 2 |
| Direct daylight, rooms and kitchen (`wt26.spaces.daylight-direct`) | §87 ust. 1 | direct daylight required | §93 ust. 1 |
| Entrance door (`wt26.openings.door-entrance`) | §58 ust. 1 | ≥ 0,9 × 2,0 m in the clear | §62 ust. 1 |
| Door to habitable room / kitchen (`wt26.openings.door-habitable`) | §70 ust. 1 | ≥ 0,8 × 2,0 m in the clear | §75 ust. 1 |
| Bathroom / WC door (`wt26.openings.door-sanitary`) | §74 ust. 1–2 | ≥ 0,8 × 2,0 m, opens outward, openings in the lower part (≥ 0,022 m² with an open-flue gas appliance); sliding/folding allowed in non-public rooms (ust. 2) | §79 ust. 1–2 |
| Garage clear height (`wt26.spaces.h-garage`) | §100 pkt 1 | ≥ 2,2 m (2,0 m under services) | §102 pkt 1 |
| Garage entrance / gate (`wt26.openings.garage-door`) | §100 pkt 2 | "wjazd lub bramę garażową" ≥ 2,6 × 2,0 m in the clear; no SFH or per-bay exception | §102 pkt 2 (2,3 × 2,0 m) |
| Garage ventilation (`wt26.ventilation.garage-ventilation`) | §106 ust. 2 pkt 1 | unheated closed garage: openings ≥ 0,04 m² net per parking space | §108 ust. 1 (not re-read) |
| Ventilation of kitchen, bathroom, WC (`wt26.ventilation.vent-wet-rooms`) | §146 ust. 2; §149 ust. 2 | ventilation in rooms for people and rooms without a window; air flows from the rooms to the kitchen and the sanitary room | §147 ust. 2; §150 ust. 2 |
| Air-flow direction (`wt26.ventilation.vent-flow-direction`) | §149 ust. 1–2 | (was cited as §148, which sets the 20 m³/h per person supply) | §150 ust. 1–2 |
| Garage-to-house separation (`wt26.fire.fire-garage-separation`) | §287 ust. 5 | garage in a SFH: walls and slab ≥ REI 60, closures of openings ≥ EI 30 | – (not mapped) |
| Plot boundary, blank wall (`wt26.site.bnd-wall`) | §11 ust. 1 | ≥ 3 m | §12 ust. 1 pkt 2 |
| Plot boundary, windows/doors facing it (`wt26.site.bnd-opening`) | §11 ust. 2 pkt 1 | ≥ 4 m | §12 ust. 1 pkt 1 |
| Exterior wall U (`wt26.energy.u-wall`) | zał. 7 pkt 1.1 (tab. lp. 1 lit. a) | U_C(max) = 0,20 W/(m²·K) at ti ≥ 16 °C | zał. 2 |
| Exterior door U (`wt26.energy.u-door`) | zał. 7 pkt 1.2 (tab. lp. 4) | U(max) = 1,3 W/(m²·K) | zał. 2 |

Sources (URLs only):
- WT 2026 register entry: https://dziennikustaw.gov.pl/DU/2026/1579 (not readable by automated tools – robots-blocked)
- WT 2026 text read: https://inzynierbudownictwa.pl/wp-content/uploads/2026/12/Rozporzadzenie_z_dnia_20.11.2026_r.pdf (copy of the signed regulation, linked from https://inzynierbudownictwa.pl/nowe-warunki-techniczne-opublikowane-od-kiedy-obowiazuja/)
- WT 2002 consolidated text: https://api.sejm.gov.pl/eli/acts/DU/2022/1225/text.pdf

Caveat: the text was read from a copy of the signed act hosted by a trade journal, because the official register blocks automated
reads. Re-check against the register PDF once a human has it open; only the paragraph numbers and values above were compared.

---

## 9. Sources

Full list with URLs: `rules/sources.yaml` (115 keys). Research notes: `../01-building-regulations-pl.md`, `../02-installations.md`, `../03-interior-design.md`, `../04-landscape-site.md`, `../05-element-catalogue.md`. Method note: WT, PB and standard values were read through model-summarised extracts of the full texts; confidence per row reflects that.

**Law** (26)

- `wt2026-pdf` – Rozporządzenie MFiG z 20.11.2026 – warunki techniczne (Dz.U. 2026 poz. 1579) – https://dziennikustaw.gov.pl/DU/2026/1579
- `wt2002-tj-2022-1225` – WT2002 t.j. Dz.U. 2022 poz. 1225 – https://eli.gov.pl/eli/DU/2022/1225/ogl
- `pb-102a` – Ustawa z 31.07.2026 (Dz.U. 2026 poz. 1161) – art. 102a–102c PB – https://eli.gov.pl/eli/DU/2026/1161
- `pb-tj-2026-524` – Prawo budowlane t.j. Dz.U. 2026 poz. 524 – https://eli.gov.pl/eli/DU/2026/524/ogl
- `projekt-budowlany-2022-1679` – Rozp. w sprawie zakresu i formy projektu budowlanego t.j. Dz.U. 2022 poz. 1679 – https://api.sejm.gov.pl/eli/acts/DU/2022/1679/text.html
- `projekt-budowlany-2026-597` – Zmiana rozporządzenia o projekcie budowlanym Dz.U. 2026 poz. 597 – https://eli.gov.pl/eli/DU/2026/597/ogl
- `upzp-2023-1688` – Ustawa o planowaniu i zagospodarowaniu przestrzennym – reforma Dz.U. 2023 poz. 1688 – https://eli.gov.pl/eli/DU/2023/1688
- `dz-u-2024-1716` – Zmiana rozp. MSWiA o ochronie ppoż. – czujki dymu i CO (Dz.U. 2024 poz. 1716) – https://api.sejm.gov.pl/eli/acts/DU/2024/1716/text.html
- `noise-2014-112` – Rozp. MŚ – dopuszczalne poziomy hałasu (Dz.U. 2014 poz. 112) – https://eli.gov.pl/eli/DU/2014/112
- `uop-art52` – Ustawa o ochronie przyrody art. 52 – https://isap.sejm.gov.pl
- `uop-art87a` – Ustawa o ochronie przyrody art. 87a – https://isap.sejm.gov.pl
- `ias-2022-2649` – Rozp. RM – inwazyjne gatunki obce (Dz.U. 2022 poz. 2649) – https://api.sejm.gov.pl/eli/acts/DU/2022/2649/text.html
- `eu-1143-2014` – Reg. (EU) 1143/2014 – invasive alien species – https://eur-lex.europa.eu/eli/reg/2014/1143/oj
- `ustawa-o-lasach` – Ustawa o lasach art. 30 – https://isap.sejm.gov.pl
- `prawo-wodne` – Prawo wodne – https://isap.sejm.gov.pl
- `dz-u-2019-1311` – Rozp. – warunki wprowadzania ścieków do wód lub do ziemi (Dz.U. 2019 poz. 1311) – https://eli.gov.pl/eli/DU/2019/1311
- `pgg` – Prawo geologiczne i górnicze – https://isap.sejm.gov.pl
- `dz-u-2012-1247` – Rozp. RM – państwowy system odniesień przestrzennych (Dz.U. 2012 poz. 1247) – https://eli.gov.pl/eli/DU/2012/1247
- `udp` – Ustawa o drogach publicznych – https://isap.sejm.gov.pl
- `eu-2023-1464` – Reg. (EU) 2023/1464 – REACH Annex XVII entry 77 (formaldehyde) – https://eur-lex.europa.eu/eli/reg/2023/1464/oj
- `eu-2004-42` – Directive 2004/42/EC – VOC in paints – https://eur-lex.europa.eu/eli/dir/2004/42/oj
- `eu-cpr` – CPR (EU) 305/2011 and 2024/3110 – https://eur-lex.europa.eu
- `eu-2024-573` – Reg. (EU) 2024/573 – F-gases – https://eur-lex.europa.eu/eli/reg/2024/573/oj
- `eu-1253-2014` – Reg. (EU) 1253/2014 – ecodesign ventilation units – https://eur-lex.europa.eu/eli/reg/2014/1253/oj
- `eu-2015-1189` – Reg. (EU) 2015/1189 and 2015/1185 – solid-fuel ecodesign – https://eur-lex.europa.eu
- `eu-2024-1275` – Directive (EU) 2024/1275 – EPBD recast – https://eur-lex.europa.eu/eli/dir/2024/1275/oj

**Official** (2)

- `gov-oze-borehole` – gov.pl – odwiert pompy ciepła 30–100 m – https://www.gov.pl/web/national-contact-point-for-renewable-energy-sources/ground-source-heat-pump--borehole-from-30-m-to-100-m
- `nfos-mikroretencja` – NFOŚiGW Mikroretencja programme – https://www.gov.pl/web/nfosigw/mikroretencja

**Standard** (48)

- `pn-hd-60364` – PN-HD 60364 series – https://sklep.pkn.pl
- `pn-en-62305` – PN-EN 62305-1…4 lightning protection – https://sklep.pkn.pl
- `pn-en-50174-2` – PN-EN 50174-2 cabling installation – https://sklep.pkn.pl
- `pn-en-50173-4` – PN-EN 50173-4 home cabling – https://sklep.pkn.pl
- `pn-en-60617` – PN-EN 60617 / IEC 60617 graphical symbols – https://webstore.iec.ch
- `pn-en-14676` – PN-EN 14676 smoke-alarm siting – https://sklep.pkn.pl
- `pn-en-50292` – PN-EN 50292 CO-alarm installation – https://sklep.pkn.pl
- `pn-en-12056-2` – PN-EN 12056-2 – https://sklep.pkn.pl
- `pn-en-12056-3` – PN-EN 12056-3 – https://sklep.pkn.pl
- `pn-en-12831-1` – PN-EN 12831-1:2017 + NA – https://sklep.pkn.pl
- `pn-en-1433` – PN-EN 1433 drainage channels – https://sklep.pkn.pl
- `pn-en-124-1` – PN-EN 124-1 gully tops – https://sklep.pkn.pl
- `pn-en-14411` – PN-EN 14411:2016 ceramic tiles – https://sklep.pkn.pl
- `pn-en-16582` – PN-EN 16582 domestic pools – https://sklep.pkn.pl
- `pn-en-17210` – PN-EN 17210 accessibility – https://sklep.pkn.pl
- `pn-en-520` – PN-EN 520 gypsum plasterboards – https://sklep.pkn.pl
- `pn-en-805` – PN-EN 805 water supply outside buildings – https://sklep.pkn.pl
- `pn-b-10725` – PN-B-10725 (withdrawn) water connections – https://sklep.pkn.pl
- `pn-70-b-10100` – PN-70/B-10100 (withdrawn) plaster categories – -
- `en-1116` – EN 1116 kitchen coordinating sizes – -
- `en-1176-1177` – EN 1176/1177 playground equipment and surfacing – -
- `en-12004-1` – EN 12004-1 tile adhesives – -
- `en-12464-1` – EN 12464-1:2021 lighting of workplaces – -
- `en-12464-1-analogue` – EN 12464-1 used by analogy for dwellings – -
- `en-12600` – EN 12600 glass impact classes – -
- `en-1264-2` – EN 1264-2 UFH – -
- `en-13229` – EN 13229 inset appliances – -
- `en-13300` – EN 13300:2022 water-borne paints – https://www.evs.ee/en/evs-en-13300-2022
- `en-13329` – EN 13329:2016+A2:2021 laminate – -
- `en-13501-1` – EN 13501-1 reaction to fire – -
- `en-13888-1` – EN 13888-1:2022 grouts – -
- `en-14041` – EN 14041 resilient coverings – -
- `en-14749` – EN 14749 storage furniture safety – -
- `en-14891` – EN 14891 liquid-applied waterproofing – -
- `en-14915` – EN 14915 solid wood panelling – -
- `en-16165` – EN 16165:2021 slip resistance (replaces DIN 51130/51097) – https://dguv.de/ifa/pruefung-zertifizierung/pruefung-von-bodenbelaegen/faq-zur-din-en-16165/index-2.jsp
- `en-233` – EN 233 wallcoverings – -
- `en-235` – EN 235 wallcovering symbols – -
- `en-527-1` – EN 527-1 office desks – -
- `en-60335-2-31` – EN 60335-2-31 range hoods – -
- `en-622-5` – EN 622-5 MDF – -
- `en-747-1` – EN 747-1 bunk beds – -
- `en-iso-10545-13` – EN ISO 10545-13/-14 chemical/stain – -
- `en-iso-10545-7` – EN ISO 10545-7 PEI abrasion – -
- `en-iso-10874` – EN ISO 10874 floor use classes – -
- `en-iso-11654` – EN ISO 11654 sound absorption classes – -
- `iso-21542` – ISO 21542:2021 accessibility (PN-ISO 21542) – -
- `cie-150-2017` – CIE 150:2017 obtrusive light – -

**Secondary** (6)

- `ib-2026-12-01` – Inżynier Budownictwa – Nowe warunki techniczne opublikowane (2026-12-01) – https://inzynierbudownictwa.pl/nowe-warunki-techniczne-opublikowane-od-kiedy-obowiazuja/
- `muratordom-2026-08-31` – Murator – gminy bez planów ogólnych (2026-08-31) – https://muratordom.pl/prawo/formalnosci-budowlane/na-dzien-przed-terminem-wiekszosc-gmin-bez-planow-ogolnych-czy-grozi-nam-paraliz-inwestycyjny-aa-Fk4g-GFrs-TUQQ.html
- `kgpsp-note` – KG PSP – komunikat o zmianie rozporządzenia – https://www.gov.pl/web/kgpsp/zmiana-rozporzadzenia-mswia-w-sprawie-ochrony-przeciwpozarowej-budynkow-innych-obiektow-budowlanych-i-terenow2
- `warszawa-19115-83f` – Zgłoszenie zamiaru usunięcia drzewa (art. 83f uop) – Warszawa 19115 – https://warszawa19115.pl/en/-/zgloszenie-zamiaru-usuniecia-drzewa
- `eurofins-entry77` – Eurofins – REACH entry 77 – https://www.eurofins.com/en/consumer-product-testing/softlines-hardlines/news-articles/new-eu-formaldehyde-limits-for-furniture-how-to-comply-with-reach-entry-77-before-august-2026/
- `ib-slip` – Inżynier Budownictwa – odporność posadzki na poślizg – https://inzynierbudownictwa.pl/jak-ocenic-odpornosc-posadzki-na-poslizg/

**Practice** (3)

- `trade-practice` – Polish trade practice – -
- `practice` – Good practice – -
- `manufacturer practice` – Manufacturer instructions – -

**Manufacturer** (1)

- `bostik-cm` – Bostik Polska – CM measurement – https://www.bostik.com/poland/pl/blog/post/construction/emea/poland/carbide-measurement/

**law-lapsed** (1)

- `dz-u-2013-640` – Rozp. MG – sieci gazowe (Dz.U. 2013 poz. 640) – lapsed 2026-09-20 – https://api.sejm.gov.pl/eli/acts/DU/2013/640/text.html

**foreign-standard** (13)

- `din-18015-2` – DIN 18015-2 (equipment levels, used as reference) – -
- `din-18015-3` – DIN 18015-3 installation zones – -
- `din-18202` – DIN 18202:2019 tolerances – -
- `din-18534` – DIN 18534-1:2017 waterproofing classes – -
- `din-18920` – DIN 18920:2014 tree protection – -
- `din-4095` – DIN 4095 foundation drainage – -
- `bs-5837` – BS 5837:2012 trees and construction – -
- `dwa-a-138-1` – DWA-A 138-1:2024 infiltration – -
- `fgsv-m-vv` – FGSV M VV 2013 permeable paving – -
- `fll-2018` – FLL green roof guidelines 2018 – -
- `dguv-207-006` – DGUV 207-006 wet barefoot areas – -
- `merkblatt-2` – BVG Merkblatt Nr. 2 – Q-levels – -
- `nhbc-4-2` – NHBC Standards 4.2 – building near trees – -

**guideline** (8)

- `ktknpp-2014` – GDDKiA KTKNPP 2014 pavement catalogue – -
- `n-sep-e-002` – N SEP-E-002 – SEP guideline, residential electrical installations – -
- `n-sep-e-004` – N SEP-E-004:2014 – SEP guideline, cable lines – -
- `sbf-pv-2020` – SBF Polska PV fire guideline 2020 – https://www.gramwzielone.pl/?p=104125
- `miir-2017` – MIiR 2017 – Standardy dostępności budynków – -
- `gdos-ias` – GDOŚ invasive species guidance – -
- `zsp-standards` – Związek Szkółkarzy Polskich – minimum quality standards – -
- `nkba` – NKBA Kitchen & Bath Planning Guidelines – -

**data** (1)

- `imgw-panda` – IMGW-PIB PANDa design rainfall atlas – -

**handbook** (1)

- `neufert` – Neufert, Bauentwurfslehre – -

**internal** (3)

- `element-catalogue-8.2` – research 05 §8.2 room types – -
- `finishes-research` – research 03 – -
- `landscape-research` – research 04 – -
