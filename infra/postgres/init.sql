-- Each service gets its own schema — isolated but same DB in dev
-- In production you'd use separate databases per service

CREATE SCHEMA IF NOT EXISTS orders;
CREATE SCHEMA IF NOT EXISTS inventory;

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
