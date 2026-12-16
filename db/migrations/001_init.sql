-- =====================================================================
-- DonaLink — initial schema (PostgreSQL 14+; tested on 16)
-- Plain Postgres: also works on Supabase (no extension is mandatory).
-- =====================================================================

-- Optional trigram index support for product search. Never fatal if missing.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN others THEN
  RAISE NOTICE 'pg_trgm not available: product search will use sequential ILIKE';
END $$;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- Accounts & sessions
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 text NOT NULL,
  password_hash         text NOT NULL,
  full_name             text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 200),
  role                  text NOT NULL CHECK (role IN ('donor', 'recipient', 'admin')),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  deletion_requested_at timestamptz,
  last_login_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,         -- sha256 of the cookie value; the raw token is never stored
  user_agent  text,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

-- ---------------------------------------------------------------------
-- Organisations (donors and recipients share one table; individuals are
-- organisations of type 'individual' so every rule works uniformly)
-- ---------------------------------------------------------------------
CREATE TABLE organizations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                text NOT NULL CHECK (kind IN ('donor', 'recipient')),
  type                text NOT NULL,
  name                text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  registration_number text,
  contact_name        text,
  email               text,
  phone               text,
  website             text,
  address_line        text,
  postal_code         text,
  city                text,
  department_code     text,
  country             text NOT NULL DEFAULT 'FR',
  lat                 double precision CHECK (lat BETWEEN -90 AND 90),
  lng                 double precision CHECK (lng BETWEEN -180 AND 180),
  description         text,
  verification_status text NOT NULL DEFAULT 'unverified'
                      CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
  verified_at         timestamptz,
  verified_by         uuid REFERENCES users (id) ON DELETE SET NULL,
  is_individual       boolean GENERATED ALWAYS AS (type = 'individual') STORED,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  CONSTRAINT organizations_type_matches_kind CHECK (
    (kind = 'donor' AND type IN ('company', 'hospital', 'retirement_home', 'hotel_restaurant',
                                 'education', 'public_institution', 'individual', 'other'))
    OR
    (kind = 'recipient' AND type IN ('charity', 'association', 'recyclerie', 'social_enterprise',
                                     'humanitarian', 'community', 'other'))
  )
);
CREATE INDEX organizations_kind_idx ON organizations (kind) WHERE deleted_at IS NULL;
CREATE INDEX organizations_geo_idx ON organizations (lat, lng);
CREATE INDEX organizations_dept_idx ON organizations (department_code);
CREATE TRIGGER organizations_updated BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE organization_members (
  org_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'member')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
-- One organisation per user for now (multi-organisation users are a Phase 3 topic).
CREATE UNIQUE INDEX organization_members_user_unique ON organization_members (user_id);

CREATE TABLE donor_profiles (
  org_id              uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  details             jsonb NOT NULL DEFAULT '{}'::jsonb,   -- type-specific registration answers (see lib/donor-types.ts)
  typical_items       text,
  is_recurring_donor  boolean NOT NULL DEFAULT false
);

CREATE TABLE recipient_profiles (
  org_id                        uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  activities                    text,
  beneficiaries                 text,
  preferred_category_ids        uuid[] NOT NULL DEFAULT '{}',
  default_radius_km             integer NOT NULL DEFAULT 50 CHECK (default_radius_km BETWEEN 1 AND 2000),
  max_collection_capacity       integer CHECK (max_collection_capacity > 0),
  capacity_unit                 text NOT NULL DEFAULT 'items',
  can_receive_large_deliveries  boolean NOT NULL DEFAULT false,
  has_loading_facilities        boolean NOT NULL DEFAULT false,
  can_collect_themselves        boolean NOT NULL DEFAULT true,
  collection_notes              text
);

-- ---------------------------------------------------------------------
-- Categories & admin-configurable questions
-- ---------------------------------------------------------------------
CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid REFERENCES categories (id) ON DELETE RESTRICT,
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text NOT NULL,
  description text,
  icon        text,
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX categories_parent_idx ON categories (parent_id);

CREATE TABLE category_questions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,48}$'),
  label       text NOT NULL,
  help_text   text,
  type        text NOT NULL CHECK (type IN ('text', 'textarea', 'number', 'boolean', 'select', 'multiselect')),
  options     jsonb NOT NULL DEFAULT '[]'::jsonb,           -- [{ "value": "electric", "label": "Electric" }]
  required    boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  UNIQUE (category_id, key)
);
CREATE INDEX category_questions_cat_idx ON category_questions (category_id);

-- ---------------------------------------------------------------------
-- Donations
-- ---------------------------------------------------------------------
CREATE TABLE donations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  created_by          uuid REFERENCES users (id) ON DELETE SET NULL,
  title               text NOT NULL DEFAULT '' CHECK (length(title) <= 200),
  description         text,
  kind                text NOT NULL DEFAULT 'one_time' CHECK (kind IN ('one_time', 'recurring')),
  recurring_note      text,
  category_id         uuid REFERENCES categories (id) ON DELETE SET NULL,   -- general (top-level) category
  address_line        text,
  postal_code         text,
  city                text,
  department_code     text,
  country             text NOT NULL DEFAULT 'FR',
  lat                 double precision CHECK (lat BETWEEN -90 AND 90),      -- exact pickup point: private for individuals
  lng                 double precision CHECK (lng BETWEEN -180 AND 180),
  -- What everybody else sees. Equal to lat/lng for professional donors; snapped + jittered for
  -- individuals. ALL public distance / map / radius queries must use these two columns, never lat/lng,
  -- otherwise several accounts could trilaterate a private address.
  public_lat          double precision CHECK (public_lat BETWEEN -90 AND 90),
  public_lng          double precision CHECK (public_lng BETWEEN -180 AND 180),
  available_from      date,
  collection_deadline date,
  flexible            boolean NOT NULL DEFAULT false,
  urgent              boolean NOT NULL DEFAULT false,
  services            text[] NOT NULL DEFAULT '{}',
  transport_fee       text CHECK (transport_fee IN ('free', 'paid', 'negotiable')),
  transport_area_km   integer CHECK (transport_area_km > 0),
  transport_area_text text,
  services_note       text,
  search_text         text NOT NULL DEFAULT '',                 -- accent-stripped, lowercased; maintained by the app
  status              text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'pending_review', 'active', 'paused', 'completed', 'expired', 'removed', 'deleted')),
  moderation_note     text,
  published_at        timestamptz,
  completed_at        timestamptz,
  expiry_notified_at  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT donations_services_allowed CHECK (services <@ ARRAY[
    'transport_by_donor', 'delivery_to_recipient', 'collection_only', 'loading_assistance',
    'disassembly', 'packaging', 'flexible_collection', 'specific_requirements', 'other'
  ]::text[]),
  CONSTRAINT donations_dates_ordered CHECK (
    available_from IS NULL OR collection_deadline IS NULL OR collection_deadline >= available_from
  )
);
CREATE INDEX donations_status_pub_idx ON donations (status, published_at DESC);
CREATE INDEX donations_org_idx ON donations (org_id);
CREATE INDEX donations_dept_idx ON donations (department_code);
CREATE INDEX donations_geo_idx ON donations (public_lat, public_lng);
CREATE INDEX donations_services_idx ON donations USING gin (services);
CREATE INDEX donations_deadline_idx ON donations (collection_deadline) WHERE status = 'active';
CREATE TRIGGER donations_updated BEFORE UPDATE ON donations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DO $$
BEGIN
  EXECUTE 'CREATE INDEX donations_search_trgm_idx ON donations USING gin (search_text gin_trgm_ops)';
EXCEPTION WHEN others THEN
  RAISE NOTICE 'skipping trigram index';
END $$;

CREATE TABLE donation_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id         uuid NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  category_id         uuid NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  name                text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  quantity_total      integer NOT NULL CHECK (quantity_total > 0),
  quantity_reserved   integer NOT NULL DEFAULT 0,
  quantity_available  integer GENERATED ALWAYS AS (quantity_total - quantity_reserved) STORED,
  unit                text NOT NULL DEFAULT 'piece(s)',
  description         text,
  brand_model         text,
  dimensions          text,
  color               text,
  purchase_year       integer CHECK (purchase_year BETWEEN 1950 AND 2100),
  condition           text NOT NULL CHECK (condition IN ('new', 'excellent', 'good', 'fair', 'needs_repair', 'for_parts')),
  condition_rank      integer GENERATED ALWAYS AS (
                        CASE condition WHEN 'new' THEN 1 WHEN 'excellent' THEN 2 WHEN 'good' THEN 3
                                       WHEN 'fair' THEN 4 WHEN 'needs_repair' THEN 5 ELSE 6 END
                      ) STORED,
  functional_status   text NOT NULL DEFAULT 'unknown'
                      CHECK (functional_status IN ('fully_functional', 'minor_defects', 'partially_functional', 'not_functional', 'unknown')),
  comments            text,
  answers             jsonb NOT NULL DEFAULT '{}'::jsonb,       -- answers to admin-defined category questions
  sort_order          integer NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  -- Hard guarantee: reserved stock can never exceed stock, and a donor can never
  -- lower the total below what is already promised to accepted requests (rule 9).
  CONSTRAINT donation_items_reserved_within_total CHECK (quantity_reserved >= 0 AND quantity_reserved <= quantity_total)
);
CREATE INDEX donation_items_donation_idx ON donation_items (donation_id, sort_order);
CREATE INDEX donation_items_category_idx ON donation_items (category_id);
CREATE TRIGGER donation_items_updated BEFORE UPDATE ON donation_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE product_images (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id   uuid NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  item_id       uuid REFERENCES donation_items (id) ON DELETE CASCADE,   -- NULL = general photo of the whole donation
  storage_key   text NOT NULL UNIQUE,
  thumb_key     text NOT NULL UNIQUE,
  mime          text NOT NULL,
  width         integer,
  height        integer,
  size_bytes    integer NOT NULL,
  original_name text,
  sort_order    integer NOT NULL DEFAULT 0,
  is_cover      boolean NOT NULL DEFAULT false,
  uploaded_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_images_donation_idx ON product_images (donation_id, sort_order);
CREATE INDEX product_images_item_idx ON product_images (item_id);
CREATE UNIQUE INDEX product_images_one_cover ON product_images (donation_id) WHERE is_cover;

-- Collection windows offered by the donor. One flexible shape covers:
--  * a specific date            (date_start = date_end)
--  * a date range               (any dates, weekdays NULL)
--  * "every weekday 9am-4pm"    (weekdays = {1,2,3,4,5}, time_start/time_end)
--  * several possible dates     (several rows)
CREATE TABLE donation_availability (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id uuid NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  date_start  date NOT NULL,
  date_end    date NOT NULL,
  weekdays    smallint[] CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]),   -- 0 = Sunday … 6 = Saturday
  time_start  time,
  time_end    time,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (date_end >= date_start),
  CHECK ((time_start IS NULL) = (time_end IS NULL)),
  CHECK (time_start IS NULL OR time_end > time_start)
);
CREATE INDEX donation_availability_donation_idx ON donation_availability (donation_id);

-- Recipient organisation availability: recurring weekly slots + unavailable periods.
CREATE TABLE organization_availability (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('available', 'unavailable')),
  date_start  date,
  date_end    date,
  weekdays    smallint[] CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  time_start  time,
  time_end    time,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'available' OR date_start IS NOT NULL),
  CHECK ((date_start IS NULL) = (date_end IS NULL)),
  CHECK (date_end IS NULL OR date_end >= date_start),
  CHECK ((time_start IS NULL) = (time_end IS NULL)),
  CHECK (time_start IS NULL OR time_end > time_start)
);
CREATE INDEX organization_availability_org_idx ON organization_availability (org_id);

-- ---------------------------------------------------------------------
-- Recipient needs / wishlist
-- ---------------------------------------------------------------------
CREATE TABLE organization_needs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  category_id   uuid NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description   text,
  quantity      integer NOT NULL CHECK (quantity > 0),
  unit          text NOT NULL DEFAULT 'piece(s)',
  min_condition text NOT NULL DEFAULT 'fair'
                CHECK (min_condition IN ('new', 'excellent', 'good', 'fair', 'needs_repair', 'for_parts')),
  radius_km     integer CHECK (radius_km > 0),
  deadline      date,
  transport     text NOT NULL DEFAULT 'none' CHECK (transport IN ('none', 'preferred', 'required')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fulfilled', 'archived')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX organization_needs_org_idx ON organization_needs (org_id, status);
CREATE INDEX organization_needs_cat_idx ON organization_needs (category_id) WHERE status = 'active';
CREATE TRIGGER organization_needs_updated BEFORE UPDATE ON organization_needs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- Requests, reservations, appointments
-- ---------------------------------------------------------------------
CREATE TABLE donation_requests (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id             uuid NOT NULL REFERENCES donations (id) ON DELETE RESTRICT,
  recipient_org_id        uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  requested_by            uuid REFERENCES users (id) ON DELETE SET NULL,
  status                  text NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'accepted', 'rejected', 'negotiation',
                                            'collection_scheduled', 'completed', 'cancelled')),
  reason                  text,
  message                 text,
  needs_transport         boolean NOT NULL DEFAULT false,
  preferred_date          date,
  preferred_note          text,
  donor_message           text,
  decided_at              timestamptz,
  donor_confirmed_at      timestamptz,
  recipient_confirmed_at  timestamptz,
  completed_at            timestamptz,
  cancelled_by_org_id     uuid REFERENCES organizations (id) ON DELETE SET NULL,
  cancel_reason           text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX donation_requests_donation_idx ON donation_requests (donation_id, status);
CREATE INDEX donation_requests_recipient_idx ON donation_requests (recipient_org_id, status);
-- A recipient can only have ONE open request per donation (they can request again after it is closed).
CREATE UNIQUE INDEX donation_requests_one_open ON donation_requests (donation_id, recipient_org_id)
  WHERE status IN ('pending', 'accepted', 'negotiation', 'collection_scheduled');
CREATE TRIGGER donation_requests_updated BEFORE UPDATE ON donation_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE donation_request_items (
  request_id        uuid NOT NULL REFERENCES donation_requests (id) ON DELETE CASCADE,
  item_id           uuid NOT NULL REFERENCES donation_items (id) ON DELETE RESTRICT,
  quantity          integer NOT NULL CHECK (quantity > 0),     -- what the recipient asked for
  offered_quantity  integer CHECK (offered_quantity >= 0),     -- donor's counter-proposal (negotiation)
  PRIMARY KEY (request_id, item_id)
);
CREATE INDEX donation_request_items_item_idx ON donation_request_items (item_id);

CREATE TABLE reserved_quantities (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id   uuid NOT NULL REFERENCES donation_requests (id) ON DELETE CASCADE,
  item_id      uuid NOT NULL REFERENCES donation_items (id) ON DELETE RESTRICT,
  quantity     integer NOT NULL CHECK (quantity > 0),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fulfilled', 'released')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  released_at  timestamptz,
  UNIQUE (request_id, item_id)
);
CREATE INDEX reserved_quantities_item_idx ON reserved_quantities (item_id) WHERE status <> 'released';

-- Keeps donation_items.quantity_reserved in sync using DELTAS (not a re-count).
-- The UPDATE takes a row lock and re-reads the freshest value after waiting, so two
-- concurrent accept transactions can never both succeed past the CHECK constraint.
CREATE OR REPLACE FUNCTION apply_reservation_delta() RETURNS trigger AS $$
DECLARE
  delta integer := 0;
  target uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target := NEW.item_id;
    IF NEW.status <> 'released' THEN delta := NEW.quantity; END IF;
  ELSIF TG_OP = 'DELETE' THEN
    target := OLD.item_id;
    IF OLD.status <> 'released' THEN delta := -OLD.quantity; END IF;
  ELSE
    IF NEW.item_id <> OLD.item_id THEN
      RAISE EXCEPTION 'reserved_quantities.item_id is immutable';
    END IF;
    target := NEW.item_id;
    IF NEW.status <> 'released' THEN delta := delta + NEW.quantity; END IF;
    IF OLD.status <> 'released' THEN delta := delta - OLD.quantity; END IF;
  END IF;

  IF delta <> 0 THEN
    UPDATE donation_items SET quantity_reserved = quantity_reserved + delta WHERE id = target;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reserved_quantities_sync
AFTER INSERT OR UPDATE OR DELETE ON reserved_quantities
FOR EACH ROW EXECUTE FUNCTION apply_reservation_delta();

CREATE TABLE collection_appointments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id          uuid NOT NULL REFERENCES donation_requests (id) ON DELETE CASCADE,
  proposed_by_org_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  date                date NOT NULL,
  start_time          time NOT NULL,
  end_time            time NOT NULL,
  note                text,
  status              text NOT NULL DEFAULT 'proposed'
                      CHECK (status IN ('proposed', 'confirmed', 'declined', 'cancelled', 'superseded')),
  responded_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
CREATE INDEX collection_appointments_request_idx ON collection_appointments (request_id, status);
CREATE INDEX collection_appointments_date_idx ON collection_appointments (date) WHERE status = 'confirmed';
CREATE UNIQUE INDEX collection_appointments_one_confirmed ON collection_appointments (request_id) WHERE status = 'confirmed';

-- ---------------------------------------------------------------------
-- Messaging
-- ---------------------------------------------------------------------
CREATE TABLE conversations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id      uuid NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  request_id       uuid REFERENCES donation_requests (id) ON DELETE SET NULL,
  donor_org_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  recipient_org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_message_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (donation_id, recipient_org_id),
  CHECK (donor_org_id <> recipient_org_id)
);
CREATE INDEX conversations_donor_idx ON conversations (donor_org_id, last_message_at DESC);
CREATE INDEX conversations_recipient_idx ON conversations (recipient_org_id, last_message_at DESC);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  sender_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  sender_org_id   uuid REFERENCES organizations (id) ON DELETE SET NULL,
  kind            text NOT NULL DEFAULT 'user' CHECK (kind IN ('user', 'system')),
  body            text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);

CREATE TABLE conversation_reads (
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  org_id          uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  last_read_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, org_id)
);

-- ---------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------
CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type        text NOT NULL,
  title       text NOT NULL,
  body        text,
  link        text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

CREATE TABLE notification_preferences (
  user_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type     text NOT NULL,
  in_app   boolean NOT NULL DEFAULT true,
  email    boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, type)
);

CREATE TABLE email_outbox (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users (id) ON DELETE SET NULL,
  to_email    text NOT NULL,
  subject     text NOT NULL,
  body_text   text NOT NULL,
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'logged')),
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX email_outbox_created_idx ON email_outbox (created_at DESC);

-- ---------------------------------------------------------------------
-- Saved donations, reports, settings, audit
-- ---------------------------------------------------------------------
CREATE TABLE saved_donations (
  org_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  donation_id uuid NOT NULL REFERENCES donations (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, donation_id)
);

CREATE TABLE reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  donation_id      uuid REFERENCES donations (id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organizations (id) ON DELETE CASCADE,
  reason           text NOT NULL CHECK (reason IN ('inappropriate', 'spam', 'misleading', 'safety', 'other')),
  details          text,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  handled_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  resolution_note  text,
  resolved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (donation_id IS NOT NULL OR organization_id IS NOT NULL)
);
CREATE INDEX reports_status_idx ON reports (status, created_at DESC);

CREATE TABLE platform_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     text,
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);
