-- Countries now come from the application's built-in A–Z list instead of
-- editable dropdown options. Saved short names move to the listed names;
-- regions such as "Africa" or "Global" are kept as they are.
WITH renamed(old_name, new_name) AS (VALUES
  ('uae', 'United Arab Emirates'), ('dubai', 'United Arab Emirates'),
  ('us', 'United States'), ('usa', 'United States'), ('u.s.', 'United States'), ('u.s.a.', 'United States'),
  ('uk', 'United Kingdom'), ('u.k.', 'United Kingdom'), ('great britain', 'United Kingdom'), ('england', 'United Kingdom'),
  ('saudi', 'Saudi Arabia'), ('ksa', 'Saudi Arabia'), ('paris', 'France'), ('turkey', 'Türkiye'),
  ('korea', 'South Korea'), ('czech republic', 'Czechia'), ('ivory coast', 'Côte d''Ivoire'),
  ('swaziland', 'Eswatini'), ('burma', 'Myanmar'), ('macau', 'Macao'), ('east timor', 'Timor-Leste'), ('cape verde', 'Cabo Verde')
)
UPDATE public.clients c SET country = r.new_name FROM renamed r WHERE lower(trim(c.country)) = r.old_name;

WITH renamed(old_name, new_name) AS (VALUES
  ('uae', 'United Arab Emirates'), ('dubai', 'United Arab Emirates'),
  ('us', 'United States'), ('usa', 'United States'), ('u.s.', 'United States'), ('u.s.a.', 'United States'),
  ('uk', 'United Kingdom'), ('u.k.', 'United Kingdom'), ('great britain', 'United Kingdom'), ('england', 'United Kingdom'),
  ('saudi', 'Saudi Arabia'), ('ksa', 'Saudi Arabia'), ('paris', 'France'), ('turkey', 'Türkiye'),
  ('korea', 'South Korea'), ('czech republic', 'Czechia'), ('ivory coast', 'Côte d''Ivoire'),
  ('swaziland', 'Eswatini'), ('burma', 'Myanmar'), ('macau', 'Macao'), ('east timor', 'Timor-Leste'), ('cape verde', 'Cabo Verde')
)
UPDATE public.trial_accounts t SET country = r.new_name FROM renamed r WHERE lower(trim(t.country)) = r.old_name;

DELETE FROM public.config_options WHERE config_key = 'country';
