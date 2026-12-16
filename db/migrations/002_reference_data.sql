-- =====================================================================
-- Reference data: category tree, configurable questions, default settings.
-- Everything here is editable by administrators from /admin/categories.
-- =====================================================================

-- Main categories ------------------------------------------------------
INSERT INTO categories (slug, name, description, icon, sort_order) VALUES
  ('furniture',    'Furniture & accommodation',   'Beds, chairs, tables, wardrobes and other furniture.',        'armchair',     10),
  ('medical',      'Medical & healthcare equipment', 'Hospital beds, wheelchairs, walking aids and care equipment.', 'heart-pulse', 20),
  ('appliances',   'Household appliances',        'Fridges, washing machines, ovens and other appliances.',      'refrigerator', 30),
  ('it',           'IT & electronics',            'Computers, screens, printers, phones and accessories.',       'laptop',       40),
  ('construction', 'Construction & materials',    'Wood, metal, tools, building and electrical materials.',      'hammer',       50),
  ('textiles',     'Clothing & textiles',         'Clothing, blankets, curtains, bedding and fabric.',           'shirt',        60),
  ('other',        'Other',                       'Anything that does not fit the other categories.',            'package',      99);

-- Sub-categories -------------------------------------------------------
INSERT INTO categories (parent_id, slug, name, sort_order)
SELECT p.id, v.slug, v.name, v.ord
FROM (VALUES
  ('furniture', 'furniture-beds',            'Beds',              10),
  ('furniture', 'furniture-mattresses',      'Mattresses',        20),
  ('furniture', 'furniture-chairs',          'Chairs',            30),
  ('furniture', 'furniture-tables',          'Tables',            40),
  ('furniture', 'furniture-sofas',           'Sofas',             50),
  ('furniture', 'furniture-wardrobes',       'Wardrobes',         60),
  ('furniture', 'furniture-shelves',         'Shelves',           70),
  ('furniture', 'furniture-desks',           'Desks',             80),
  ('furniture', 'furniture-cabinets',        'Cabinets',          90),
  ('furniture', 'furniture-storage',         'Storage furniture', 100),

  ('medical', 'medical-hospital-beds',       'Hospital beds',            10),
  ('medical', 'medical-chairs',              'Medical chairs',           20),
  ('medical', 'medical-wheelchairs',         'Wheelchairs',              30),
  ('medical', 'medical-walking-aids',        'Walking aids',             40),
  ('medical', 'medical-storage',             'Medical storage equipment', 50),
  ('medical', 'medical-examination',         'Examination furniture',    60),

  ('appliances', 'appliances-refrigerators', 'Refrigerators',     10),
  ('appliances', 'appliances-washing',       'Washing machines',  20),
  ('appliances', 'appliances-dishwashers',   'Dishwashers',       30),
  ('appliances', 'appliances-ovens',         'Ovens',             40),
  ('appliances', 'appliances-microwaves',    'Microwaves',        50),
  ('appliances', 'appliances-other',         'Other appliances',  60),

  ('it', 'it-computers',                     'Computers',              10),
  ('it', 'it-screens',                       'Screens',                20),
  ('it', 'it-printers',                      'Printers',               30),
  ('it', 'it-telephones',                    'Telephones',             40),
  ('it', 'it-tablets',                       'Tablets',                50),
  ('it', 'it-accessories',                   'Electronic accessories', 60),

  ('construction', 'construction-wood',      'Wood',                10),
  ('construction', 'construction-metal',     'Metal',               20),
  ('construction', 'construction-tools',     'Tools',               30),
  ('construction', 'construction-building',  'Building materials',  40),
  ('construction', 'construction-electrical','Electrical equipment',50),

  ('textiles', 'textiles-clothing',          'Clothing',  10),
  ('textiles', 'textiles-blankets',          'Blankets',  20),
  ('textiles', 'textiles-curtains',          'Curtains',  30),
  ('textiles', 'textiles-bedding',           'Bedding',   40),
  ('textiles', 'textiles-fabric',            'Fabric',    50)
) AS v(parent_slug, slug, name, ord)
JOIN categories p ON p.slug = v.parent_slug;

-- Category-specific questions ---------------------------------------------
-- Questions attach to a category and are inherited by all its sub-categories.
-- Add / edit / disable them from the admin UI — no code change needed.
INSERT INTO category_questions (category_id, key, label, help_text, type, options, required, sort_order)
SELECT c.id, v.key, v.label, v.help, v.type, v.options::jsonb, v.required, v.ord
FROM (VALUES
  -- Hospital beds
  ('medical-hospital-beds', 'bed_drive',        'Are the beds electric or manual?', NULL, 'select',
     '[{"value":"electric","label":"Electric"},{"value":"manual","label":"Manual"},{"value":"mixed","label":"Some of each"}]', true, 10),
  ('medical-hospital-beds', 'mattress_included','Are mattresses included?', NULL, 'boolean', '[]', false, 20),
  ('medical-hospital-beds', 'side_rails',       'Are side rails included?', NULL, 'boolean', '[]', false, 30),
  ('medical-hospital-beds', 'damaged_components','Are there any damaged or missing components?', 'For example a broken remote, a missing rail, a worn motor.', 'textarea', '[]', false, 40),
  ('medical-hospital-beds', 'safety_compliance','Are they compliant with relevant safety requirements?', 'Optional. Leave on "I don''t know" if you are not sure.', 'select',
     '[{"value":"yes","label":"Yes"},{"value":"no","label":"No"},{"value":"unknown","label":"I don''t know"}]', false, 50),

  -- Anything medical (inherited by all medical sub-categories)
  ('medical', 'disinfected',                    'Has the equipment been cleaned and disinfected?', NULL, 'boolean', '[]', false, 5),

  -- Chairs
  ('furniture-chairs', 'stackable',             'Are they stackable?', NULL, 'boolean', '[]', false, 10),
  ('furniture-chairs', 'stable',                'Are they stable?', 'No wobbling or loose legs.', 'select',
     '[{"value":"all","label":"Yes, all of them"},{"value":"most","label":"Most of them"},{"value":"some","label":"Only some"}]', false, 20),
  ('furniture-chairs', 'damaged_count',         'How many are damaged?', 'Enter 0 if none.', 'number', '[]', false, 30),
  ('furniture-chairs', 'use_type',              'Suitable for professional or domestic use?', NULL, 'select',
     '[{"value":"professional","label":"Professional"},{"value":"domestic","label":"Domestic"},{"value":"both","label":"Both"}]', false, 40),

  -- Mattresses
  ('furniture-mattresses', 'mattress_size',     'Size', NULL, 'select',
     '[{"value":"90","label":"Single (90 cm)"},{"value":"140","label":"Double (140 cm)"},{"value":"160","label":"Queen (160 cm)"},{"value":"180","label":"King (180 cm)"},{"value":"other","label":"Other"}]', false, 10),
  ('furniture-mattresses', 'protective_cover',  'Protective cover included?', NULL, 'boolean', '[]', false, 20),
  ('furniture-mattresses', 'stains_or_odours',  'Any stains or odours?', 'Recipients appreciate honesty here.', 'boolean', '[]', false, 30),

  -- Wheelchairs
  ('medical-wheelchairs', 'wheelchair_type',    'Type', NULL, 'select',
     '[{"value":"manual","label":"Manual"},{"value":"electric","label":"Electric"},{"value":"transfer","label":"Transfer chair"}]', true, 10),
  ('medical-wheelchairs', 'foldable',           'Foldable?', NULL, 'boolean', '[]', false, 20),
  ('medical-wheelchairs', 'footrests_included', 'Footrests included?', NULL, 'boolean', '[]', false, 30),

  -- Computers
  ('it-computers', 'computer_type',             'Desktop or laptop?', NULL, 'select',
     '[{"value":"desktop","label":"Desktop"},{"value":"laptop","label":"Laptop"},{"value":"all_in_one","label":"All-in-one"},{"value":"mixed","label":"A mix"}]', true, 10),
  ('it-computers', 'chargers_included',         'Are chargers / power cables included?', NULL, 'boolean', '[]', false, 20),
  ('it-computers', 'reset_ready',               'Are they wiped and ready for reuse?', 'Data erased and a clean operating system installed.', 'select',
     '[{"value":"yes","label":"Yes, wiped and ready"},{"value":"wiped","label":"Data wiped, no system installed"},{"value":"no","label":"Not yet"},{"value":"unknown","label":"I don''t know"}]', false, 30),

  -- Appliances (inherited by every appliance sub-category)
  ('appliances', 'tested_working',              'Have you tested that it works?', NULL, 'select',
     '[{"value":"yes","label":"Yes, recently"},{"value":"no","label":"No"},{"value":"unknown","label":"I don''t know"}]', false, 10),
  ('appliances', 'energy_class',                'Energy class (if known)', 'For example A++ or E.', 'text', '[]', false, 20),

  -- Clothing
  ('textiles-clothing', 'clean_and_sorted',     'Are the items clean?', NULL, 'boolean', '[]', false, 10),
  ('textiles-clothing', 'sizes',                'Sizes / audience', 'For example "adult, mixed sizes" or "children 4-8 years".', 'text', '[]', false, 20)
) AS v(cat_slug, key, label, help, type, options, required, ord)
JOIN categories c ON c.slug = v.cat_slug;

-- Platform settings -----------------------------------------------------
INSERT INTO platform_settings (key, value) VALUES
  ('require_moderation',          'false'::jsonb),   -- true: new donations wait in "pending_review" until an admin approves
  ('require_verified_recipients', 'false'::jsonb),   -- true: only verified recipient organisations may send requests
  ('site_name',                   '"DonaLink"'::jsonb);
