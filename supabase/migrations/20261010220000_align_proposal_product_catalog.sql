-- Align selectable products with the referenced Taqtics Proposal catalog.
-- Existing client/trial module selections are retained; edit forms continue
-- to include saved labels even when they are absent from the option catalog.
-- Custom configuration options outside the old ZIP seed list are retained.

DELETE FROM public.config_options
WHERE config_key = 'module'
  AND label IN ('Checklist&Task', 'Audit', 'Issue Ticketing', 'E-Learning', 'VM', 'Attendance');

WITH catalog(label, sort_order) AS (
  VALUES
    ('Tasks & Checklists', 1),
    ('Issue Tracking', 2),
    ('Roster Mgmt', 3),
    ('Operational Audit', 4),
    ('Visual Merchandising', 5),
    ('Knowledge Centre', 6),
    ('Asset Management', 7),
    ('Noticeboard', 8)
)
INSERT INTO public.config_options (config_key, label, sort_order)
SELECT 'module', catalog.label, catalog.sort_order
FROM catalog
WHERE NOT EXISTS (
  SELECT 1 FROM public.config_options existing
  WHERE existing.config_key = 'module' AND existing.label = catalog.label
);

UPDATE public.config_options existing
SET sort_order = catalog.sort_order
FROM (VALUES
  ('Tasks & Checklists', 1),
  ('Issue Tracking', 2),
  ('Roster Mgmt', 3),
  ('Operational Audit', 4),
  ('Visual Merchandising', 5),
  ('Knowledge Centre', 6),
  ('Asset Management', 7),
  ('Noticeboard', 8)
) AS catalog(label, sort_order)
WHERE existing.config_key = 'module' AND existing.label = catalog.label;
