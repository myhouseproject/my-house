# Rule-pack schema and expression grammar (v1)

Status: proposal for the my-house rule engine (backlog epic E40). Generated alongside `STANDARDS.md` on 2026-12-01.
Every file in this folder is generated from the research notes; the generator validates every `check` against the grammar below
(unknown functions, unknown `$params`, unused params, missing fields and duplicate ids fail the build).

## 1. Files

| File | Family | Selected when |
|---|---|---|
| `pl-wt2026.yaml` | legal – WT 2026 (Dz.U. 2026 poz. 1579, in force 2026-12-01) | **default** for every project |
| `pl-wt2002t.yaml` | legal – WT 2002, transitional | per project, opt-in: investor declaration (art. 102a–102c PB, until 2028-03-20) or §394 WT2026 (proceedings filed before 2026-12-01) |
| `pl-prawo-budowlane.yaml` | legal – permit / zgłoszenie classifier + procedure facts | always (PL) |
| `pl-projekt-budowlany.yaml` | legal – design scope/form: drawing requirements | always (PL) |
| `pl-planning.yaml` | legal – MPZP / WZ / plan ogólny / roads (project-specific limits) | always (PL); limits come from the plot's zoning source |
| `pl-sector-law.yaml` | legal – detectors, noise, nature, water, geology, geodesy, roads | always (PL) |
| `eu-product-law.yaml` | legal – REACH 77, VOC, CPR, F-gas, ecodesign, EPBD | always (EU) |
| `pn-hd-60364.yaml` | standard – electrical | always |
| `pn-en-installations.yaml` | standard – water, sewage, heating, ventilation, acoustics, lighting, alarms | always |
| `installations-practice.yaml` | practice – defaults (heights, circuits, lux), symbols | optional, on by default |
| `interior-practice.yaml` | practice – ergonomics, room templates, accessible profile | optional, on by default |
| `finishes.yaml` | standard + practice – finishes of every kind | always (classes), practice optional |
| `landscape.yaml` | standard + practice – site and garden | optional, on by default |
| `classification.yaml` | reference – element kind → owner, IFC 4.3, Uniclass EF, Uniformat II | always |
| `sources.yaml` | reference – source keys → title, URL, type | – |

## 2. Pack header

```yaml
pack:
  id: pl-wt2026                 # stable id; also the value of project.legal_basis for legal WT packs
  family: legal | standard | practice | standard+practice
  jurisdiction: PL | EU | PL/EU
  title: {pl, en}
  act: …                        # full title of the act / list of standards
  publication: …                # Dz.U. reference etc.
  version: 2026.12.01           # pack version (CalVer); bump on any rule change
  status: in-force | lapsed-transitional | practice | …
  in_force_from: 'YYYY-MM-DD'
  in_force_to: 'YYYY-MM-DD'     # optional (end of applicability)
  selection: <text or expression>   # how a project selects the pack
  default: true                 # optional – the default pack of its family
  notes: …
  # pl-wt2002t only:
  transitional_basis_detail: [{basis: art102a|art102b|art102c|par394|gap, ref, scope, condition, window, engine}]
  not_covered: [...]            # lapsed acts the transitional articles do not cover
  pack_diff: {same: n, differs: [slug], wt2002_only: [slug], wt2026_only_not_applicable: [slug]}
counts: {rules, defaults, drawing_requirements}
rules: [...]
defaults: [...]                 # optional
drawing_requirements: [...]     # optional
```

## 3. Rule

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `<pack-prefix>.<domain>.<slug>`; WT rules share the slug across packs (`wt26.site.bnd-wall` ↔ `wt02.site.bnd-wall`) |
| `title` | {pl, en} | short name |
| `domain` | enum | procedure, zoning, site, building, envelope, spaces, stairs, openings, finishes, furniture, electrical, lighting, water, sewage, heating, ventilation, gas, fire, energy, acoustics, landscape, utilities, documentation, products, accessibility |
| `component` | enum | owning component type id: project, site, site-utilities, garden, survey, floorplan, model, room, cladding (finishes), furnishing, casework, kitchen, bathroom, lighting (lighting & electrical), plumbing, heating, ventilation, energy, roofing, library, schedule, costs, sheet, documents |
| `applies_to` | [enum] | building types: sfh (all single-family variants), sfh-detached, sfh-semi, sfh-terraced, sfh-2dw, outbuilding, garage-detached, recreation, multi-family, public, any |
| `legal_basis` | object | `{act, ref, version, in_force_from, in_force_to?}` – `ref` is the § / clause |
| `kind` | enum | law \| standard \| practice \| draft |
| `severity` | enum | error \| warning \| info |
| `confidence` | enum | high (read in the primary text) \| medium (consistent secondary / long-standing value) \| verify (single secondary source or recalled) |
| `verified` | date | optional – the date the `legal_basis.ref` and the params were checked against the published text of the act (WT 2026: Dz.U. 2026 poz. 1579). Law rules without it are cited as "do weryfikacji" in Problems |
| `mode` | enum | `check` (default) or `classify` |
| `scope` | string | element kind the rule iterates over (see §6 for the variable it binds) |
| `check` | expression | §5 grammar; for `check` mode the rule is violated when the expression is false |
| `params` | map | thresholds referenced as `$name`; units are in the param name suffix (`_m`, `_mm`, `_m2`, `_m3`, `_pct`, `_kw`, `_kwh`, `_db`, `_c`, `_mpa`) unless obvious |
| `effect` | map | `classify` mode only: `{classify: {procedure: …}, priority: n, documents: […]}` or `{set: {attr: value}}` |
| `message` | {pl, en} | shown in Problems; placeholders `{subject}` (element label), `{actual}` (offending value(s) computed by the engine), `{$param}` |
| `fix_hint` | {pl, en} | how to fix (also used by the assistant to draft a fix) |
| `sources` | [string] | keys of `sources.yaml` or literal standard citations |
| `equivalent` | string | optional – the same rule in the other WT pack |
| `diff_vs_wt2026` | enum | `pl-wt2002t` only: `same` (same check and params, different § citation), `differs`, `wt2002-only`. The pack stays complete because exactly one WT pack is loaded per project |
| `note` | string | optional – caveats, pack-specific measuring rules |

### Severity policy (enforced by the generator)
- `practice` rules are never `error`.
- A `law` rule with `confidence: verify` is downgraded to `warning`.
- `standard` rules are `error` only when the standard is referenced by law (PN-HD 60364 core protection, PN-83/B-03430, PN-B-02151, EN 1264 limits) and confidence ≥ medium.
- Problems show severity + a confidence badge; rules with `confidence: verify` render "Do weryfikacji / To verify".

## 4. Defaults and drawing requirements

```yaml
defaults:                       # standards-driven defaults used when an element is created or a value is unset
- id, title{pl,en}, component, applies_to, scope,
  key: point.height_m           # attribute path written by the default
  value: 0.30 | {default: 0.30, range: [0.2, 0.4]} | [...]   # scalar, range object or table
  when: <expression>            # optional condition (same grammar)
  kind, confidence, legal_basis, sources, note?
drawing_requirements:           # required contents of a deliverable; drives sheet-set templates and pre-flight
- id, title{pl,en}, component, applies_to,
  deliverable: PZT | PAB | tiler sheet set | …
  contents: [ … ]               # checklist items
  scale?, precision?, check?    # optional machine check over the sheet/schedule
  kind, confidence, legal_basis, sources, note?
```
Defaults never overwrite a user-entered or measured value (claim status `measured/ordered/project` wins); they are written with status `assumed` and provenance `default:<id>`.

## 5. Expression grammar (MHR-expr v1)

```ebnf
check      = expr ;
expr       = or_expr [ "=>" expr ] ;                 (* implication, right-assoc, lowest precedence *)
or_expr    = and_expr { "or" and_expr } ;
and_expr   = not_expr { "and" not_expr } ;
not_expr   = "not" not_expr | cmp_expr ;
cmp_expr   = add_expr [ cmp_op add_expr ] ;
cmp_op     = "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "not" "in" | "contains" ;
add_expr   = mul_expr { ( "+" | "-" ) mul_expr } ;
mul_expr   = unary { ( "*" | "/" ) unary } ;
unary      = "-" unary | postfix ;
postfix    = primary { "." IDENT [ "(" [ args ] ")" ] | "[" expr "]" } ;   (* attribute, element method, index *)
primary    = NUMBER | STRING | "true" | "false" | "null" | PARAM | list | call | IDENT | "(" expr ")" ;
call       = FUNC "(" [ args ] ")" ;
args       = expr { "," expr } ;
list       = "[" [ args ] "]" ;
PARAM      = "$" ident ;   STRING = "'" … "'" ;   NUMBER = digits [ "." digits ] ;
```

Semantics
1. **Top-level implication** `guard => requirement`: the rule applies to an element only where `guard` is true; the element violates the rule where `requirement` is false. A check without `=>` is a pure requirement. `cond => false` is the idiom for "flag whenever cond holds".
2. **Three-valued logic.** A missing attribute evaluates to `unknown`. A guard that is `unknown` skips the element; a requirement that is `unknown` yields an *info* Problem "data missing for rule X" (never an error) so that standalone components with partial data stay usable.
3. **Booleans in arithmetic** coerce to 1/0 (`(a > 3) * $x + (a <= 3) * $y` selects a threshold).
4. **Dates** are ISO strings; `date + n` adds days; comparisons are lexical on ISO dates. `project.today` is the evaluation date; `project.application_date` (date of filing) selects time-windowed rules.
5. **Units**: lengths in m unless the attribute name ends in `_mm`/`_cm`; areas m², volumes m³, temperatures °C, power kW, energy kWh, sound dB(A), illuminance lx.
6. **Ordinal scales** (`ordinal(scale, value)`) come from the `defaults` entries with key `ordinal.<scale>` (slip_r, slip_abc, adhesive, deformability, grout, w_class, ac, load_class).
7. Inside `count/any/all/sum/min/max/avg(collection, expr)` the current item is `it`.
8. Element methods (`x.name(args)`) are provided by the owning component's vocabulary (e.g. `room.fits_circle(1.5)`, `door.nearby_points(2)`); the engine refuses packs that call a method no installed component declares.

### Functions

| Function | Meaning |
|---|---|
| `count(c[, pred])`, `any(c, pred)`, `all(c, pred)`, `sum(c, e)`, `min(c[, e])`, `max(c[, e])`, `avg(c[, e])` | aggregates over a collection (or a list literal) |
| `len(x)`, `abs(x)`, `round(x)` | basic |
| `exists(x)`, `is_set(x)` | attribute present / not null |
| `between(x, a, b)` | a ≤ x ≤ b |
| `distance(a, b)` | min horizontal distance in m between geometries (b may be a collection) |
| `dist_to_boundary(x)`, `dist_to_road(x)`, `dist_to_forest(x)` | min horizontal distance to plot boundary / carriageway edge / forest boundary |
| `intersects(a, b)`, `inside(a, b)`, `within(a, b, d)` | 2D topology |
| `in_zone(x, zone)` | element inside a derived zone volume (`bath_0/1/2`, `pool_0/1/2`) |
| `area(x)`, `ratio(a, b)`, `slope_pct(x)`, `angle_deg(a, b)`, `height_above(a, b)`, `depth_below_ground(x)` | geometry helpers |
| `ordinal(scale, v)` | position on an ordinal scale |
| `ip_water(code)`, `ip_solid(code)` | digits of an IP code (`IPX4` → 4) |
| `fire_class_at_least(cls, ref)` | EN 13501-1 comparison |
| `sunlight_hours(room, day, window, min_angle_deg)` | sun study result (model + site) |
| `obstruction_ok(window, angle_deg, far_limit_m, ref_min_m)` | WT daylight obstruction test |
| `date(s)`, `nearest(c, x)`, `overlap(a, b)`, `matches(s, re)`, `starts_with(s, p)`, `upper(s)`, `lower_of(a, b)`, `higher_of(a, b)` | utilities |

## 6. Scopes and bound variables

A rule's `scope` names the element kind; the check refers to it through a variable. Most scopes bind a variable of the same name;
the exceptions are:

| scope | variable | scope | variable |
|---|---|---|---|
| building_wall | `wall` | parking_group | `group` |
| gas_appliance | `appliance` | gas_meter | `meter` |
| ventilation_unit | `unit` | air_terminal | `terminal` |
| heating_system, plumbing_system | `system` | bonding_conductor | `bonding` |
| casework_run | `run` | ev_charger | `charger` |
| garden_object | `object` | irrigation_zone | `zone` |
| plant_group | `group` | surface_site | `surface` |
| thermal_element | `element` | thermal_bridge | `bridge` |
| ground_collector, solar_collector | `collector` | service_point | `point` |
| cable_route | `route` | drain_branch | `branch` |
| utility_line | `line` | variant_diff | `diff` |

Always available: `project` (legal_basis, application_date, today, building_type, profiles, zoning.*, climate_zone, wind_zone, frost_depth_m, crs, documents, roles, stage, procedure, …), `site`, `plot`, `building` (the building that owns the element), `dwelling`.

## 7. Legal-basis selection algorithm

1. Every project (workspace) has `legal_basis` ∈ {`pl-wt2026` (default), `pl-wt2002t`}, `application_date` (planned or actual filing date) and, for `pl-wt2002t`, `wt2002_declaration` ∈ {`art102a`, `art102b`, `par394`}.
2. The engine loads: the selected WT pack + all always-on legal packs + standards packs + enabled practice packs (per-project toggles).
3. Within a pack, a rule is active when `legal_basis.in_force_from ≤ project.application_date ≤ legal_basis.in_force_to` (time-windowed rules such as EP 70 → 63 from 2030, solar duty from 2029-12-31).
4. `pb.fact.transitional-deadline` blocks `pl-wt2002t` + `art102a` for applications after 2028-03-20; the engine warns from 2027-12-20.
5. Switching the legal basis re-runs all checks and shows a **pack diff** (rules whose `equivalent` has different params/check) in the impact view.
6. Waivers: a user may accept a Problem with a reason (stored on the element, shown in the issued-sheet pre-flight); `error` + `law` waivers require the designer role.

## 8. Vocabulary used by the current packs (generated)

Attributes referenced per root variable. This is the minimum each owning component must publish (via `SemanticModel` tables or element schemas) for the packs to evaluate; new attributes must be added to the component's vocabulary file first.

- **access**: crosses_ditch, culvert_dn_mm, kind, new_or_changed
- **appliance**: built_in, flue, flush_to_tall_unit_or_wall, front_clearance_m, has_exhaust_duct, has_makeup_air, height_above_hob_m, hob_width_m, in_corner, insulated_panel_to_fridge, interlocked, kind, kw, landing_left_m, landing_right_m, maker_min_height_m, maker_vent_cm2, mode, room, terminal, terminal_height_m, type, vent_area_cm2, vented, width_m
- **battery**: has_bms, has_firefighter_switch, kwh, on_escape_route, room
- **bin_place**: adjoins_neighbour_bins, at_road_boundary, open_air
- **board**: has_circuit_category, has_main_switch, has_spd, is_main_dwelling_board, is_origin, rcds, spd_type
- **bonding**: cs_mm2, kind, largest_pe_mm2, mechanically_protected
- **branch**: bends, dn, drop_m, gradient_pct, length_m, min_gradient_pct, vented
- **bridge**: frsi
- **building**: boundary_wall_has_openings, boundary_wall_length_m, crosses, detached, earth_resistance_ohm, ep_kwh_m2a, exposed_site, facade_on_line, fire_resistance_class, fire_zone_volume_m3, footprint_pn_iso_9836_m2, foundation_earth_connected_to_met, foundations, ground_floor_projection_area_m2, has_basement, has_electrical_installation, has_fire_switch, has_foundation_earth_electrode, has_lps, has_main_earthing_terminal, has_mvhr, has_openings_facing_boundary, has_pv, has_suitable_ground_room, has_telecom_duct_entry, heat_load_w, heated_area_m2, height_m, height_per_plan_definition_m, kind, lightning_risk_assessed, mechanical_ventilation, n50, new_build, openings, overhead_supply, radon_measures, reduced_distance_basis, residential, roof_combustible, roof_nro, solar_devices, solar_unsuitable_justified, storeys_above_ground, timber_frame, upper_storeys_area_m2, wall_rei_min, walls_nro, waterproofed_against_pressure, windows, zeb_co2_threshold, zero_emission
- **charger**: builtin_dc_detection, circuit_dedicated, connector_height_m, has_rdc_dd, local_tt, open_pen_protection, own_overcurrent_device, rcd_ma, rcd_type, vehicle_outdoors
- **chimney**: has_combustion_flue, has_cowl, outlet, outlet_ok_per_pn_89_b_10425
- **circuit**: conductor_cs_mm2, conductor_material, disconnect_time_s, earthing, final, has_afdd, has_overcurrent_device, i2_a, ib_a, in_dwelling, installation_method, iz_a, iz_derated_a, purpose, ra_ohm, rated_a, rcd_ma, selv, serves_lighting, serves_outdoor, serves_outdoor_lighting, serves_room_kind, serves_sockets, uses_pen, vdrop_pct
- **collector**: depth_m, has_expansion_vessel, has_safety_valve, kind, stagnation_protection
- **diff**: base, footprint_change_pct, impact_area_changed, max_dimension_change_pct, storeys_change, use_changed
- **door**: between_garage_and_house, clear_height_m, clear_width_m, ei_min, internal, kind, nearby_points, opens_outward, pull_side_clear_m, room, self_closing, serves_room_kind, threshold_mm, vent_area_m2
- **drain**: kind, load_class, required_load_class
- **duct**: area_m2, crosses_dwelling_separation, height_grille_to_outlet_m, in_unheated_space, insulation_mm, kind, min_side_m, penetration_ei_min
- **dwelling**: design_method, has, has_fire_alarm_system, has_mechanical_ventilation, lpg_cylinder_max_kg, lpg_cylinders_indoor, occupants, points, rooms, split_sunlight_ok, storage_area_m2, supply_air_m3h, supply_l_s_m2, usable_area_m2, windows_on_two_orientations
- **edge**: drop_m, has_guard, kind, side_clearance_m, stair_height_m
- **element**: delta_t_k, ground_contact, has_waterproofing, kind, phase, ti_c, u_limit, u_w_m2k
- **emitter**: circuit_rcd_ma, electric, has_room_control, kind, metal_grid_to_pe, rated_for_zone_1, room, under_window
- **equipment**: has_antivibration_mounts, lp_at_boundary_db, noise_source, outdoor
- **fence**: has_sharp_elements, height_m, sharp_elements_min_height_m, type
- **fixture**: area_m2, axis_to_next_fixture_m, axis_to_side_m, bowl_axis_spacing_m, depth_m, double, floor_fall_pct, flow_ls, front_clear_depth_m, glass_beyond_head_m, has_trap, kind, landings_m, max_outlet_c, room, served_shower_flow_ls, tap_clears_sash, thermostatic, trap_seal_mm, under_window, walk_in, width_m, window_sill_m
- **flue**: area_m2, kind, serves
- **furniture**: access_sides_clear_m, depth_m, diagonal_m, double, edge_length_per_seat_m, facing_hinged_wardrobe, foot_clear_m, freestanding, guard_above_mattress_m, height_m, kind, min_clear_to_obstacle_m, nearby_points, screen_perpendicular_to_window, sit_stand, user_min_age, viewing_distance_m, wall_anchored
- **gate**: clear_width_m, kind, on_road_boundary, opens_into_plot
- **group**: area_m2, at_road_boundary, kind, neighbour_parking_adjoins, plants_per_unit, screened_by_hedge, spaces, species, uncovered
- **heat_source**: base_noncombustible_m, combustible_protected, combustion_air_m3h, condensate_to_drain_with_trap, dist_to_combustible_m, external_air_duct, front_strip_m, fuel, kind, kw, onsite_fossil_co2_t_m2a, outdoor_unit, outdoor_unit_in_corner_or_recess, outdoor_unit_present, outdoor_unit_under_bedroom_window, produces_condensate, refrigerant, room, room_sealed, safety_zone_elements
- **level**: avg_clear_height_m, kind
- **line**: buried, chambers_at_corners, cover_m, crossings, discharge_to, gradient_pct, has_boundary_chamber, has_chamber_at_turns_over, in_protective_duct, is_connection, length_m, max_chamber_spacing_m, medium, meter_cabinet_accessible_from_public, meter_cabinet_on_boundary, meter_well, outside_building, parallel_neighbours, parallel_to_foundation, sewer_crossings, under_driveway, under_road
- **loop**: area, below, field_area_m2, field_aspect, field_max_side_m, insulation_r_below, joint_at_doorways, length_m, pipe_od_mm, room, screed_cover_mm, screed_type, surface_temp_c, zone
- **meter**: explosion_zone_m, height_m, main_valve, main_valve_height_m, main_valve_outdoors, nearest_burner, room_kind
- **object**: access_slope, certified_cover, circuit_rcd, excavation_depth_m, fence_height_m, free_fall_height_m, has_fish, has_gas, has_shallow_shelf, ip_min, kind, lpg_cylinder_kg, max_depth_m, open_fire, safety_grid, supplementary_bonding_incl_reinforcement, surfacing, ventilated_cabinet
- **opening**: exterior, faces_boundary, glazing_lowest_edge_m, host_wall, outer_edge, safety_glass
- **parking**: accessible, aisle_width_m, angle_deg, group_spaces, length_m, parallel, vehicle, walkway_alongside, width_m
- **path**: avg_lux, cross_fall_pct, glare_at_eye_level, kind, lit, longitudinal_pct, main_entrance, width_m
- **pavement**: base_mm, base_no_fines, bedding_grading, bedding_mm, board_gap_mm, cross_fall_pct, falls_away_from_building, falls_to_neighbour, falls_toward_garage, frost_layer_mm, has_channel_drain_at_garage, has_drainage, has_edge_restraint, has_stabilisation_grid_or_geotextile, joint_mm, kind, longitudinal_pct, material, max_grade_change_pct_per_3m, permeable, subgrade_e2_mpa, substructure_fall_pct, unit_thickness_mm, use, void_under_joists_mm
- **pipe**: branch_volume_l, crossings, has_circulation, in_heated_floor_same_user, insulation_mm, medium, parallel_neighbours, required_insulation_mm, velocity_ms
- **plant**: genus, kind, location_sun_hours, mature_crown, mature_crown_m, mature_height_m, mature_width_m, new, recommended_boundary_distance_m, root_barrier, species
- **plot**: area_m2, boundary, building_access, has_access_easement, has_or_plans_housing, has_public_road_access, in_sewered_area, large, pedestrian_access, road_manager_reduction, road_setback_required_m, square_16x16_fits, vehicle_access, width_m
- **point**: backflow_class, behind_appliance, behind_door_swing, cct_k, ceiling_void_mm, dist_to_light_m, dist_to_wall_m, dn, door, fixed, fixture_min_dn, height_m, ip, kind, level_m, on_ceiling, on_handle_side, outdoor, pair_cold, protected_by, pull_cord, purpose, rated_for_zone_1, recess_depth_mm, recessed, room, selv, selv_12v, side_relative_to, trespasses_boundary, upward_light_ratio, voltage_ac
- **product**: category_2004_42, construction_product, dop_number, ecodesign_compliant, erp_1253_2014_compliant, harmonised_standard_covered, hcho_label, hcho_mg_m3, kind, kw, placed_on_market, refrigerant_gwp, releases_formaldehyde, self_contained, size_m, standard, voc_g_l, voc_limit_2004_42, wood_based_or_furniture
- **project**: application_date, building_type, business_use, children_present, climate_zone, climate_zone_temp_c, crs, crs_for_longitude, delivery_route_ok_for, design_outdoor_temp_c, detectors_installed, documents, dwellings, earthing, finishing_complete_date, frost_depth_m, hardiness_zone, has_mvhr, has_ufh, jurisdiction, kind, legal_basis, occupancy_date, owner_is_private_person, procedure, profiles, purchase_date, roles, stage, today, vertical_datum, wants_grant, wind_zone, wt2002_declaration, zoning
- **projection**: building_reduced_distance, faces_boundary, kind
- **pv_array**: ac_rcd_type, clear_around_chimneys_and_windows, dc_cable_type, dc_cabling_outside_or_enclosed, dc_isolation_near_modules, has_dc_isolator, has_firefighter_switch, inverter_can_feed_dc_fault, inverter_room_kind, kw, min_edge_setback_m, module_level_shutdown, mount, roof_covering_nro, roof_load_checked, warning_labels_planned
- **railing**: climbable_horizontal_infill, function, height_m, max_gap_m
- **ramp**: kind, landings, outdoor_uncovered, pedestrian, rise_m, run_m, slope_pct
- **roof**: accessible, anti_shear, area_m2, building_height_m, downpipes, eaves_protect_walls, edge_guard_height_m, fall_pct, green, green_saturated_load_kg_m2, has_access_ladder, has_gutters, has_roof_hatch_min, kind, load_capacity_kg_m2, main_pitch_deg, needs_access, pitch_deg, plan_area_m2, ridge_direction_matches
- **roof_window**: faces_boundary
- **room**: absorptive_area_m2, accessible, all_circuits_rcd, all_fuel_appliances_room_sealed, appliance_doors_into_aisle, avg_clear_height_counted_m, balanced_mechanical_ventilation, below_ground, cables_heat_resistant_c, ceiling_heights_over, ceiling_system, circuits_rcd_except_heater, clear_height_after_ceiling_m, clear_height_m, clear_zone_front_of_wc_ok, cm_measurements, cooker, daylight_target_300lx_share, door_ei_min, door_to_house_ei_min, elements, emitters, entrances, estimated_lux, extract_m3h, fits_circle, floor_area_m2, floor_covering_scheduled, gas_appliances_all_type_c, gas_boiler_kw, gas_input_limit_w_per_m3, gas_input_w_per_m3, gravity_ventilated, habitable, hard_surfaces, has_extraneous_metal_parts, has_fuel_appliance, has_gas_appliance, has_gas_detector_with_shutoff, has_local_bonding, has_lpg_appliance, has_open_flue_appliance, has_own_extract_duct, has_shower_and_wc_and_basin, has_sloped_ceiling, has_window, has_work_triangle, heat_load_w, heated, heater_zone_clear, hood_into_shared_gravity_duct, in_attic, in_dwelling_building, kind, kitchen_aisle_m, level_shower_min_m, lighting_switchable_from_each_entrance, lrv_contrast_door_wall, lrv_contrast_floor_wall, mechanical_extract, mechanical_ventilation, min_circulation_m, min_clear_height_m, min_height_under_services_m, min_width_m, natural_vent_area_m2, only_gas_cooking, openable_window_area_m2, parking_spaces, points, recessed_lights, requires_daylight, roof_windows, separate_fire_zone, separating_slab_rei_min, separating_walls_rei_min, services_noise_db, slab_rei_min, target_lux, task_lux, ugr, volume_m3, wall_air_inlets, walls_ei_min, wc_transfer_space_m, windows, work_triangle_legs_m, work_triangle_m
- **route**: carries_power, concealed, depth_mm, has_divider, in_plaster, in_room_kind, orthogonal_to_edges, parallel_with_data_m, plaster_cover_mm, rcd_protected, segregation_mm
- **run**: corner_front_clash, depth_m, doors, front_clearance_m, hanging, kind, knee_space_at_sink_and_hob, length_m, min_clearance_m, prep_zone_m, room, top_m, worktop_height_m, worktop_length_m, worktop_points
- **schedule**: has_measure, kind
- **sheet**: dimensions, has_material_and_colour_notes, kind, scale_denominator, underlay_date, underlay_kind
- **site**: above_ground_gfa_m2, available_flow_l_min, backflow_level_m, buildings, city_centre, contamination_sources_15, easements, electricity_meters, ev_precabling_all_spaces, ev_ready_duct, excavations, footprint_pn_iso_9836_m2, forest_nearby, foundations, gas_lines, grading, habitable_openings, habitable_windows, low_points, manure_stores, min_fall_away_from_building_pct, neighbour_residential_walls, other_buildings, overhead_line_strips, parking_spaces, paving_below_plinth_mm, pbc_area_m2, points, pollution_sources, power_cables, power_cables_in_duct, radon_priority_area, rainwater, recreation_within_8m, residential_buildings, retention_fee_flag, road_ditches, sealed_share_pct, sewer_lines, shrinkable_clay, soil_frost_susceptible, soil_kf_ms, tree_crowns, trees_hedges, trenches, untreated_infiltration, water_demand_m3_per_day, water_sewer_lines, water_source, wwtp_biological_drains
- **slab**: area_m2, heated, host_room, kind, perimeter_insulation_r
- **soakaway**: bottom_above_max_groundwater_m, excavation_depth_m, medium, reduced_area_m2, storage_l
- **stack**: openings_within, terminal_above_roof_m, under_eaves, vent_top_m, vented_through_roof, vents_into_flue
- **stair**: external, flights, going_m, has_handrail, has_light_point, has_winders, landings, min_headroom_m, riser_m, risers_total, serves_entrance, switchable_from_both_ends, tread_fall_pct, usable_width_m, winders
- **surface**: area, area_m2, bath_rim_plus_m, board_layers, board_type, continues_through_doorway, exterior, external_wall, finish, fire_rated_assembly, flatness_spec_mm_per_2m, has_grab_bar_blocking, has_grazing_light, kind, l_shaped, max_run_m, max_transition_step_mm, plaster_category, primed, q_level, required_w_class, room, screed_cm_limit_pct, screed_cm_pct, stud_spacing_mm, substrate, substrate_moisture_pct, substrate_type, within_heater_safety_zone, zone
- **system**: backflow_device_after_meter, design_supply_c, dhw_tap_temp_c, fill_backflow_class, has_booster, has_dhw, has_expansion_vessel, has_fill_connection, has_meter, has_prv, has_rainwater_use, has_safety_valve, has_storage_heater, has_temperature_limiter, medium, meter_location, rainwater_connected_to_potable, stacks, static_pressure_mpa, steam, thermal_disinfection_c, top_up_air_gap
- **tank**: above_ground, adjoins_neighbour_tank, catchment_m2, cover_and_vent, dop_number, has_inlet_filter, has_overflow_to, kind, product_standard, required_distance_m, vent_above_openings_m, vent_height_m, vented_via_stack, volume_m3, watertight
- **terminal**: above_bed, at_ground_level, bottom_height_m, kind, room, serves, wall_habitable_windows
- **tree**: existing, fruit_tree, girth_at_5cm_cm, notification_threshold_cm, planned_action, protection_fence_planned, removal_notified, removal_permit, root_protection_zone
- **unit**: airflow_m3h, annual_hours, has_bypass, has_frost_protection, heat_recovery_pct, kind, sfp_w_m3h
- **wall**: acoustic_class_meets, adjacent_sanitary, between_rooms, exterior, faces_boundary, fire_wall, has_openings, internal, on_boundary, part_of, r_a1_db, reduced_distance_basis, rei_min, separates_dwellings
- **well**: apron_fall_pct, apron_width_m, axis, depth_m, has_pump, head_height_m, kind, shared_on_boundary, use, yield_m3d
- **window**: area_m2, child_lock, floor_above_ground_m, g_total, has_guard, onto_balcony_or_terrace, orientation_not_north45, permanently_shaded, room, safety_glazing_to_min, sill_m
- **work**: affects_external_walls, affects_structure, area_m2, building_height_m, building_kind, capacity_m3d, count_on_plot, cross_section_m2, depth_m, derogation, detached, dist_to_boundary_m, filed_date, footprint_m2, granted_date, height_m, impact_within_own_plot, kind, kw, kwh, max_cantilever_m, max_span_m, month_day, objection_waived, ornithological_check, own_housing_needs, procedure, public_place, road_class, roof_area_m2, start_date, storeys, structural, usable_area_m2, volume_m3
- **zone**: backflow_class, below_frost_depth, drain_valves_at_low_points, fertigation, flow_l_min, head_spacing_m, head_types, kind, throw_radius_m
