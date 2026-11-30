# Power BI Service and Microsoft Fabric, reverse-engineered for "my-house"

Platform analyst research, state as of late 2026 (sources read 30 Nov – 1 Dec 2026).

**Scope.** This document takes Power BI Service and Microsoft Fabric apart as a product and as a platform: the shell, the workspace, the item model, how items reference each other, lifecycle/ALM, the platform architecture, and the UX patterns. Every major section ends with **Implication for my-house**, which maps the mechanism to a browser-based home design platform (architecture, interiors, landscape) that uses construction vocabulary.

**Accuracy conventions.**
- Statements without a qualifier come from Microsoft Learn or the official Fabric/Power BI blogs. All of them are in the Sources list.
- **[inference]** marks my own reading of how a mechanism must work when Microsoft does not document it.
- **[general knowledge]** marks something I know from using the product but did not re-verify in a source during this research.
- **[not documented]** means I looked and found no public description.
- Preview features are labelled. Fabric moves monthly, so treat counts and limits as of the date above.

---

## 0. Executive model in one page

Fabric reduces to a few nouns. Most of the product is these nouns plus consistent UX around them:

| Fabric noun | What it is | my-house analogue (proposed) |
|---|---|---|
| **Tenant** | One Fabric instance per organisation, aligned with an Entra tenant | Organisation / studio account |
| **Capacity** | A pool of compute (CUs) that workspaces are assigned to, billed per SKU | Compute plan: rendering, solver, BIM-check budget |
| **Domain** | Business grouping of workspaces, used for governance and catalog scoping | Portfolio / region (e.g. "Baltic coast projects") |
| **Workspace** | Container of items, plus roles, Git connection, capacity binding, identity | **Project** (one house / one plot) |
| **Folder** | Up to 10 levels of organisation inside a workspace | Phase folders: Concept / Permit / Execution |
| **Item** | A typed, ID'd object with a definition (parts), an editor, settings, permissions, lineage | **Design element document**: Survey, Floor plan, Model, Elevation, Schedule… |
| **Task flow** | A logical diagram on the workspace that groups items into tasks; it is not data flow | **Project process map** (RIBA/HOAI-style stages) |
| **Lineage** | Data-dependency graph derived from item references | **Dependency graph** (Survey → Site plan → Floor plan → Model → Drawings) |
| **OneLake** | One logical lake per tenant: workspace = container, item = folder, Delta tables | **One project store** (geometry, point clouds, product data) |
| **Shortcut** | A symlink in OneLake to data in another item or an external store | **Reference / xref** to another project's or a supplier's data |
| **Semantic model** | Business model (tables, relationships, measures) that reports bind to | **Building model** (rooms, elements, relationships, quantities) that drawings/schedules bind to |
| **Report** | Visual canvas bound to one semantic model | **Sheet / drawing set** bound to one building model |
| **Pipeline** | Orchestration DAG of activities with dependency conditions | **Build/check pipeline** (regenerate drawings, run code checks, export IFC) |
| **Activator** | Event → condition → action rule engine | **Watcher**: "when a wall moves, re-run daylight analysis" |
| **Deployment pipeline** | Dev → Test → Prod stages of paired workspaces | **Design → Permit → Construction** stage promotion |
| **App (org app)** | Curated, audience-scoped package of items for consumers | **Client presentation / contractor package** |

---

## 1. Shell and navigation

### 1.1 The global chrome

The Fabric portal (app.fabric.microsoft.com, shared with Power BI at app.powerbi.com) has a fixed chrome:

- **Top bar:** "Search, Help (?), Feedback, Notifications, Settings, and Account manager." The account manager (profile photo) shows workspace type, trial status and organisational context.
- **Left navigation pane:** switches between views ("Home, Browse, Workloads, OneLake, and more") and opens workspaces. Below the static entries it shows the current/open workspaces. Lower left there is an **experience switcher** (Fabric vs Power BI view).
- **Content area:** hosts a hub page (Home, OneLake catalog, Monitor…) or one or more open items.

Nav-pane entries (Fabric experience) **[general knowledge, partly confirmed]**: Home, Workspaces, OneLake (catalog), Monitor, Real-Time, Workloads, Create, Browse, plus the open workspaces and open items. The Home article confirms Home, Browse, Workloads, OneLake and Workspaces explicitly. Monitor and Real-Time are documented as hubs on their own pages. "Create" is documented as "Start a new item or task flow."

### 1.2 Home

Home is "your personalized Fabric start page". It contains:
- **Your content**: "Recent workspaces, recent items, and favorites".
- **Task flow templates**, shown in the first row when enabled in the tenant.
- Learning and getting-started resources.
- **Create** / new item. Items go to the active workspace by default: "When you create a new item, it's added to the active workspace unless you choose a different one."

### 1.3 Create, Browse and New item

- **New item pane** (from a workspace): items are grouped by task. Each task "represents daily job-to-be-done when you build a data solution: get data, store data, prepare data, analyze and train data, track data, visualize data, and develop data". Inside a group, item types are sorted alphabetically. The pane has search and **Favorites** (star an item type, and Favorites becomes the default view). **Import** creates items from external files.
- Items created from Home or the Create hub land in the **workspace root**. Items created inside a folder land in that folder.
- **Browse** holds recent items, favourites and items shared with you **[general knowledge; not re-verified]**.

### 1.4 OneLake catalog (Explore / Govern / Secure)

The OneLake catalog is the tenant-wide discovery and governance surface. It has three tabs:

- **Explore** (the default): "an items list with an in-context item details view that makes it possible to browse through and explore items without losing your list context." Columns: Name, Type, Owner, Refreshed, Location (workspace), Endorsement, Sensitivity. Filters: **All items / My items / Endorsed items / Favorites**, an item-type *category* selector (e.g. "Data types" vs "Insight types"), a **tags** selector, a **workspace** filter, and a **domain selector**. The domain selection persists across sessions and re-themes the catalog with the domain's image. Supported items expand in place down to tables, and selecting a table shows its columns. The catalog is also embedded in Teams, Excel and Copilot Studio, and exposed through a Catalog Search REST API.
- **Govern**: "domains, endorsements, metadata scanning, policies, and governance insights", plus admin areas (workspaces, capacities, tenant settings). Its core concept is **Governance Health** with **Recommended Actions**. Tenant settings such as Item Recovery now live under *OneLake catalog > Govern > Configurations*.
- **Secure**: "a unified view of workspace roles and OneLake security roles across items". From here admins audit permissions and create, edit or delete security roles.

### 1.5 Workload hub

"The workload hub is the central place in Microsoft Fabric where you can view all available workloads. Each workload is associated with one or more item types."
- **My workloads** are workloads already added and usable. **More workloads** are published by Microsoft or partners but not added yet.
- A workload details page lists its **item types**, "Compatible with", publisher support, and videos/screenshots.
- Workloads are **added at capacity level**: "Once added, the workload is available in all workspaces assigned to the selected capacities, and only those workspaces can create its items."
- Each user must consent to the workload's Entra app on first use, or a tenant admin consents for everyone. Unverified partner workloads need two tenant settings and security-group scoping.

### 1.6 Monitor hub

The Monitor hub (preview) is "the unified observability pane in Microsoft Fabric. It brings job execution health, alerts, capacity, agents, and application telemetry together in one place." Its pages are **Job runs, Applications, Capacity and cost, Agents, Alerts**.
- **Job runs**: one row per run, with a colour-coded **Last run status** (In progress, Succeeded, Failed, Canceled) and sortable columns. **Manage view > Column options** and **Save view** are available. Filters: time range, Item type, Status, Workspace. Keyword search covers only the loaded page. Actions: open item, open detail page, and **Investigate** (preview) on failed pipeline runs, which starts a read-only investigation by the Operations agent.
- Supported job types include Copy Job, Dataflow Gen2, dbt Job, Experiment, Graph model, Lakehouse, Map, Notebook, Pipeline, Semantic model, Spark job definition, User data function, and others.
- Users "only see activities for Fabric items you have permission to view."

### 1.7 Real-Time hub

"Real-Time hub is single, tenant-wide, unified, logical place for streaming data." It lists:
- all **data streams** (eventstream outputs) and KQL tables you can access;
- **Microsoft sources** (Event Hubs, IoT Hub, …);
- **Fabric events**: capacity overview events, **workspace item events** (create/update/delete of items; Power BI items not yet supported), **OneLake events** (file/folder create/modify/delete), and **job events** (job started, succeeded or failed, e.g. a pipeline run or semantic model refresh);
- **Azure events** (Blob Storage).

Actions: create streams, open the parent eventstream to process them, route to a KQL database to analyse them, and **set alerts** (which creates Activator rules) to act on them.

### 1.8 Multitasking: tabs, multiple active workspaces, object explorer

Announced 11 Dec 2025 (Fabric experience only, not Power BI):
- **Horizontal tabs** for open items. Each tab shows the item name, type, and a workspace indicator.
- **Multiple open workspaces** side by side. Colour coding and numeric labels tie each item to its workspace.
- **Object explorer**: "A structured view of items in all currently open workspaces." The OneLake catalog doc also says object explorer lets you "work across multiple workspaces side by side".
- The previous **10 open items** cap was raised. The new maximum is not stated.

For workload developers, multitasking is a contract. The item's frontend manifest has an `editorTab` section with `maxInstanceCount` (the doc says up to 20) and lifecycle hooks `onInit` (returns the tab title), `canDeactivate`, `onDeactivate` (cache unsaved state), `canDestroy` (with `allowInteraction` it can prompt save/discard/cancel), `onDestroy` and `onDelete`. Fabric's default is "one item at a time" per type unless the workload raises the count.

### 1.9 Global search, notifications, settings, help, Copilot

- **Global search** (top bar): finds items "by name, title, creator, tag, or workspace. Results show only content you can access." It is built on Azure AI Search, so it is unavailable in sovereign clouds.
- **Notifications**: a bell in the top bar. Content (refresh failures, access requests, shares, etc.) is **[general knowledge; not re-verified]**.
- **Settings** (gear) has three sections: **Preferences** ("display language, personalize UI behavior, manage notifications, configure item settings (per item type), enable developer mode"), **Resources and extensions** ("personal and group storage, Power BI item settings, connections and gateways, embed codes…"), and **Governance and insights** (OneLake catalog > Govern, or the Admin portal).
- **Help pane** (?): a "Feature-aware view" with topics and community posts relevant to the current screen, search across docs and forums, support links, and an optional dock.
- **Copilot**: embedded per workload (notebook chat pane, NL→SQL in warehouse, NL→KQL, report creation and page summaries in Power BI, Copilot scoped to Power BI apps). Requires a paid F2+ capacity, not trial. It consumes capacity and is admin-gated. There is also a standalone "Chat with your data" Copilot in Power BI (preview), and Fabric **data agents** can be consumed from Copilot. I found no single universal "Copilot pane" for the whole Fabric shell in the docs I read **[not documented as such]**.

### Implication for my-house

1. **Copy the chrome as-is**: top bar (search / notifications / settings / help / account / assistant), left nav pane with fixed hubs and open projects below, and a content area that hosts either a hub or item tabs. Owners of Power BI muscle memory will feel at home immediately.
2. **Hubs** map cleanly:
   - *Home*: recent projects, recent elements, favourites, plus **project templates** in the first row ("Single-family house, 2 storeys", "Garden redesign").
   - *Create*: New element pane grouped by **design task** instead of data task: *Survey site · Design spaces · Model building · Detail & specify · Visualise · Document & permit · Build & hand over*. Keep search plus starred favourites.
   - *Catalog* (OneLake catalog analogue): **Library catalog** with Explore (all elements you can see across projects: products, details, families, survey data), Govern (standards health: "12 elements without a Survey reference", "3 drawings not endorsed"), and Secure (roles across projects).
   - *Monitor*: **Jobs** (render jobs, energy simulations, clash detection, IFC exports) with the same columns, filters and saved views, plus Investigate on failures.
   - *Real-Time hub* analogue: **Site & sensor hub** for later IoT/smart-home or site-camera feeds. This is optional for MVP, but keep the slot in the nav.
   - *Workload hub*: **Discipline hub** (Architecture, Interiors, Landscape, MEP, Structure, Energy). Partners (window manufacturers, tile suppliers, heat-pump vendors) publish workloads that contribute element types.
3. **Multitasking** is a differentiator for design work. Users compare floor plan vs elevation vs 3D at the same time, so implement tabs with a project colour/number badge, multiple open projects, and an object explorer tree. Adopt Fabric's tab lifecycle contract (`canDestroy` with save/discard/cancel, `onDeactivate` caching unsaved state) so heavy 3D editors can be suspended.

---

## 2. Workspaces

### 2.1 Anatomy

"A workspace consists of a header, a toolbar, and a view area."
- **Header**: name, description, and links to other functionality (settings, manage access, Git status, etc.).
- **Toolbar**: "controls for adding items to the workspace and uploading files. It also contains a search box, filter, and the list view and lineage view selectors."
- **View area** has two views:
  - **List view** = **task flow** (top) + **items list** (bottom), separated by a resize bar with hide/show arrows. The items list shows items and folders. Columns include name, type, task, owner, refreshed, endorsement, sensitivity, and a **Status** column showing "long-term, non-permanent item states, such as an expiring trial or dataflow refresh status". The exact column list is **[not documented]** beyond the Status example. When the workspace is Git-connected, a Git status column appears **[general knowledge]**.
  - **Lineage view** shows "the flow of data between the items in the workspace" (see §4.10).
- The workspace you last opened becomes the **current workspace** and stays reachable from the nav pane. Workspaces can be **pinned** in the flyout list.

### 2.2 Folders

- Nesting goes up to **10 levels**.
- Naming rules: no control codes, no leading or trailing spaces, none of `~ " # . & * : < > ? / { | }`, not the reserved names `$recycle.bin`, `recycled` or `recycler`, at most 255 characters, unique within the parent.
- Only **empty** folders can be deleted. Folders **inherit workspace permissions**: Admin, Member and Contributor can create, rename, move and delete them, and Viewer can only see them.
- Not supported in folders: Dataflow Gen1-era/streaming items (Dataflows Gen2 per the doc, plus streaming semantic models and dataflows).
- **Git**: the Git-process page says "The workspace folder structure mirrors the Git repository… Empty folders aren't copied to Git", with depth limited to 10. The folders page still says "Git doesn't currently support workspace folders". The docs disagree. The Git-process page is newer and more detailed, so I treat folder sync as supported.
- **Deployment pipelines**: "folders are considered part of an item's name". A folder deploys only when at least one of its items deploys, so empty folders can't be deployed.
- Report names must be unique across the whole workspace, regardless of folder.

### 2.3 Task flows (GA)

A task flow is "a collection of connected tasks that represent relationships in a process or collection of processes that complete an end-to-end data solution." **It is purely logical**: "Connectors are arrows that represent logical connections between the tasks… They don't represent the flow of data, nor do they create any actual data connections."

**Task types**

| Task type | Purpose (abridged from docs) |
|---|---|
| General | Customised task, any item types |
| Get data | Ingest batch and real-time data |
| Mirror data | Replicate data to OneLake in near real time |
| Store data | Organise, query, store |
| Prepare data | Clean, transform, load |
| Analyze and train data | Hypotheses, models, exploration |
| Track data | Monitor streaming/operational data |
| Visualize data | Rich visualisations to share |
| Distribute data | Package items as apps |
| Develop data | Build software, applications, solutions |

Each task type carries **recommended item types**, which drive the "+ New item" pane on the task. The pane can be toggled between *Recommended items* and *All items*.

**Mechanics**
- **Canvas** at the top of list view, with a **side pane** (inspector) showing task flow details (name, description, task count, task list) when nothing is selected, task details when a task is selected, and connector details when a connector is selected. The inspector can be collapsed (added at GA).
- **Add task** via the *Add* dropdown and a task type. The task gets that type's default name and description. **Task names must be unique within a workspace.** Changing the task type does not rename the task.
- **Connectors**: drag from one task's edge to another's, or use *Add > Connector* (pick start and end). The connector pane lets you edit start and end or **Swap** direction. Delete with Enter or the trash icon.
- **Assigning items**: "+ New item" on a task (creates the item and assigns it), or the **clip icon** to assign existing items. Bulk assign: multi-select in the list, then *Assign to task*. **An item can be assigned to only one task per canvas.** The items list gains a **Task** column. **Selecting a task filters the item list** to its items, and *Clear all* resets the filter.
- Unassigning or deleting tasks never deletes items. Deleting the task flow resets it to empty and drops assignments.
- **Predesigned task flows** (Microsoft templates, e.g. medallion, and an *Event medallion* added at GA) can overwrite or be appended to the current flow. Power-BI-only workspaces are offered a basic recommended flow that auto-assigns items.
- **Import/export** as `.json` (name, description, tasks, connectors; **not** item assignments).
- **Multiple canvases**: create, rename, delete and switch via a canvas selector. **One item may be assigned to tasks on different canvases.**
- **Permissions**: Admin, Member and Contributor edit. Viewers can use the flow to filter.
- **Concurrency**: users are notified of conflicts so they can pull the latest flow instead of overwriting.
- Limits: creating paginated reports, Dataflow Gen1 or semantic models from a task isn't supported. Reports created from a task require picking a published semantic model.
- Roadmap: **cross-workspace task flows** are the stated next priority.

### 2.4 Roles

| Capability (abridged) | Admin | Member | Contributor | Viewer |
|---|:-:|:-:|:-:|:-:|
| Update/delete workspace; add/remove anyone incl. admins | ✔ | | | |
| Add members or lower; allow resharing | ✔ | ✔ | | |
| Create workspace identity; connect workspace to Git | ✔ | | | |
| Create/modify/delete items, execute/cancel pipelines, notebooks, etc. | ✔ | ✔ | ✔ | |
| Read data via OneLake APIs/Spark (ReadAll), Lakehouse explorer | ✔ | ✔ | ✔ | |
| Read via SQL endpoint (ReadData), view item content and run outputs | ✔ | ✔ | ✔ | ✔ |

Semantic-model permissions that follow from the roles: Admin/Member = Read+Build+Reshare+Write, Contributor = Read+Build+Write, Viewer = Read.

### 2.5 Tags and domains

- **Tags**: admin-defined labels. **Tenant-level** tags are created by Fabric admins. **Domain-level** tags are created by Fabric or domain admins and are available only in that domain's workspaces. At most **10 tags per item** and **10 per workspace** (counted separately), and at most **10,000 tags per tenant**. Users with Write can tag items. Only workspace admins can tag workspaces. Tags appear in lists, details, flyout cards and lineage, and are searchable and filterable.
- **Domains** (with **subdomains**): group workspaces by business area. A workspace can be assigned by name, by workspace admin, or by **capacity**. "Domain assignment doesn't affect item visibility or accessibility". Domains scope discovery and governance only. Roles: Fabric admin, **domain admin** (business owner; can override delegated settings such as the default sensitivity label and certification reviewers), and **domain contributor** (a workspace admin allowed to assign their own workspaces). A **default domain** is assigned automatically to workspaces created by specified users/groups. Domains have an image or colour that themes the catalog.

### 2.6 Workspace settings, identity, recycle bin, limits

- **Settings** areas: "basic information of the workspace, contact list, SharePoint, license, Azure connections, storage, and other experiences' specific settings". Also Git integration, OneLake (shortcut cache), workspace identity, Spark, etc. **[general knowledge for the last group]**. The **contact list** matters: impact analysis emails it.
- **Workspace identity**: "an automatically managed service principal that can be associated with a Fabric workspace". It has an Entra service principal plus an app registration, its name follows the workspace name, and Fabric manages the credentials. Created by workspace admins. It holds **no workspace role by default**. Items (shortcuts, pipelines, semantic models, Dataflows Gen2) can authenticate connections with it, and it enables **trusted workspace access** to firewall-protected ADLS (F SKU required). Deleting it breaks dependants and can't be undone. A restored workspace needs a new identity. Default limit is 10,000 per tenant.
- **Recycle bin / item recovery**: deleted items are soft-deleted for a retention period (default **3 days**; the docs give the maximum as 90 and the minimum as 3 or 7, inconsistently). **Restore** needs Contributor+ and **Delete permanently** needs Admin, both from the workspace's *Recycle bin*. REST: `POST /v1/workspaces/{ws}/recoverableItems/{itemId}/recover`. Restore brings back "properties, configurations, and relationships". It fails on a name clash, and dependencies may have to be restored first. Unlike Git, the recycle bin restores **definition and data**. **Workspace retention** is a separate admin-level feature for deleted workspaces.
- **Limits**: "Workspaces can contain up to 1,000 Fabric and Power BI items". A principal can belong to at most 1,000 workspaces. Org-app audiences count as child items toward the 1,000.

### Implication for my-house

1. **Workspace = Project (one plot / one house).** Header shows the project name, address and plot number, contact list (architect, structural engineer, client), and badges for capacity, Git and domain. Toolbar: *+ New element*, *Upload* (PDF/DWG/IFC/photos), search, filter, **List | Dependencies** view switch.
2. **Folders = phases or disciplines** (10 levels, same naming rules, empty-only delete, inherit project roles). Keep them as name prefixes in stage promotion, as Fabric does.
3. **Task flows are the single most transferable idea.** Make the **Project process map** the top half of list view:
   - Task types become **design stages**: *Brief · Site survey · Concept · Spatial design · Building model · Technical design · Interiors · Landscape · Permit documentation · Tender/pricing · Construction · Handover*, plus *General*. Each carries **recommended element types** (Site survey → Survey, Point cloud, Soil report; Permit documentation → Drawing set, Site plan (PZT), Building design (PAB), Technical description).
   - **Connectors are logical only**, exactly as in Fabric. The real dependencies live in the Dependencies view (lineage). Keeping this distinction avoids confusing "process order" with "geometry references".
   - Clicking a task filters the element list. One element is assigned to one task per canvas. Use multiple canvases for "House" vs "Garden" vs "Garage". Ship predesigned process maps (Polish permit path: *koncepcja → projekt budowlany (PZT+PAB) → projekt techniczny → wykonawczy*) and import/export them as JSON.
4. **Roles**: copy the four roles verbatim. Rename them in the UI only if usability tests demand it (Admin = Lead architect, Member = Architect, Contributor = Consultant, Viewer = Client/Contractor). Keep item-level sharing with Read / **Build** / Reshare / Write, where **Build** means "may create derivative drawings or schedules from this model". That is exactly what Build means on a semantic model.
5. **Tags & domains**: tags = "Passive house", "Timber frame", "Budget 2026". Domains = portfolio/region/client group, used for catalog scoping and default labels.
6. **Project identity**: a managed service identity per project for calling supplier APIs (window configurators, price lists) without personal credentials.
7. **Recycle bin** with configurable retention. Restore = definition + data. Git restore = definition only. Copy that distinction explicitly in the UX copy.
8. Keep a **hard item limit per project** (1,000 is fine) to keep lineage and Git tractable.

---

## 3. The item model

### 3.1 What an item is

"An item is an object in Fabric, such as a lakehouse, notebook, warehouse, or eventhouse." From the platform side, an item has:

| Facet | Description |
|---|---|
| **Identity** | `id` (GUID), `type` (public-facing type, case-sensitive, e.g. `Report`, `SemanticModel`, `Notebook`), `displayName`, `description`, `workspaceId`, folder location. Property names follow the REST API **[general knowledge; the docs I read say only "properties of the item"]** |
| **Definition** | A set of **parts** (files) describing how the item is constructed. This is the control plane |
| **Data** | For data items, folders/tables in OneLake under the item. This is the data plane |
| **Metadata** | Owner, sensitivity label, endorsement, tags, refreshed time, task assignment |
| **Permissions** | Inherited from workspace role, plus direct item permissions (Read, Write, Reshare, plus type-specific ones such as Build or Execute) |
| **Jobs & schedules** | Job types (e.g. refresh, run) with up to **20 schedules per item** |
| **Relationships** | Parent/child items (e.g. Lakehouse → SQL analytics endpoint; org app → audiences) and references to other items, which drive lineage |
| **Editor** | A UI hosted by the owning workload |

### 3.2 Item catalogue by workload (late 2026)

Built from the Fabric terminology page, the definition list, and the deployment-pipelines supported-items list. "(p)" = preview.

| Workload | Item types |
|---|---|
| **Data Engineering** | Lakehouse (with auto child **SQL analytics endpoint**), Notebook, Spark Job Definition, Environment, API for GraphQL, User Data Functions, Materialized lake views (feature of lakehouse) |
| **Data Factory** | Pipeline (formerly Data pipeline), Dataflow Gen2, Copy job, Mirrored database (+ Mirrored Snowflake, Mirrored Azure Databricks catalog, Mirrored catalog), Mounted Data Factory, Apache Airflow job (p), dbt job, Operations agent (p) |
| **Data Science** | ML experiment (p in deployment), ML model, Data agent |
| **Data Warehouse** | Warehouse, SQL analytics endpoint, Warehouse snapshot |
| **Databases** | SQL database, Cosmos DB database, Snowflake database |
| **Real-Time Intelligence** | Eventhouse, KQL database, KQL queryset, Eventstream, Real-Time dashboard, **Activator** (API type `Reflex`), Event schema set, Map, Anomaly detector (p), Digital twin builder (p) |
| **Power BI** | Semantic model, Report, Paginated report, Dashboard, Dataflow (Gen1), Scorecard/Metrics, **Org app** (+ Org app audience child) |
| **Graph** | Graph model, Graph queryset |
| **Fabric IQ** | Ontology (p), Plan (p) |
| **CI/CD & platform** | Variable library, Deployment plan (p), Fabric policies (p), Workspace monitoring (p) |
| **Apps** | **Fabric App** (TypeScript-defined data model, functions and frontend; each app gets its own SQL database; docs published Nov 2026) |
| **Industry** | Healthcare, Healthcare cohort (p) |
| **Partner workloads** | Any item types contributed via the Extensibility Toolkit / WDK |

### 3.3 Item definition (the serialisation contract)

"Item definition [is] the structured set of files and metadata that describe how a Fabric item is constructed." The definition APIs are **Get Item Definition**, **Update Item Definition**, **Create Item with Definition**, plus bulk import/export of multiple definitions.

Wire shape (per-type articles; the overview's general shape is **[general knowledge]**, confirmed by the notebook article):

```json
{
  "format": "ipynb",
  "parts": [
    { "path": "notebook-content.ipynb", "payload": "<base64>", "payloadType": "InlineBase64" },
    { "path": ".platform",               "payload": "<base64>", "payloadType": "InlineBase64" }
  ]
}
```

- **Parts** are path-addressed files. **Payload** is base64 (`InlineBase64`). **Format** chooses among alternative serialisations: Notebook supports `ipynb` and `fabricGitSource` (`.py`/`.sql`/`.scala`/`.r`, the default); semantic models use TMSL (`model.bim`) or TMDL (`definition/`); reports use PBIR-Legacy (`report.json`) or PBIR (`definition/` folder).
- **`.platform`** is the "definition part that contains the item's metadata". It is always returned by Get, respected on Create, and accepted on Update **only with `updateMetadata=true`**.

`.platform` v2 (from the Git source-format doc):

```json
{
  "version": "2.0",
  "$schema": "https://developer.microsoft.com/json-schemas/fabric/platform/platformProperties.json",
  "config":   { "logicalId": "e553e3b0-0260-4141-a42a-70a24872f88d" },
  "metadata": { "type": "Report", "displayName": "All visual types", "description": "This is a report" }
}
```

- `logicalId` is "an automatically generated cross-workspace identifier that links a workspace item to its Git representation". It survives renames. The same logicalId can exist in several workspaces synced to the same branch, but it must be unique within one workspace. When copying an item folder by hand, change both the logicalId and the displayName.

**Per-type definition examples**

| Item | Parts |
|---|---|
| Notebook | `notebook-content.py` (or `.ipynb`), with a `# META` header holding `kernel_info` and `dependencies` (lakehouse/environment bindings) |
| Pipeline | `pipeline-content.json` → `properties.activities[]`; e.g. `TridentNotebook` activity with `typeProperties.notebookId` + `workspaceId`; `dependsOn[{activity, dependencyConditions:[Succeeded|Failed|Skipped|Completed]}]` |
| Report | `definition.pbir` (with **`datasetReference`**) + `report.json` or PBIR `definition/` (`pages/<page>/page.json`, `visuals/<visual>/visual.json`, `bookmarks/`, `version.json`, `reportExtensions.json`) + `StaticResources/RegisteredResources` |
| Semantic model | `definition.pbism` + `definition/` TMDL (one file per table/role/culture/perspective; typically `database.tmdl`, `model.tmdl`, `relationships.tmdl`, `expressions.tmdl`, `tables/*.tmdl` **[file names from general knowledge]**) or `model.bim`; `diagramLayout.json` |
| Variable library | JSON variables (incl. `ItemReference` typed values) + value sets |
| Partner item | Workload-owned parts (guidance: human-readable, text, "up to 5" files) + `.platform` |

Not every type has the same CRUD surface. For example, Report, SemanticModel and PaginatedReport **can't be created without a definition**, and Datamart, MirroredWarehouse and SQLEndpoint are list-only.

### 3.4 Git serialisation format

- One directory per item: **`{displayName}.{Type}`** (e.g. `Sales.SemanticModel`, `All visual types.Report`). Illegal characters are HTML-encoded. If the name is still unusable, the folder falls back to the logicalId.
- Workspace folders map to repo folders.
- Files inside an item folder that are not part of the definition are **deleted on commit**.
- Item **schedules** are serialised as JSON in the item folder (multi-scheduler feature).
- **Data is never serialised**: "Git integration re-creates item definitions only and does not restore item data."

### 3.5 Item details page and item settings

**Item details** (in the OneLake catalog and in the workspace) has four tabs:
- **Overview**: description, location, refreshed (with failure icon), owner, sensitivity, tags, endorsement, and a **Tables** section with schema browsing and an *Explore this data* binoculars icon.
- **Lineage**: upstream/downstream as a list or graph, with the current item highlighted.
- **Monitor**: historical activities.
- **Permissions** (Admin/Member only): direct access, links, inherited access via related items, and pending access requests.

General actions: Settings, Manage permissions, Share, Open workspace lineage, Impact analysis, Chat in Teams. Type-specific actions: Refresh now, Schedule refresh, Download, Version history, Explore this data, Create report (auto / blank / template / paginated), Analyze in Excel, Best practice analyzer, Memory analyzer, Save as, Export, and others.

**Item settings** open as a side panel or page from "…" > Settings. Common sections are name and description, sensitivity label, endorsement, and scheduling; type-specific sections follow, such as data source credentials, refresh schedule, Q&A and large model format for semantic models **[general knowledge for the exact section list]**.

### 3.6 How item editors are hosted

Fabric is a **host plus workloads** architecture:

- **Fabric host (frontend)** "renders your workload as an iFrame and exposes a secure host API to the iFrame". It bootstraps from the **manifest** (identity, capabilities, routes, UI entry points, permissions), obtains **Entra tokens** with the declared scopes, and provides host APIs for "navigation, theming, notifications, and other platform interactions".
- **Workload web app** (React/Angular, hosted by the publisher's CDN) implements the item editor and calls **Fabric public REST APIs** (item CRUD, definitions, OneLake) and optionally its own backend.
- **Storage split**: item definition (control plane) is stored in Fabric via `saveItemDefinition`, and item data (data plane) is stored in **OneLake**.

**Two generations of the SDK:**
- **Workload Development Kit (WDK)**: NuGet package with `BE/WorkloadManifest.xml` + item XML manifests and `FE/Product.json` + item JSON + Assets. A mandatory **workload backend** receives `CreateItem` / `GetItemPayload` calls from the Fabric backend. Devmode runs over Azure Relay via DevGateway. Limits: 10 item files per folder, 20 MB package, 50 KB product.json.
- **Extensibility Toolkit** (GA; "the modern evolution of the Workload Development Kit"): frontend-only by default, with the backend optional. Items are stored through Fabric APIs and OneLake. A starter kit with a standard **item scaffold**:
  - `ItemModel.ts`: state stored in Fabric
  - `ItemEditor.tsx`: main editor
  - `ItemEditorEmpty.tsx`: first-run / empty state
  - `ItemEditorDetail.tsx`: drill-down views
  - `ItemEditorRibbon.tsx`: Home toolbar (Save, Settings) + custom toolbars
  - Layout components: `ItemEditorDefaultView` (two-panel with resizable splitter: left = navigation/file explorer/OneLake view, center = content), `ItemEditorDetailView`, `ItemEditorEmptyView`.
  - Items automatically get CRUD in portal and API, workspace ACLs, search, OneLake storage and **CI/CD participation**.
- **Publishing**: to your own tenant or to all Fabric users through the **Workload Hub** (discover, trial, purchase). Workloads must comply with the **Fabric UX System** (Fluent 2-based tokens, Fabric web components, icon system). Not supported on Power BI Pro capacities.

### 3.7 Custom item types from partners

Partner items behave like first-party items in workspace lists, task flows, lineage (where references are expressed), Git and deployment pipelines (definition-based), permissions, and search. Exposure is per capacity: a workload is added to capacities, and only workspaces on those capacities can create its items. Users consent to the workload's Entra app. Sample workloads include a **Package Installer** (installs predefined items, data and schedules into a workspace) and a **OneLake Editor**.

### Implication for my-house

1. **Adopt the item envelope literally**: `{ id, type, displayName, description, projectId, folderId }` + **definition parts** + **data in the project store** + metadata + permissions + jobs/schedules + relations. Every element type (Survey, Site plan, Floor plan, Building model, Elevation, Section, Room schedule, Door/Window schedule, Material board, Interior scene, Planting plan, Cost estimate, Permit package, Render) is just a different `type` with its own parts and editor.
2. **Definition = text-first, multi-part, base64 on the wire, `.platform` with `logicalId`.** Concretely:
   - `FloorPlan` → `floorplan.json` (levels, walls, openings by ID), `.platform`.
   - `BuildingModel` (our semantic-model analogue) → TMDL-like folder: `model.hm` + `spaces/*.hm`, `elements/*.hm`, `relationships.hm`, `quantities.hm` (measures), `diagramLayout.json`.
   - `DrawingSet` (report analogue) → `definition.hdr` with **`modelReference`** (`byPath` for local Git authoring, `byConnection` with `modelId` for the service) + `sheets/<sheet>/sheet.json` + `views/<view>/view.json`.
   - Heavy binaries (meshes, point clouds, renders) live in the **data plane** (project store), never in the definition, exactly like Fabric keeps Delta tables out of Git.
3. **Directory naming `{displayName}.{Type}`** and logicalId fallback in Git, so the owner can read a repo like `Parter.FloorPlan/`, `Dom Podczele.BuildingModel/`.
4. **Element details page** with Overview / Dependencies / Activity / Permissions tabs and the same action set: *Open, Share, Settings, Impact analysis, Version history, Create drawing set from model (auto / blank / template)*. "Explore this data" becomes **"Explore this model"**: a quick quantity/area pivot.
5. **Editor hosting**: build first-party editors *as if* they were extensibility-toolkit workloads (manifest, host API, iframe or module boundary, `ItemEditor/Empty/Detail/Ribbon` scaffold). Then partner workloads (a window maker's configurator, a tile layout tool such as the existing bathroom-tiles feature) plug in the same way, and Git, deployment, lineage and permissions come for free.
6. Partner element types are enabled per **compute plan / organisation**, with consent, like Fabric's capacity-scoped workloads.

---

## 4. How items connect

This is the part the owner will scrutinise most. Fabric has **several different reference mechanisms**, and lineage is derived from them.

### 4.1 Reference mechanisms (what references what, and by what key)

| Mechanism | Referencing side | Key used | Where the reference lives |
|---|---|---|---|
| Report → semantic model | Report | `semanticmodelid` (service) or relative `byPath` (local project) | `definition.pbir` `datasetReference` |
| Pipeline activity → notebook / other pipeline / dataflow | Pipeline | `notebookId` + `workspaceId` (GUIDs) | `pipeline-content.json` activity `typeProperties` |
| Notebook → lakehouse / environment | Notebook | lakehouse GUID + workspace GUID (default + known lakehouses) **[field names general knowledge]** | `# META dependencies` in notebook definition |
| Shortcut → target | Lakehouse/KQL DB (the shortcut's host) | Internal: target workspace + item + path; External: connection + path | OneLake shortcut object (managed via Shortcuts API) |
| Semantic model (Direct Lake) → lakehouse/warehouse tables | Semantic model | Delta table locations in OneLake (or SQL endpoint for DL-on-SQL) | TMDL partitions/expressions **[general knowledge]** |
| Semantic model (Import/DQ) / Dataflow → external source | Model / dataflow | **Connection** (data source + credentials + optional gateway) | Model definition + connection binding |
| Item → variable library | Pipeline, notebook, shortcut, Dataflow Gen2, Copy job, UDF, Eventstream, deployment plan | Variable path `$(/**/LibName/varName)` | Consumer definition |
| Variable library item reference → item | Variable library | `{ workspaceId, itemId }` GUID pair (`type: "ItemReference"`) | Variable library JSON |
| Activator rule → action item | Activator (Reflex) | Target item (pipeline, notebook, Spark job, dataflow, UDF, copy job) | Reflex definition |
| Pipeline trigger (storage/job/workspace event) | A **separate Reflex item** + eventstream | Event filter (subject) + pipeline | Reflex item in workspace |
| Org app → content | Org app | Items from the same workspace (+ audiences as child items) | Org app definition |
| Mirrored DB → source | Mirrored database | Connection to source DB | Mirrored DB definition (`.json`) |
| Parent → child | Lakehouse → SQL analytics endpoint, Org app → audience, etc. | System-managed | Platform |

Two important design principles fall out of this:
- **References are by immutable GUID (itemId + workspaceId), never by name.** Names are resolved at display time ("Only IDs are stored; names and metadata are retrieved at runtime or cached in Fabric", from the item-reference doc).
- **Cross-workspace references are allowed** (shortcuts, report→model in another workspace, notebook→lakehouse in another workspace, item references). Lineage shows them as external cards that carry the other workspace's name.

### 4.2 OneLake shortcuts

- "Shortcuts behave like symbolic links. They're an independent object from the target." There is a **shortcut path** (where it appears) and a **target path**.
- **Internal targets**: lakehouse, warehouse, KQL DB, mirrored DB/catalog, semantic model, SQL DB, in the same item, the same workspace or another workspace. Item types need not match. **External targets**: ADLS Gen2, Blob, S3 (+ compatible), GCS, Dataverse, Iceberg, OneDrive/SharePoint, and on-premises via gateway.
- In a lakehouse, **Tables/** shortcuts sit only at the top level and are auto-recognised as Delta tables with schema sync. **Files/** shortcuts can go anywhere.
- Security: **passthrough** for internal shortcuts (the caller needs permission on the target). External shortcuts **delegate** to a cloud connection. Direct Lake over SQL and delegated T-SQL break passthrough.
- Deleting a shortcut never deletes the target. Deleting *through* a shortcut deletes target data if you have permission. Moving or renaming the target breaks the shortcut.
- Caching for external shortcuts lasts 1–28 days. Limits: 100,000 shortcuts per item, 100 external connections per item, 10 shortcuts per path, and 5 levels of shortcut-to-shortcut chaining.
- Lineage isn't available for shortcuts to warehouses and semantic models.

### 4.3 Connections and gateways

- **Manage connections and gateways** (Settings) holds **Connections** and gateways. A connection has: name, type (e.g. SQL Server + server/database), **authentication method** (Basic, OAuth2, Service Principal; also workspace identity for supported items), privacy level, and the *usable with on-premises/VNet gateways* flag.
- **Connections are shareable objects with their own ACL**: Owner / User / User with resharing. Users see only the connections they have access to, even tenant admins.
- **Gateways**: the on-premises data gateway (clusters, for on-prem sources and on-prem shortcuts) and the VNet data gateway. Gateway permissions are separate from workspace roles.
- Deployment pipelines **don't auto-map gateways** after first deployment, and credentials and refresh schedules aren't copied. This is the "connection is environment config, not definition" principle.

### 4.4 Pipelines

- Activities in three categories: **data movement** (Copy data, Copy job), **transformation** (Dataflow Gen2, Notebook, Spark job definition, Stored procedure, SQL script, Delete data, HDInsight), and **control flow** (ForEach, If, Switch, Until, Wait, Lookup, Get metadata, Set/Append variable, Invoke pipeline, Web, Webhook, Fail, Teams, Approval, Fabric Actions, Refresh SQL analytics endpoint, Refresh materialized lake view, Lakehouse maintenance, KQL, Azure Databricks/ML/Batch, Functions, …).
- **Dependencies** are `dependsOn` with conditions `Succeeded / Failed / Completed / Skipped`. On the canvas they show as colour-coded connectors: green for success, red for failure, blue for completion, grey for skip.
- **Activity state**: `Active`/`InActive` with `onInactiveMarkAs` (deactivate without deleting).
- **General settings**: timeout (default 12 h, max 7 days), retries (default 1, 30 s interval, preview retry conditions), secure input/output. Up to **120 activities per pipeline**, including inner activities.
- **Pipeline-level**: Parameters, Variables, Settings (concurrency, logging), Output. Expressions use the ADF expression language (`@pipeline().parameters.x`, `@pipeline()?.TriggerEvent?.FileName`).
- **Triggers**: schedules (up to **20 per item** through the job scheduler, serialised to Git) and event triggers (storage/OneLake/job/workspace events). Event triggers are implemented as an **Activator (Reflex) item plus an eventstream** created in the workspace. *Triggers > View triggers* lists them per pipeline.

### 4.5 Dataflows Gen2

Low-code Power Query ingestion and transformation, with output destinations such as lakehouse, warehouse and SQL DB **[general knowledge]**. A CI/CD-enabled flavour (Dataflow Gen2 CI/CD) supports Git and deployment and consumes variable libraries. Deployment-pipeline autobinding **doesn't work for Dataflow Gen2**. Lineage between semantic models and dataflows is guaranteed only if the **Dataflows connector** was used via Get Data, which shows that lineage is derived from the *declared* connector, not by parsing arbitrary M code.

### 4.6 Notebooks referencing lakehouses

A notebook has a **default lakehouse**, which sets the relative paths `Tables/…` and `Files/…`, plus additional attached lakehouses and an optional **Environment**. These bindings are stored in the notebook definition's META `dependencies`. Because these GUIDs are environment-specific, Microsoft added **lakehouse auto-binding in Git (preview)** and recommends **variable libraries** for environment-specific values. The extensibility-toolkit docs say the same about partner items: values "are preserved as-is when the item is carried from the source workspace to the target workspace".

### 4.7 Semantic models and reports

- **Semantic model**: tables, columns, relationships (cardinality, cross-filter direction), measures (DAX), roles (RLS), perspectives, cultures, partitions with a storage mode (Import / DirectQuery / **Direct Lake** / Dual). It is serialised as TMDL.
- **Model view** draws tables as cards with themed headers and **relationship lines**. Hover shows the columns. The line ends show cardinality (`1`, `*`). "An arrow in the middle of the line shows the direction of the filter context flow. Double arrows would mean… *Both*." Double-click opens *Edit relationship*. Above 75 tables it recommends **custom layouts** (diagram tabs).
- **Direct Lake** loads Delta tables from OneLake into VertiPaq on demand. **Framing** is a metadata-only refresh that repoints to the latest Delta files in seconds. *Direct Lake on OneLake* can span several sources and never falls back. *Direct Lake on SQL* uses one source via its SQL endpoint and can fall back to DirectQuery. Per-SKU guardrails apply (e.g. F64: 5,000 parquet files/table, 1.5 bn rows/table, 25 GB max memory).
- **Report → model binding**: a report is bound to **exactly one** semantic model through `datasetReference`. In the service and REST API, `byConnection` with `semanticmodelid` is required. `byPath` (relative path to `../X.SemanticModel`) is for local PBIP projects. A report without its own model is a "thin"/live-connected report.
- **Permissions chain**: viewing a report requires Read on the model. Creating new content on a model requires **Build**.

### 4.8 Activator and events

Activator concepts: **events** (observations with object key, timestamp and payload) → **objects** (grouped by key, e.g. one per freezer) → **properties** (monitored or derived fields, reusable) → **rules** (stateless, e.g. value < 50; or stateful: DECREASES, BECOMES, EXIT RANGE, heartbeat/absence, firing only on state *entry*) → **actions** (email, Teams, run a pipeline/notebook/Spark job/dataflow/UDF/copy job, Power Automate, publish business event). Sources: eventstreams, **Power BI visuals** (on refresh), Real-Time dashboards, Fabric events, and scheduled warehouse SQL (preview). Activator fires and forgets: it "continues monitoring without waiting for the action to complete."

### 4.9 Variable library and item-reference variables

- A **variable library** is an item holding typed variables (string, int, bool, … and **ItemReference**) with **value sets** (e.g. dev/test/prod). **Exactly one active value set** applies per library per workspace, and each deployment-pipeline stage can activate a different set. Consumers resolve the value in their own context.
- **Item reference**: `{ "type": "ItemReference", "value": { "workspaceId": "…", "itemId": "…" } }`. It is static, so a different item per stage needs a different value set. The same item type across value sets is advised but not enforced. Supported consumers: lakehouse shortcuts, UDFs, notebooks (NotebookUtils).
- Limits: 1,000 variables, 1,000 value sets, fewer than 10,000 cells, 1 MB.

### 4.10 Mirroring

Mirroring creates a **mirrored database item** + a **SQL analytics endpoint**. Its replication process lands changes as Delta in OneLake ("as fast as every 15 seconds"). Kinds: **database mirroring** (Azure SQL, SQL Server, Cosmos DB, PostgreSQL, Snowflake, Oracle, SAP, BigQuery, …), **metadata mirroring** (Databricks, Dremio, implemented with shortcuts), and **open mirroring** (any app writes Delta change files to a landing zone). Replication compute is free, and 1 TB of mirror storage is free per CU.

### 4.11 How lineage and impact analysis are derived

What is documented:
- Workspace **lineage view** shows "the lineage relationships between all the items in a workspace, as well as data sources external to the workspace one-step upstream". External upstream items are labelled with their workspace name. Downstream items in other workspaces are **not** shown there; use impact analysis for them. Selecting the arrow on a card highlights its whole chain and dims the rest. Viewers don't see data sources.
- **Item lineage tab** shows upstream and downstream as a list or graph.
- **Impact analysis** (from a lineage card or the item's Lineage menu) shows **Child items** vs **All downstream items**, counts of affected items and workspaces, browsing by type or by workspace, connection strings for data sources, and **Notify contacts**, which emails the contact lists of all impacted workspaces. It requires **write** permission. Inaccessible items appear as "Limited access".

What is **not** documented, my **[inference]**: lineage edges are computed by the platform from the **references declared in item definitions and bindings** (§4.1): report→model IDs, pipeline activity item IDs, shortcut targets, connection bindings, parent/child relations. The evidence:
1. The Dataflows-connector caveat (lineage is guaranteed only when the declared connector is used, not with hand-written mashup).
2. Lineage doesn't work for some shortcut targets (warehouses, semantic models).
3. Deployment pipelines "use Fabric lineage to determine dependency order", so lineage is an explicit graph service rather than a UI heuristic.

Microsoft Purview also consumes Fabric lineage.

### Implication for my-house

This is where the platform pays off. Copy the mechanics, not just the look.

1. **Reference by GUID, display by name.** Every cross-element reference stores `{projectId, elementId}` (+ optional sub-object path). Renaming a room or a drawing never breaks anything.
2. **Map Fabric's reference types to design references:**

| my-house reference | Fabric analogue | Stored in |
|---|---|---|
| Floor plan → **Survey** (site boundary, levels, existing trees, utilities) | Notebook → default lakehouse | `floorplan.json` `dependencies.survey` |
| **Building model** → Floor plans (geometry sources) | Direct Lake model → lakehouse tables | model partitions/sources |
| **Drawing set / Schedule / Render** → exactly one Building model | Report → semantic model (`datasetReference`) | `definition.hdr` `modelReference.byConnection.modelId` |
| Project A → product library in Project B or a supplier catalogue | **Shortcut** (internal/external) | project-store shortcut objects |
| Element → supplier API / municipal GIS / geoportal | **Connection** (+ gateway) | shared Connection object with ACL |
| Build/check pipeline steps → elements | Pipeline activities → items (`elementId`) | `pipeline-content.json` |
| Watcher → action | Activator rule → item | Watcher definition |
| Stage-specific values (plot no., client, price list) | Variable library + value sets; **ItemReference** for "which survey is current" | Variable library |
| Imported existing-building scan kept in sync | Mirroring | Mirrored survey element |

3. **The "Model" item as the semantic layer.** The Building model holds **spaces/rooms, elements (walls, slabs, openings, fixtures), relationships (room–wall adjacency, opening-in-wall, element-on-level), and measures** (net floor area per PN-ISO 9836, wall area net of openings, tile m² with waste %, cost totals). Drawings, schedules, cost estimates and renders bind to it and never duplicate geometry. Give it a **Model view** with table cards and relationship lines showing cardinality (`1`/`*`) and direction arrows, exactly as in Power BI. Use **Build permission** to control who can create derivative documents from a model.
4. **Direct Lake analogue = "live framing".** When a Floor plan changes, the Model reframes, re-pointing to the new geometry version without a copy, and dependent drawings update. Add guardrails per compute plan (max elements, max faces) with an explicit failure state, like DL-on-OneLake, instead of silent degradation.
5. **Lineage derived from declared references only.** The Dependencies view is computed from definition references, never guessed. Show external projects as cards labelled with the other project's name. **Impact analysis** before editing a Survey: "This change affects 3 floor plans, 1 model, 14 sheets, 2 cost estimates in 2 projects", with **Notify contacts** (the project contact lists: structural engineer, kitchen studio).
6. **Logical vs physical**: task-flow connectors are process order, lineage edges are real references. Show both and never conflate them.
7. **Pipelines for design automation**: "On model change → regenerate sheets → run Polish building-code checks (WT 2021 distances, stair geometry) → export IFC/PDF → notify". Use dependency conditions with the same colours. Schedules (≤20 per element) and event triggers implemented as Watcher items.
8. **Connections as first-class shared objects** with Owner/User/User-with-resharing, environment-specific and never promoted automatically between stages.

---

## 5. Lifecycle

### 5.1 Git integration

- A workspace connects to an Azure DevOps or GitHub repo, a **branch** and a **folder**. Connecting is Admin-only. Each user then authenticates with their own Git credentials.
- On first connect, if both sides have content the user must choose a direction (**commit** workspace→Git or **update** Git→workspace).
- Per-item **Git status**: Synced, Conflict, Uncommitted changes, Update required from Git, Unsupported item, Identical but needs update.
- **Source control pane** (redesigned Jan 2026) has two tabs:
  - **Changes & Updates**: commit selected items; *Update* always pulls the whole branch; *Undo*.
  - **Branches**: check out a new branch, branch out, and **Related branches**.
  - Commits are blocked while updates are pending. Updates are blocked while conflicts are unresolved. Conflict resolution partly happens in Git, e.g. checking out a new branch and merging through a PR.
- **Branch out / branched workspaces**: create a feature branch and a new (or existing) workspace bound to it. **Selective branching** includes only chosen items plus dependencies (there's a *select related items* button). A deployment plan can control population order. The branch workspace keeps a **parent relationship** to the source, visible in the workspace tree, breadcrumbs and the related-branches tab. Merging goes through a PR in the Git provider. After merge, the source workspace sees *Update required*.
- **Limits**: 1,000 items, 25 MB per file, commit size 25 MB (service principal) or 125 MB (user), path ≤ 250 characters, branch name ≤ 244 characters. No submodules, sovereign clouds or B2B.
- What Git restores: **definitions only, not data**.

### 5.2 Deployment pipelines

- **2–10 stages** (default Dev/Test/Prod). Each stage is bound to **one workspace**. A new UI (preview) also exists.
- **Pairing**: items are paired when a workspace is assigned to a stage or when content is clean-deployed. Paired items stay paired across renames. Items that look identical but are unpaired are **not** overwritten; a duplicate is created instead. The docs describe pairing as "the connection between the parent item and its clones". **The docs don't say pairing uses `logicalId`.**
- **Deploy**: selective or all, at most 300 items per deployment, to any **adjacent** stage in either direction. *Select related* adds dependencies.
- **Autobinding**: if A references B and B exists in the target stage, the copy of A is rebound to the copy of B. If B doesn't exist there, the deployment **fails**. Autobinding also works across pipelines when the items sit in the same numbered stage.
- **Deployment rules**: data source rules and parameter rules (for semantic models and dataflows) swap environment values.
- **Deployment plan** (preview item): explicit ordering and pre/post actions. The default ordering comes from lineage.
- **Copied**: metadata, data sources, parameters, visuals, pages, model metadata, relationships, labels (conditionally), folder hierarchy. **Not copied**: data, URL, ID, permissions, workspace settings, app content, and for semantic models role assignments, refresh schedules, credentials, endorsement.
- **Compare**: shows *Different* states. Item moves between folders show as Different but don't appear in the compare window because they aren't schema changes. Requires Contributor+ on both stages.
- **Supported items**: most Fabric items, including Activator, Eventhouse, Lakehouse, Notebook, Pipeline, Variable library, Org app, Report, Semantic model, Ontology (p), and others.

### 5.3 Version history

- **Semantic models**: up to **5 versions** per model. A version is captured on publish or upload, on opening in web Editing mode, before a restore, and on manual *Save to version history*. Restores older than 14 days are "not supported". Opened from the workspace list, the catalog, the details page, or the web editor title bar. Write + Build permission required.
- **Notebooks**: have live versioning/checkpoints **[from a blog headline; details not opened]**.
- There is **no universal item version history** in Fabric that I could find. Git is Microsoft's recommended answer **[not documented as a platform feature]**.

### 5.4 Endorsement, sensitivity labels, sharing

- **Endorsement**: **Promoted** (anyone with write), **Certified** (only admin-designated reviewers; delegable per domain), **Master data** (data items only; admin-designated). Endorsed items get badges and rank first in lists ("Certified … listed first, followed by promoted").
- **Sensitivity labels** (Purview): manual, default, mandatory (Power BI items only), inheritance from data sources (semantic models), **downstream inheritance** (on by default: Fabric→Fabric, PBI→PBI, Fabric→PBI), and export protection to Excel/PDF/PPTX/.pbix.
- **Sharing**: item-level **Share** grants access to one item without workspace access, through direct access or links. The Permissions tab lists direct access, links, inherited access, and access requests to approve or deny.

### 5.5 Apps

- **Workspace app** (classic): one per workspace, published snapshot, installed by users, with audiences.
- **Org app** (an item): **multiple per workspace**. Content: reports, paginated reports, notebooks, Fabric Apps, Maps, Real-Time dashboards. Content stays the original items, not copies. Changes are live on Save, and nothing needs installing. Up to **25 audiences**, each a child item; checkboxes per item control visibility and propagate access. Navigation has sections, links and one overview page. Branding: icon (≤45 KB) and colour. Access to an org app **propagates Read to included items and underlying semantic models**, even cross-workspace. Comments aren't supported in org apps.

### 5.6 Subscriptions, alerts, comments

- **Subscriptions**: email on a schedule (hourly / daily / weekly / monthly / **after data refresh**). There is a page snapshot, or a PDF/PPTX attachment on Premium/Fabric capacity. At most 24 per report. Subscribing others requires Contributor+ and Pro/PPU. **Dynamic per-recipient** subscriptions exist for reports (preview) and paginated reports.
- **Alerts**: classic data alerts on dashboard tiles **[general knowledge]**, now largely superseded by **Activator** "Set alert" on visuals, eventstreams and Fabric events. The Monitor hub has an **Alerts** page.
- **Comments**: Power BI reports and dashboards support comment threads with @mentions **[general knowledge; not re-verified]**. Org apps explicitly do not support comments.

### Implication for my-house

1. **Git integration is a strong differentiator in the AEC world.** Serialise every element definition as text (`Parter.FloorPlan/floorplan.json`, `.platform` with logicalId), keep geometry binaries out of Git, and expose the same Source control pane: per-element status (Synced / Uncommitted / Update required / Conflict), commit selected, update all, branch out to a **variant project** ("Wariant B – garaż dwustanowiskowy"), related branches, and merge via PR. **Branch out = design variant** maps unusually well: the architect explores a variant in an isolated project, then merges back.
2. **Deployment pipeline = stage promotion: *Koncepcja → Projekt budowlany (permit) → Projekt wykonawczy (construction) → As-built*.** Pair elements across stages, **autobind** references (the drawing set in the Permit stage must point to the Permit-stage model, and the deploy fails if it's missing), use **deployment rules** for stage-specific values (permit sheet title block, stamp, revision code), compare stages ("door D3 changed width 90→100"), and never copy permissions, credentials or data. Stage 2 is effectively a **frozen permit submission**.
3. **Version history**: give every element a lightweight version list (Fabric caps at 5 for models; we can do better), separate from Git.
4. **Endorsement**: *Promoted* = "ready for coordination", *Certified* = "approved by lead architect / checked", *Master data* = "authoritative survey or catalog". Certified elements rank first in pickers, e.g. when choosing which Survey a Floor plan references.
5. **Sensitivity labels with downstream inheritance**: "Client confidential" on the Survey (address, plot data) propagates to everything derived from it, and exports (PDF/IFC) carry it.
6. **Org apps = client and contractor packages**: several per project ("For client", "For kitchen studio", "For roofer"), audiences with per-element visibility, live on save with no install, and access propagating to the underlying model. This is how the owner and partner will review choices in a house build.
7. **Subscriptions**: "Every Monday send the cost-estimate PDF to the client", "after model change send updated sheets to the contractor". Watchers (Activator) replace data alerts.

---

## 6. Platform architecture

### 6.1 Capacity model

- Tenant → **capacities** (resource pools; F2…F8192 measured in **CUs**; Trial = F64-like for 60 days) → workspaces assigned to a capacity in a region. A shared capacity hosts My workspace and Pro/PPU workspaces.
- Licensing: Free users can create non-Power BI items on F/Trial capacity. Power BI authoring and sharing needs Pro/PPU. Free viewing of Power BI content needs F64+.
- **Smoothing and throttling**: interactive operations are smoothed over 5–64 minutes and background operations over **24 h**. Bursting lets operations exceed the SKU temporarily. Throttling escalates as future capacity is consumed: ≤10 min **overage protection**, 10–60 min **interactive delay** (20 s), 60 min–24 h **interactive rejection**, >24 h **background rejection**. Overages become **carryforward**, which **burndown** pays back.
- Billing is per second with a 1-minute minimum. Capacities can be paused **[general knowledge]**. Copilot and many features consume CUs.
- **Workloads attach to capacities**, so the capacity is both the compute boundary and the feature-enablement boundary.

### 6.2 OneLake

- One per tenant, built on ADLS Gen2. **Workspace = container, item = folder** (`https://onelake.dfs.fabric.microsoft.com/<workspace>/<item>.<Type>/Files|Tables/...`). Tables in Delta Parquet or Iceberg. "One copy" for all engines. Shortcuts for virtualisation. OneLake file explorer for Windows. OneLake security roles (shown in the catalog's Secure tab) and OneLake events.

### 6.3 Workload architecture

See §3.6: host + iframe workloads + manifest + Entra tokens + public APIs. First-party experiences (Data Engineering, Data Factory, RTI, Power BI…) are *conceptually* workloads too, since the terminology page defines a workload as "a collection of capabilities targeted to a specific functionality". Microsoft doesn't publicly document whether first-party editors use the same iframe mechanism **[not documented]**.

### 6.4 APIs

- **Base**: `https://api.fabric.microsoft.com/v1/...`, Entra bearer tokens, service-principal support varying by item type.
- **Core item CRUD**: list, create (empty / with definition / with payload, never both), get, update properties, delete, get definition, update definition (`updateMetadata=true` to touch `.platform`). Item-type-specific endpoints exist alongside the generic `/items` (e.g. `/reports/{id}/getDefinition`).
- **Long-running operations**: `200/201` with a body, or `202 Accepted` with **`Location`** (poll URL), **`x-ms-operation-id`**, **`Retry-After`** (seconds). Poll `GET /v1/operations/{id}` → `{status: Running|Succeeded|Failed, percentComplete, createdTimeUtc, lastUpdatedTimeUtc, error}`. Then `GET /v1/operations/{id}/result` returns the payload, e.g. the created item.
- **Job scheduler**: Run On Demand Item Job (per job type), Get/List/Cancel Item Job Instance, Create/Get/List/Update/Delete Item Schedule (**max 20 schedules per item**). Viewers can monitor runs. Contributors+ can start and cancel them.
- **Other families**: workspaces, folders, Git (connect, commit, update, branch relations), deployment pipelines (deploy with deployment plans), connections, gateways, OneLake shortcuts, recoverable items, tags, domains, catalog search, admin/scanner APIs.

### 6.5 Extensibility for third parties

Extensibility Toolkit (GA) and the WDK legacy: manifest, item types, editors in iframes, host API, Entra consent, OneLake storage, definition storage, Workload Hub publishing (tenant-only or public, with certification for public listing), Fabric UX System compliance, and capacity-scoped enablement. Partners' items participate in CRUD, ACLs, search, CI/CD and OneLake automatically.

### Implication for my-house

1. **Compute plans (capacity analogue)** for rendering, simulation and checks, with CU-style accounting and **smoothing** (a 2-minute photoreal render shouldn't block the UI). Background jobs are smoothed over 24 h, interactive editing over minutes, with the same escalating throttling. Even for a single-user MVP, design the job system so that jobs are classified *interactive* vs *background* from day one.
2. **Project store (OneLake analogue)**: `store://<project>/<element>.<Type>/Files|Tables/...`, with open formats (IFC, glTF, E57/LAS for point clouds, Parquet for schedules and quantities). Shortcuts for cross-project and supplier data.
3. **API surface copied 1:1**: `/v1/projects/{id}/elements` with `getDefinition` / `updateDefinition`, LRO (`202 + Location + x-ms-operation-id + Retry-After`), job scheduler (`jobType` = render / exportIfc / codeCheck / energySim), recoverable elements. A developer who knows the Fabric REST API should be able to guess our endpoints.
4. **Workload architecture** (manifest + host API + editor iframe/module + definition storage) from day one, even if all early workloads are first-party. This lets the existing tile/bathroom feature become just one workload ("Interiors → Tiling layout element").

---

## 7. UX patterns that make Fabric and Power BI feel the way they do

### 7.1 Patterns catalogue

| Pattern | Where in Fabric/Power BI | Notes |
|---|---|---|
| **Ribbon in editors** | Report editor (contextual by selection), pipeline (Home: Run, Schedule, Trigger, …), model view, extensibility `ItemEditorRibbon` (Home toolbar + custom toolbars) | "The actions available from the ribbon vary, depending on what you select in the report canvas." |
| **Right-side properties panes** | Report: Filters, **Visualizations** (Build / Format / Analytics tabs), Fields/Data; model view Properties pane; task flow inspector; lineage/impact side pane | Content changes with canvas selection |
| **Bottom configuration pane** | Pipeline canvas: General / Settings / … per activity. With nothing selected: Parameters, Variables, Settings, Output | Selection-driven |
| **Canvas editors** | Pipeline canvas (nodes, colour-coded dependency connectors, containers with breadcrumb drill-in, search, zoom I/O, fit F, auto-align A); task flow canvas (task cards, connectors, Add menu); report canvas (pages as bottom tabs); model view (table cards, relationship lines with 1/* and arrows, custom layouts); lineage canvas (cards, highlight chain, full screen, keyboard depth-first order) | Consistent zoom/fit/full-screen controls |
| **List + in-context details** | OneLake catalog (list with details pane alongside), workspace list + task filter | Never lose list context |
| **Two-panel editor** | Extensibility `ItemEditorDefaultView`: left explorer (files/OneLake) + centre content, resizable splitter | Used by lakehouse explorer, notebooks |
| **Empty states / first-run** | `ItemEditorEmptyView` ("standardized first-run experience"), empty task flow area with *Select task flow / Import / Add task*, workspace with suggested task flow | Every item has a designed empty state |
| **Templates & samples** | Task flow templates on Home, predesigned task flows, report templates (*Create from template*), Package Installer sample | Start from something |
| **Recommended vs All** | New item pane on a task (Recommended items ↔ All items), favourites star | Reduces choice overload |
| **Status chips & badges** | Endorsement badges, sensitivity labels, Status column, Git status, Last run status colours | Glanceable state |
| **"…" More options everywhere** | Every list row and card | Same verbs across item types |
| **Context-aware help** | Help pane feature-aware view | Docs follow the screen |
| **Copilot in context** | Notebook chat pane, NL→SQL/KQL, report Copilot | Scoped to the item |
| **Tabs & object explorer** | Multitasking | Workspace colour/number badges |
| **Consistent icon system & Fluent 2** | Fabric UX System, new item icon system | Partners must comply |

### 7.2 Onboarding

- **Trials**: a 60-day Fabric trial capacity. The account manager shows trial status, and an expiring trial appears in the Status column.
- Home has learning resources and task flow templates. The help pane suggests "keep Help open while you learn a new workload".
- The New item pane is grouped by job-to-be-done. Recommended items per task.
- Sample data and templates are offered inside item empty states (e.g. a lakehouse "start with sample data") **[general knowledge]**.

### Implication for my-house

1. **Ribbon + canvas + right properties pane** is the grammar. Floor plan editor: ribbon Home (Select, Wall, Door, Window, Stair, Room, Dimension), Insert, View (levels, layers), Analyze (areas, daylight). Canvas in the centre. Right pane with tabs **Build / Format / Analyze**, mirroring the Visualizations pane: *Build* = element type and parameters, *Format* = line weights and hatches, *Analyze* = area, compliance and cost. A Filters-pane analogue = **Visibility filters** (by level, phase, category).
2. **Bottom configuration pane** for the pipeline and watcher canvases, with Parameters/Variables/Settings/Output when nothing is selected.
3. **Model view for the Building model**: element-type cards with relationship lines, cardinality markers and filter-direction arrows, double-click to edit the relationship, and custom layouts ("Structure", "Finishes", "MEP") once the model has many tables.
4. **Lineage canvas** with highlight-chain and dim-the-rest, external-project cards, and impact analysis side pane with Notify contacts.
5. **Designed empty states for every element type**: Survey empty state offers *Import geodetic map (DXF/GML) · Import point cloud · Draw plot boundary · Use sample plot*. Floor plan empty state offers *Start from Survey · Start from template · Trace a PDF*.
6. **Templates everywhere**: project templates on Home, predesigned process maps, drawing-set templates ("Polish permit set PAB"), Package Installer-style "starter project" with sample elements.
7. **Glanceable status**: endorsement badges, sensitivity label, a Git status column, last job status colours, and a Status column ("Survey outdated – newer version available", "Render failed").
8. **Consistency rule** (the real secret of Fabric): the same verbs (Open, Share, Settings, Impact analysis, Version history, Move to, Assign to task) in the same "…" menu for *every* element type, and a shared design system (Fluent 2 tokens). Enforce it for partner workloads as Fabric does.

---

## 8. Things I could not confirm (open questions for the owner)

1. The exact list of nav-pane entries and their order in late 2026 (Monitor/Real-Time placement, whether "Create" remains a separate hub).
2. The new maximum number of open tabs after the 10-item cap was lifted.
3. Whether deployment-pipeline pairing internally uses `logicalId` (Git does; the deployment docs describe only the parent/clone connection).
4. The internal lineage derivation mechanism (I infer: from declared references in definitions and bindings).
5. Whether first-party editors are hosted with the same iframe/host-API mechanism as partner workloads.
6. The full workspace list-view column set and the item-settings section list per type.
7. The full Copilot shell experience: I found no single universal Copilot pane in the docs I read, only per-workload panes plus Power BI standalone chat.
8. Docs contradict each other on Git support for workspace folders (the folders page says unsupported; the Git process page describes folder mirroring) and on the item-recovery minimum retention (3 vs 7 days).

---

## Sources

Shell, navigation, hubs
- https://learn.microsoft.com/en-us/fabric/fundamentals/fabric-home (Fabric Home)
- https://learn.microsoft.com/en-us/fabric/fundamentals/create-items-in-workspaces (Create items in workspaces)
- https://learn.microsoft.com/fabric/fundamentals/fabric-settings (Fabric settings)
- https://learn.microsoft.com/en-ca/Fabric/fundamentals/fabric-help-pane (Help pane)
- https://learn.microsoft.com/en-us/fabric/get-started/fabric-search (Global search)
- https://blog.fabric.microsoft.com/en-us/blog/supercharge-your-workflow-new-multitasking-features-coming-to-fabric (Supercharge your workflow: multitasking features)
- https://learn.microsoft.com/en-us/fabric/workload-development-kit/multitasking (Multitasking for workload items)
- https://learn.microsoft.com/fabric/governance/onelake-catalog-overview (OneLake catalog overview)
- https://learn.microsoft.com/fabric/governance/onelake-catalog-explore (OneLake catalog Explore tab)
- https://learn.microsoft.com/en-us/fabric/governance/onelake-catalog-item-details (Item details view)
- https://learn.microsoft.com/fabric/workload-development-kit/more-workloads-add (Workload hub)
- https://learn.microsoft.com/en-us/fabric/admin/monitoring-hub (Monitor hub)
- https://learn.microsoft.com/en-us/fabric/admin/monitoring-hub-jobs (Monitor job runs)
- https://learn.microsoft.com/en-us/Fabric/real-time-hub/real-time-hub-overview (Real-Time hub overview)
- https://learn.microsoft.com/en-ca/Fabric/real-time-hub/fabric-events-overview (Fabric events overview)
- https://learn.microsoft.com/fabric/get-started/copilot-fabric-overview (Copilot in Fabric overview)

Workspaces, governance
- https://learn.microsoft.com/en-us/fabric/fundamentals/workspaces (Workspaces)
- https://learn.microsoft.com/en-us/fabric/fundamentals/workspaces-folders (Folders in workspaces)
- https://learn.microsoft.com/en-us/fabric/fundamentals/roles-workspaces (Roles in workspaces)
- https://learn.microsoft.com/en-us/fabric/get-started/task-flow-overview (Task flows overview)
- https://learn.microsoft.com/en-us/fabric/get-started/task-flow-work-with (Work with task flows)
- https://learn.microsoft.com/en-us/fabric/fundamentals/task-flow-create (Set up a task flow)
- https://learn.microsoft.com/en-us/fabric/fundamentals/task-flow-multiple-canvases (Multiple task flow canvases)
- https://blog.fabric.microsoft.com/en/blog/announcing-the-general-availability-ga-of-task-flows-in-microsoft-fabric (Task flows GA announcement)
- https://learn.microsoft.com/en-us/fabric/governance/tags-overview (Tags overview)
- https://learn.microsoft.com/en-us/fabric/governance/domains (Fabric domains)
- https://learn.microsoft.com/en-us/fabric/security/workspace-identity (Workspace identity)
- https://learn.microsoft.com/en-us/fabric/admin/item-recovery (Item recovery / recycle bin)
- https://learn.microsoft.com/en-us/fabric/governance/endorsement-overview (Endorsement overview)
- https://learn.microsoft.com/en-us/fabric/governance/information-protection (Information protection / sensitivity labels)
- https://learn.microsoft.com/en-us/fabric/governance/lineage (Lineage in Fabric)
- https://learn.microsoft.com/en-us/fabric/governance/impact-analysis (Impact analysis)

Item model, definitions, extensibility
- https://learn.microsoft.com/en-us/fabric/fundamentals/fabric-terminology (Fabric terminology)
- https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/item-management-overview (Item management overview)
- https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/item-definition-overview (Item definition overview)
- https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/notebook-definition (Notebook definition)
- https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/datapipeline-definition (DataPipeline definition)
- https://learn.microsoft.com/en-us/fabric/cicd/git-integration/source-code-format (Git integration source code format)
- https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report (Power BI project report folder)
- https://learn.microsoft.com/power-bi/developer/projects/projects-dataset (Power BI project semantic model folder)
- https://learn.microsoft.com/fabric/extensibility-toolkit/extensibility-toolkit-overview (Extensibility Toolkit overview)
- https://learn.microsoft.com/fabric/extensibility-toolkit/architecture (Extensibility Toolkit architecture)
- https://learn.microsoft.com/en-ie/Fabric/extensibility-toolkit/concept-item-overview (Extensibility Toolkit item concept)
- https://learn.microsoft.com/en-ie/Fabric/extensibility-toolkit/how-to-store-item-definition (Store item definition)
- https://learn.microsoft.com/en-us/fabric/workload-development-kit/workload-environment (Introducing workloads / WDK architecture)
- https://learn.microsoft.com/en-ca/fabric/workload-development-kit/item-lifecycle (WDK item lifecycle)
- https://blog.fabric.microsoft.com/blog/introducing-the-fabric-ux-system-our-primary-resource-for-extending-fabric-experiences (Introducing the Fabric UX System)
- https://learn.microsoft.com/en-us/fabric/apps/overview (Fabric Apps overview)

Connections between items
- https://learn.microsoft.com/en-us/fabric/onelake/onelake-overview (OneLake overview)
- https://learn.microsoft.com/en-us/fabric/onelake/onelake-shortcuts (OneLake shortcuts)
- https://learn.microsoft.com/fabric/data-factory/data-source-management (Data source management / connections and gateways)
- https://learn.microsoft.com/en-us/fabric/data-factory/activity-overview (Pipeline activity overview)
- https://learn.microsoft.com/en-ca/fabric/data-factory/pipeline-canvas-experience (Pipeline canvas experience)
- https://learn.microsoft.com/fabric/data-factory/pipeline-storage-event-triggers (Pipeline storage event triggers)
- https://blog.fabric.microsoft.com/en-us/blog/unlocking-flexibility-in-fabric-introducing-multiple-scheduler-and-ci-cd-support (Multiple scheduler and CI/CD support)
- https://learn.microsoft.com/en-us/fabric/fundamentals/direct-lake-overview (Direct Lake overview)
- https://learn.microsoft.com/power-bi/transform-model/desktop-relationship-view (Model view in Power BI Desktop)
- https://learn.microsoft.com/en-nz/power-bi/create-reports/service-the-report-editor-take-a-tour (Tour the report editor)
- https://learn.microsoft.com/en-us/power-bi/connect-data/service-datasets-permissions (Semantic model permissions)
- https://learn.microsoft.com/power-bi/connect-data/service-dataset-details-page (Semantic model details page)
- https://learn.microsoft.com/en-us/fabric/real-time-intelligence/data-activator/activator-introduction (What is Activator)
- https://learn.microsoft.com/en-us/fabric/cicd/variable-library/variable-library-overview (Variable library overview)
- https://learn.microsoft.com/en-au/fabric/cicd/variable-library/item-reference-variable-type (Item reference variable type)
- https://learn.microsoft.com/en-us/fabric/mirroring/overview (Mirroring overview)

Lifecycle
- https://learn.microsoft.com/en-us/fabric/cicd/git-integration/git-integration-process (Git integration process)
- https://learn.microsoft.com/en-us/fabric/cicd/git-integration/branched-workspace (Branch workspaces)
- https://blog.fabric.microsoft.com/en/blog/introducing-new-branching-capabilities-in-fabric-git-integration (New branching capabilities in Git integration)
- https://learn.microsoft.com/en-us/fabric/cicd/deployment-pipelines/intro-to-deployment-pipelines (Intro to deployment pipelines)
- https://learn.microsoft.com/en-us/fabric/cicd/deployment-pipelines/understand-the-deployment-process (The deployment pipelines process)
- https://learn.microsoft.com/en-us/power-bi/transform-model/service-semantic-model-version-history (Semantic model version history)
- https://learn.microsoft.com/en-us/power-bi/consumer/org-app-items/org-app-items (Org apps)
- https://learn.microsoft.com/power-bi/consumer/end-user-subscribe (Email subscriptions)

Platform architecture and APIs
- https://learn.microsoft.com/en-us/fabric/enterprise/licenses (Fabric licenses and capacities)
- https://learn.microsoft.com/en-us/fabric/enterprise/throttling (Fabric throttling policy)
- https://learn.microsoft.com/rest/api/fabric/articles/long-running-operation (Long running operations)
- https://learn.microsoft.com/en-us/rest/api/fabric/core/job-scheduler (Job Scheduler REST API)
