-- Residential lettings. Tenants are opaque codes; amounts in minor units.

CREATE TABLE IF NOT EXISTS units (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  portfolio VARCHAR(32) NOT NULL,
  bedrooms TINYINT UNSIGNED NOT NULL,
  asking_rent BIGINT NOT NULL,
  KEY idx_unit_portfolio (portfolio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenancies (
  id CHAR(36) NOT NULL PRIMARY KEY,
  unit VARCHAR(32) NOT NULL,
  portfolio VARCHAR(32) NOT NULL,
  tenant_code VARCHAR(32) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  rent BIGINT NOT NULL,
  rent_changed_on DATE NOT NULL,
  deposit BIGINT NOT NULL,
  due_day TINYINT UNSIGNED NOT NULL,
  credit BIGINT NOT NULL DEFAULT 0,
  status ENUM('ACTIVE', 'ENDED') NOT NULL DEFAULT 'ACTIVE',
  CONSTRAINT fk_tenancy_unit FOREIGN KEY (unit) REFERENCES units (code),
  KEY idx_tenancy_unit_status (unit, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rent and late-fee charges; the unique key makes the monthly rent run idempotent.
CREATE TABLE IF NOT EXISTS charges (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenancy_id CHAR(36) NOT NULL,
  kind ENUM('RENT', 'LATE_FEE', 'REPAIR') NOT NULL,
  period CHAR(7) NOT NULL,
  due DATE NOT NULL,
  amount BIGINT NOT NULL,
  paid BIGINT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_charge (tenancy_id, kind, period),
  CONSTRAINT fk_charge_tenancy FOREIGN KEY (tenancy_id) REFERENCES tenancies (id),
  CHECK (paid <= amount)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rent_payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenancy_id CHAR(36) NOT NULL,
  amount BIGINT NOT NULL,
  received_on DATE NOT NULL,
  allocation JSON NOT NULL,
  CONSTRAINT fk_rentpay_tenancy FOREIGN KEY (tenancy_id) REFERENCES tenancies (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS repairs (
  id CHAR(36) NOT NULL PRIMARY KEY,
  unit VARCHAR(32) NOT NULL,
  portfolio VARCHAR(32) NOT NULL,
  category VARCHAR(16) NOT NULL,
  priority ENUM('EMERGENCY', 'URGENT', 'ROUTINE') NOT NULL,
  summary VARCHAR(160) NOT NULL,
  target_date DATE NOT NULL,
  status ENUM('OPEN', 'DONE') NOT NULL DEFAULT 'OPEN',
  contractor VARCHAR(32) NULL,
  cost BIGINT NULL,
  tenant_caused TINYINT(1) NOT NULL DEFAULT 0,
  logged_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_repair_unit FOREIGN KEY (unit) REFERENCES units (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deposit_settlements (
  tenancy_id CHAR(36) NOT NULL PRIMARY KEY,
  deductions JSON NOT NULL,
  refund BIGINT NOT NULL,
  shortfall BIGINT NOT NULL,
  settled_by VARCHAR(64) NOT NULL,
  CONSTRAINT fk_settlement_tenancy FOREIGN KEY (tenancy_id) REFERENCES tenancies (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
