create extension if not exists pgcrypto;

create table if not exists roles (
  id bigserial primary key,
  name varchar(50) not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists users (
  id bigserial primary key,
  name varchar(255) not null,
  last_name varchar(255),
  email varchar(255) unique,
  phone_number varchar(50),
  address text,
  city varchar(120),
  experience text,
  role_id bigint references roles(id) on delete restrict,
  created_by bigint references users(id) on delete set null,
  password varchar(255) not null,
  email_verified_at timestamptz,
  remember_token varchar(100),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists client (
  id bigserial primary key,
  name varchar(190) not null,
  last_name varchar(190) not null,
  email varchar(190) unique,
  phone_number varchar(50),
  address text,
  nipt varchar(20),
  password varchar(255),
  role_id bigint references roles(id) on delete restrict,
  created_by bigint references users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists categories (
  id bigserial primary key,
  name varchar(190) not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists products (
  id bigserial primary key,
  name varchar(190) not null,
  description text,
  sku varchar(190) not null unique,
  category_id bigint references categories(id) on delete set null,
  price numeric(10,2) not null default 0,
  old_price numeric(10,2),
  image varchar(500),
  stock integer not null default 0,
  in_store integer not null default 0,
  in_hand integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists statuses (
  id bigserial primary key,
  slug varchar(40) not null unique,
  label varchar(100) not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists priorities (
  id bigserial primary key,
  slug varchar(40) not null unique,
  label varchar(100) not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists sales (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  client_id bigint not null references client(id) on delete cascade,
  quantity integer not null default 1,
  warranty integer not null default 0,
  installation boolean not null default false,
  mounting_price numeric(10,2) not null default 0,
  total_price numeric(10,2) not null,
  payment_method varchar(40) not null default 'cash',
  status_id bigint not null references statuses(id) on delete restrict,
  sold_by bigint not null references users(id) on delete cascade,
  address text,
  sold_at timestamptz,
  photos jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists technician_jobs (
  id bigserial primary key,
  title varchar(190) not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists tasks (
  id bigserial primary key,
  title varchar(190) not null,
  description text,
  sale_id bigint unique references sales(id) on delete set null,
  technician_job_id bigint references technician_jobs(id) on delete set null,
  due_date date,
  status_id bigint not null references statuses(id) on delete restrict,
  priority_id bigint references priorities(id) on delete set null,
  created_by bigint references users(id) on delete set null,
  photos jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists task_technician (
  id bigserial primary key,
  task_id bigint not null references tasks(id) on delete cascade,
  technician_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(task_id, technician_id)
);

create table if not exists comments (
  id bigserial primary key,
  task_id bigint not null references tasks(id) on delete cascade,
  user_id bigint references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reports (
  id bigserial primary key,
  task_id bigint not null references tasks(id) on delete cascade,
  created_by bigint references users(id) on delete set null,
  notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists inspections (
  id bigserial primary key,
  task_id bigint not null references tasks(id) on delete cascade,
  technician_id bigint references users(id) on delete set null,
  scheduled_at date not null,
  status varchar(40) not null default 'scheduled',
  notes text,
  photos jsonb,
  videos jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists news (
  id bigserial primary key,
  title varchar(190) not null,
  content text not null,
  type varchar(20) not null default 'blog',
  image varchar(500),
  published_at timestamptz,
  created_by bigint references users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists tickets (
  id bigserial primary key,
  title varchar(190) not null,
  description text not null,
  product_id bigint references products(id) on delete set null,
  client_id bigint references client(id) on delete set null,
  status varchar(40) not null default 'new',
  opened_by bigint references users(id) on delete set null,
  assigned_to bigint references users(id) on delete set null,
  photos jsonb,
  videos jsonb,
  resolved_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists complaints (
  id bigserial primary key,
  title varchar(190) not null,
  description text,
  client_name varchar(190),
  client_phone varchar(50),
  client_email varchar(190),
  location varchar(255),
  client_id bigint references client(id) on delete set null,
  status_id bigint references statuses(id) on delete set null,
  priority_id bigint references priorities(id) on delete set null,
  creator_id bigint references users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists products add column if not exists old_price numeric(10,2);
alter table if exists products add column if not exists image varchar(500);
alter table if exists tickets add column if not exists client_id bigint references client(id) on delete set null;
alter table if exists tickets alter column opened_by drop not null;
alter table if exists complaints add column if not exists client_id bigint references client(id) on delete set null;

create index if not exists idx_sales_status on sales(status_id);
create index if not exists idx_tasks_status on tasks(status_id);
create index if not exists idx_complaints_status_created on complaints(status_id, created_at);
create index if not exists idx_tickets_status on tickets(status);
create index if not exists idx_tickets_client on tickets(client_id);
create index if not exists idx_complaints_client on complaints(client_id);

-- ─── SHOP EXTENSIONS ──────────────────────────────────────────────────────────

alter table products add column if not exists btu integer;
alter table products add column if not exists area_m2 integer;
alter table products add column if not exists energy_class varchar(10);
alter table products add column if not exists seer varchar(20);
alter table products add column if not exists scop varchar(20);
alter table products add column if not exists wifi_enabled boolean not null default false;
alter table products add column if not exists heating_cooling boolean not null default true;
alter table products add column if not exists series varchar(100);
alter table products add column if not exists warranty_years integer not null default 3;
alter table products add column if not exists installation_price numeric(10,2) not null default 0;
alter table products add column if not exists maintenance_price numeric(10,2) not null default 0;
alter table products add column if not exists manual_url varchar(500);

create table if not exists cart_items (
  id bigserial primary key,
  client_id bigint not null references client(id) on delete cascade,
  product_id bigint not null references products(id) on delete cascade,
  quantity integer not null default 1,
  include_installation boolean not null default false,
  include_maintenance boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(client_id, product_id)
);

create table if not exists orders (
  id bigserial primary key,
  client_id bigint references client(id) on delete set null,
  order_number varchar(50) not null unique,
  delivery_name varchar(255) not null,
  delivery_phone varchar(50) not null,
  delivery_address text not null,
  delivery_city varchar(120),
  payment_method varchar(40) not null default 'cash',
  notes text,
  subtotal numeric(10,2) not null default 0,
  installation_total numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  status varchar(40) not null default 'pending',
  preferred_installation_date date,
  confirmed_at timestamptz,
  installed_at timestamptz,
  cancelled_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists maintenance_requests (
  id bigserial primary key,
  client_id bigint not null references client(id) on delete cascade,
  kind varchar(40) not null default 'booking',
  product_name varchar(255),
  product_location varchar(255),
  preferred_date varchar(100),
  contact_name varchar(255),
  contact_phone varchar(50) not null,
  notes text,
  answers jsonb,
  status varchar(40) not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_maintenance_requests_client on maintenance_requests(client_id);
create index if not exists idx_maintenance_requests_kind on maintenance_requests(kind);

create table if not exists order_items (
  id bigserial primary key,
  order_id bigint not null references orders(id) on delete cascade,
  product_id bigint references products(id) on delete set null,
  product_name varchar(255) not null,
  product_sku varchar(190),
  quantity integer not null default 1,
  unit_price numeric(10,2) not null default 0,
  include_installation boolean not null default false,
  installation_price numeric(10,2) not null default 0,
  include_maintenance boolean not null default false,
  maintenance_price numeric(10,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists warranties (
  id bigserial primary key,
  order_item_id bigint references order_items(id) on delete set null,
  sale_id bigint references sales(id) on delete set null,
  client_id bigint not null references client(id) on delete cascade,
  product_id bigint references products(id) on delete set null,
  product_name varchar(255) not null,
  serial_number varchar(100),
  qr_code varchar(255) unique,
  warranty_years integer not null default 3,
  activated_at timestamptz,
  expires_at timestamptz,
  registered_by bigint references users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cart_client on cart_items(client_id);
create index if not exists idx_orders_client on orders(client_id);
create index if not exists idx_orders_status on orders(status);
create index if not exists idx_order_items_order on order_items(order_id);
create index if not exists idx_warranties_client on warranties(client_id);
create index if not exists idx_warranties_qr on warranties(qr_code);

-- ─── PRODUCT CATALOG EXTENSIONS ───────────────────────────────────────────────

-- Hierarchical categories (parent → child)
alter table categories add column if not exists parent_id bigint references categories(id) on delete set null;

-- Extra product columns
alter table products add column if not exists main_image varchar(500);
alter table products add column if not exists product_code varchar(100);
alter table products add column if not exists model varchar(100);

-- Product images gallery
create table if not exists product_images (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  image_path varchar(500) not null,
  is_main boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- User groups for pricing tiers (e.g. retail, wholesale, VIP)
create table if not exists user_groups (
  id bigserial primary key,
  name varchar(100) not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Product price tiers (by user group and/or quantity break)
create table if not exists product_prices (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  usergroup_id bigint references user_groups(id) on delete cascade,
  lower_limit integer not null default 1,
  price numeric(10,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Product options (e.g. Color, Size)
create table if not exists options (
  id bigserial primary key,
  name varchar(100) not null unique,
  created_at timestamptz not null default now()
);

create table if not exists option_variants (
  id bigserial primary key,
  option_id bigint not null references options(id) on delete cascade,
  name varchar(100) not null,
  created_at timestamptz not null default now()
);

create table if not exists product_options (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  option_id bigint not null references options(id) on delete cascade,
  variant_id bigint not null references option_variants(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(product_id, option_id, variant_id)
);

-- Product feature values / specs (e.g. "Klasa energjetike: A++")
create table if not exists features (
  id bigserial primary key,
  name varchar(100) not null unique,
  created_at timestamptz not null default now()
);

create table if not exists feature_variants (
  id bigserial primary key,
  feature_id bigint not null references features(id) on delete cascade,
  name varchar(100) not null,
  created_at timestamptz not null default now()
);

create table if not exists product_feature_values (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  feature_id bigint not null references features(id) on delete cascade,
  variant_id bigint not null references feature_variants(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(product_id, feature_id, variant_id)
);

create index if not exists idx_product_images_product on product_images(product_id);
create index if not exists idx_product_prices_product on product_prices(product_id);
create index if not exists idx_product_options_product on product_options(product_id);
create index if not exists idx_product_feature_values_product on product_feature_values(product_id);

-- ─── EXPLICIT CATEGORY TABLES ─────────────────────────────────────────────────

create table if not exists main_categories (
  id bigserial primary key,
  name varchar(190) not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists subcategories (
  id bigserial primary key,
  name varchar(190) not null,
  tagline varchar(255),
  description text,
  main_category_id bigint references main_categories(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table subcategories drop constraint if exists subcategories_name_main_category_id_key;

do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'products' and column_name = 'environments'
    and data_type = 'jsonb'
  ) then
    alter table products drop column environments;
  end if;
end $$;
alter table subcategories add column if not exists tagline varchar(255);
alter table subcategories add column if not exists description text;

alter table products add column if not exists environments text[] not null default '{}';
alter table products add column if not exists main_category_id bigint references main_categories(id) on delete set null;
alter table products add column if not exists subcategory_id bigint references subcategories(id) on delete set null;

create index if not exists idx_products_main_category on products(main_category_id);
create index if not exists idx_products_subcategory on products(subcategory_id);
create index if not exists idx_subcategories_main_category on subcategories(main_category_id);

-- ─── PROJECTS ─────────────────────────────────────────────────────────────────

create table if not exists projects (
  id bigserial primary key,
  description text,
  environment varchar(50),
  area_sqm numeric(10,2),
  rooms integer,
  client_id bigint references client(id) on delete set null,
  status varchar(40) not null default 'pending',
  assigned_to bigint references users(id) on delete set null,
  notes text,
  photos jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── PUSH NOTIFICATIONS ──────────────────────────────────────────────────────

create table if not exists push_tokens (
  id bigserial primary key,
  user_type varchar(10) not null check (user_type in ('client', 'user')),
  user_id bigint not null,
  token varchar(500) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_type, user_id)
);

create index if not exists idx_push_tokens_user on push_tokens(user_type, user_id);

create index if not exists idx_projects_client on projects(client_id);
create index if not exists idx_projects_status on projects(status);

-- ─── INSTALLATIONS ───────────────────────────────────────────────────────────

create table if not exists installations (
  id bigserial primary key,
  order_date date,
  client_id bigint references client(id) on delete set null,
  product_id bigint references products(id) on delete set null,
  installation_address text,
  order_source varchar(40),
  quantity integer not null default 1,
  unit_price numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total_price numeric(10,2) not null default 0,
  order_status varchar(40) not null default 'pending',
  payment_status varchar(40) not null default 'unpaid',
  priority varchar(40),
  sold_by bigint references users(id) on delete set null,
  technician_id bigint references users(id) on delete set null,
  installation_date date,
  serial_number varchar(100),
  notes text,
  photos jsonb,
  warranty integer not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_installations_client on installations(client_id);
create index if not exists idx_installations_status on installations(order_status);

-- ─── CLIENT EXTENSIONS ───────────────────────────────────────────────────────

alter table client add column if not exists city varchar(120);
alter table client add column if not exists contact_person varchar(190);
alter table client add column if not exists client_status varchar(40) not null default 'active';
alter table client add column if not exists notes text;
alter table client add column if not exists client_type varchar(40) not null default 'individual';
alter table client add column if not exists must_change_password boolean not null default false;
alter table client add column if not exists client_code varchar(40);
alter table client add column if not exists purchases_count integer not null default 0;
alter table client add column if not exists first_invoice_date date;
alter table client add column if not exists last_invoice_date date;
alter table client add column if not exists years_as_client numeric(6,2);
alter table client add column if not exists maintenance_contract varchar(20) default 'No';
alter table client add column if not exists products_bought text;
alter table client add column if not exists system_classes text;
alter table client add column if not exists residential_commercial varchar(80);
alter table client add column if not exists final_use varchar(80);
alter table client add column if not exists total_spent numeric(14,2) not null default 0;
alter table client add column if not exists avg_purchase numeric(14,2) not null default 0;
alter table client add column if not exists largest_invoice numeric(14,2) not null default 0;
alter table client add column if not exists possible_reseller varchar(40);
alter table client add column if not exists latest_warranty_end date;
alter table client add column if not exists units_in_warranty integer not null default 0;
alter table client add column if not exists next_maintenance_due date;
alter table client add column if not exists next_maintenance_task varchar(255);
alter table client add column if not exists upcoming_tasks_12m integer not null default 0;
alter table client add column if not exists service_tickets_count integer not null default 0;
alter table client add column if not exists segment_tag varchar(255);
alter table client add column if not exists followup_priority varchar(40);
alter table client add column if not exists preferred_technician varchar(190);
alter table client add column if not exists loyalty_points integer not null default 0;
create unique index if not exists idx_client_client_code on client(client_code) where client_code is not null;

-- ─── SALES EXTENSIONS ────────────────────────────────────────────────────────

alter table sales add column if not exists order_source varchar(40);
alter table sales add column if not exists unit_price numeric(10,2) not null default 0;
alter table sales add column if not exists discount numeric(10,2) not null default 0;
alter table sales add column if not exists payment_status varchar(40) not null default 'unpaid';
alter table sales add column if not exists priority_id bigint references priorities(id) on delete set null;
alter table sales add column if not exists technician_id bigint references users(id) on delete set null;
alter table sales add column if not exists installation_date date;
alter table sales add column if not exists serial_number varchar(100);
alter table sales add column if not exists notes text;
alter table sales add column if not exists warranty_doc_url varchar(500);
alter table sales add column if not exists system_notes text;
alter table sales add column if not exists system_value numeric(12,2) not null default 0;
alter table sales add column if not exists prepayment numeric(12,2) not null default 0;
alter table sales add column if not exists transport_price numeric(12,2) not null default 0;
alter table sales add column if not exists installation_time varchar(40);
alter table sales add column if not exists technician_name_custom varchar(190);
alter table sales add column if not exists fiscal_invoice_number varchar(100);
alter table sales add column if not exists referral_detail varchar(190);
alter table sales add column if not exists items jsonb;
alter table sales add column if not exists property_type varchar(40);
alter table sales add column if not exists client_type_snapshot varchar(40);
alter table sales add column if not exists client_nipt varchar(40);
alter table warranties add column if not exists warranty_doc_url varchar(500);

-- Website compatibility fields for the shared product catalog.
alter table products add column if not exists category varchar(100);
alter table products add column if not exists short_description text;
alter table products add column if not exists specs text;
alter table products add column if not exists features text;
alter table products add column if not exists price_range varchar(100);
alter table products add column if not exists list_price numeric(10,2) not null default 0;
alter table products add column if not exists amount numeric(10,2) not null default 0;
alter table products add column if not exists tracking varchar(40);
alter table products add column if not exists exceptions_type varchar(40);
alter table products add column if not exists is_featured boolean not null default false;
alter table products add column if not exists sort_order integer not null default 0;
alter table products add column if not exists is_visible boolean not null default true;

alter table main_categories add column if not exists sort_order integer not null default 0;
alter table main_categories add column if not exists is_special boolean not null default false;
alter table main_categories add column if not exists tree_type varchar(50) not null default 'residential_gas';
alter table subcategories add column if not exists short_description text;
alter table subcategories add column if not exists short_description_2 text;
alter table subcategories add column if not exists image varchar(500);
alter table subcategories add column if not exists is_special boolean not null default false;
alter table subcategories add column if not exists is_header boolean not null default false;
alter table subcategories add column if not exists sort_order integer not null default 0;

-- Website-only content.
create table if not exists web_projects (
  id bigserial primary key,
  title varchar(255) not null,
  category varchar(100) not null,
  product_id bigint references products(id) on delete set null,
  product_type varchar(120),
  product_types jsonb not null default '[]'::jsonb,
  business_type varchar(120),
  business_type_sq varchar(120),
  power_kw varchar(50),
  location varchar(150),
  description text,
  tags varchar(255),
  image varchar(500),
  video varchar(500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists web_project_gallery (
  id bigserial primary key,
  project_id bigint not null references web_projects(id) on delete cascade,
  image varchar(500) not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists web_news (
  id bigserial primary key,
  title varchar(255) not null,
  content text,
  excerpt text,
  image varchar(500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists web_news_gallery (
  id bigserial primary key,
  news_id bigint not null references web_news(id) on delete cascade,
  image varchar(500) not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_web_news_gallery_news on web_news_gallery(news_id);

create table if not exists services (
  id bigserial primary key,
  title varchar(100) not null,
  title_sq varchar(100),
  description text,
  description_sq text,
  icon varchar(500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists certificates (
  id bigserial primary key,
  name varchar(255) not null,
  image varchar(500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists showroom (
  id bigserial primary key,
  caption varchar(255),
  image varchar(500) not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists settings (
  id bigserial primary key,
  setting_key varchar(100) not null unique,
  setting_value text
);

create table if not exists contact_messages (
  id bigserial primary key,
  name varchar(100) not null,
  email varchar(150) not null,
  phone varchar(50),
  subject varchar(255),
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists professionals (
  id bigserial primary key,
  full_name varchar(160) not null,
  email varchar(150) not null,
  phone varchar(50),
  company varchar(150),
  profession varchar(200),
  city varchar(120),
  message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_web_projects_product on web_projects(product_id);
create index if not exists idx_web_projects_category on web_projects(category);
create index if not exists idx_web_news_created on web_news(created_at);

create table if not exists catalogs (
  id bigserial primary key,
  title varchar(255) not null,
  title_sq varchar(255),
  image varchar(500),
  pages text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists projects add column if not exists photos jsonb;
alter table if exists sales add column if not exists photos jsonb;
alter table if exists tasks add column if not exists photos jsonb;
alter table if exists installations add column if not exists photos jsonb;
alter table if exists orders add column if not exists photos jsonb;

-- ── Microsoft Planner Tables ──────────────────────────────────────────────────

create table if not exists planner_plans (
  id bigserial primary key,
  title varchar(255) not null,
  description text,
  color_code varchar(30) default '#0078D4',
  is_favorite boolean default false,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists planner_buckets (
  id bigserial primary key,
  plan_id bigint not null references planner_plans(id) on delete cascade,
  name varchar(190) not null,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists planner_tasks (
  id bigserial primary key,
  plan_id bigint not null references planner_plans(id) on delete cascade,
  bucket_id bigint not null references planner_buckets(id) on delete cascade,
  title varchar(255) not null,
  description text,
  progress_status varchar(50) not null default 'not_started',
  priority varchar(50) not null default 'medium',
  start_date date,
  due_date date,
  completed_at timestamptz,
  cover_image_url text,
  preview_type varchar(50) default 'checklist',
  order_index integer not null default 0,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists planner_task_assignees (
  task_id bigint not null references planner_tasks(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  primary key (task_id, user_id)
);

create table if not exists planner_checklists (
  id bigserial primary key,
  task_id bigint not null references planner_tasks(id) on delete cascade,
  title varchar(255) not null,
  is_completed boolean not null default false,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists planner_labels (
  id bigserial primary key,
  plan_id bigint not null references planner_plans(id) on delete cascade,
  name varchar(100) not null,
  color_code varchar(30) not null
);

create table if not exists planner_task_labels (
  task_id bigint not null references planner_tasks(id) on delete cascade,
  label_id bigint not null references planner_labels(id) on delete cascade,
  primary key (task_id, label_id)
);

create table if not exists planner_comments (
  id bigserial primary key,
  task_id bigint not null references planner_tasks(id) on delete cascade,
  user_id bigint references users(id) on delete set null,
  comment text not null,
  is_system_log boolean default false,
  created_at timestamptz not null default now()
);

create table if not exists planner_attachments (
  id bigserial primary key,
  task_id bigint not null references planner_tasks(id) on delete cascade,
  file_name varchar(255) not null,
  file_url text not null,
  file_type varchar(100),
  file_size bigint,
  uploaded_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_planner_buckets_plan on planner_buckets(plan_id);
create index if not exists idx_planner_tasks_plan on planner_tasks(plan_id);
create index if not exists idx_planner_tasks_bucket on planner_tasks(bucket_id);
create index if not exists idx_planner_checklists_task on planner_checklists(task_id);

-- ─── PRODUCT ERROR CODES ──────────────────────────────────────────────────────

create table if not exists error_codes (
  id bigserial primary key,
  code varchar(50) not null,
  name varchar(255) not null,
  description text,
  causes text,
  action text,
  severity varchar(20) not null default 'medium',
  product_id bigint references products(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_error_codes_code on error_codes(code);
create index if not exists idx_error_codes_product on error_codes(product_id);

-- ─── SEASONAL MAINTENANCE MESSAGES (BEFORE SUMMER & BEFORE WINTER) ────────────

create table if not exists seasonal_maintenance_messages (
  id bigserial primary key,
  subcategory_id bigint references subcategories(id) on delete set null,
  group_name varchar(190) not null unique,
  usage_note text,
  summer_text text,
  winter_text text,
  operator_note text,
  reference_source varchar(120),
  summer_send_month integer not null default 5,
  summer_send_day integer not null default 15,
  winter_send_month integer not null default 10,
  winter_send_day integer not null default 15,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_seasonal_msg_subcat on seasonal_maintenance_messages(subcategory_id);

create table if not exists seasonal_dispatch_log (
  id bigserial primary key,
  message_id bigint not null references seasonal_maintenance_messages(id) on delete cascade,
  season varchar(16) not null check (season in ('summer', 'winter')),
  dispatch_year integer not null,
  client_id bigint not null references client(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique(message_id, season, dispatch_year, client_id)
);

-- ─── AUDIT LOGS (PER-TAB CHANGE HISTORY) ─────────────────────────────────────

create table if not exists audit_logs (
  id bigserial primary key,
  module varchar(60) not null,
  action varchar(30) not null,
  record_id varchar(60),
  record_label varchar(255),
  user_id bigint references users(id) on delete set null,
  user_name varchar(190),
  user_role varchar(50),
  changes jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_module_created on audit_logs(module, created_at desc);
create index if not exists idx_audit_logs_created on audit_logs(created_at desc);
create index if not exists idx_audit_logs_user on audit_logs(user_id);

-- ─── WEB CATEGORIES & SUBCATEGORIES ──────────────────────────────────────────

create table if not exists main_categories (
  id bigserial primary key,
  name varchar(190) not null unique,
  sort_order integer not null default 0,
  is_special boolean not null default false,
  is_header boolean not null default false,
  is_horizontal boolean not null default false,
  is_stacked boolean not null default false,
  tree_type varchar(50) not null default 'residential_gas',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table main_categories add column if not exists is_header boolean not null default false;
alter table main_categories add column if not exists is_horizontal boolean not null default false;
alter table main_categories add column if not exists is_stacked boolean not null default false;

create table if not exists subcategories (
  id bigserial primary key,
  main_category_id bigint references main_categories(id) on delete cascade,
  name varchar(190) not null,
  tagline varchar(255),
  description text,
  short_description text,
  short_description_2 text,
  image varchar(500),
  is_special boolean not null default false,
  is_header boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_subcategories_main_cat on subcategories(main_category_id);

