# Admin Demo projects

The Demo workspace stores isolated project map drafts in `public.admin_demo_projects`. It reuses the exact same `MapVisualizer` project map system as production projects (`จัดผัง`, `ระบายบ้าน`, `สร้างถนน`, `สร้างสวน`, `สร้างเส้นรั้ว`, `ลบ`, `ขนาด Grid`, `โหมดบ้าน / โหมดสาธารณูปโภค`, Plot Directory) while keeping all writes completely isolated from production `projects`, `plots`, tasks, sales, billing, and notification tables.

## Access

- Only an authenticated, active **Admin** from the existing `app_current_actor()` trusted-identity contract can read, create, edit, or delete a Demo project. Owner is not Admin.
- RLS enforces this independently of menu visibility and client-side checks. User-editable JWT metadata is not an authorization source.
- All Admins can see Demo projects. `created_by` records the creator; it is not an owner-only access restriction.
- Client writes cannot change creator, creation time, identity or revision.
- Every update advances the server-controlled revision. Clients must update by both `id` and the last loaded `revision`; no matching row means another save won, so reload rather than overwrite.

## Data contract (v2)

Each draft has `id`, `name`, `layout_data`, `created_by`, `created_at`, `updated_at` and `revision`.

Version 2 `layout_data` matches the production `MapVisualizer` format:
- `version`: `2`
- `cols`: integer `4..100` (default `40`)
- `rows`: integer `4..80` (default `24`)
- `mapGrid`: array of cells `{ id, type, x, y, plotId?, widthM?, pipeSpec?, manholeSpec?, spanDistanceM?, flowDir? }` where `type` is `'plot' | 'road' | 'park' | 'fence-h' | 'fence-v' | 'infra-h' | 'infra-v' | 'sidewalk-h' | 'sidewalk-v' | 'drainage-h' | 'drainage-v' | 'manhole'`. For sidewalks, `widthM` is `0.85` (normal) or `1.15` (electric-pole side). For drainage pipes, `pipeSpec` is `'rcp-40-std'` (`0.40x1.00 ม. อัดแรง`), `'rcp-60-std'` (`0.60x1.00 ม. อัดแรง`), or `'rcp-60-tis3'` (`มอก. ชั้น 3 0.60x1.00 ม.`), optional `spanDistanceM` stores the entered center-to-center span distance in meters, and optional `flowDir` (`'forward' | 'reverse'`) renders water flow arrows along the span. For manholes, `manholeSpec` is `'mh-070'` (`บ่อพัก 0.70 เมตร`), `'mh-080'` (`บ่อพัก 0.80 เมตร`), or `'wq-100'` (`บ่อตรวจคุณภาพน้ำ 1.00 เมตร`).
- `plots`: array of sandbox-local plots `{ id, plot_name, house_type_id?, type?, foreman?, is_completed?, has_customer?, sale_status?, highlight_color?, highlight_note?, progress?, planned?, status? }`

Legacy v1 rows remain readable and are normalized to a clean v2 canvas in the UI.

## Installation and verification

Migrations:
1. `supabase/migrations/20261114032346_admin_demo_projects.sql`
2. `supabase/migrations/20261208160000_admin_demo_projects_map_v2.sql`

Apply both migrations through the project's normal reviewed migration deployment process.
