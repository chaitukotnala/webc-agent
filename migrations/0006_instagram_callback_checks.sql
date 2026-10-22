-- Non-identifying canary evidence only. No IDs, hashes, signatures, payloads or credentials.
-- Two rows maximum. Matching uses the existing exchange-ID hash, without changing credentials.
CREATE TABLE instagram_callback_checks (
  callback_kind TEXT PRIMARY KEY CHECK(callback_kind IN ('deauthorize','data-deletion')),
  observed_at INTEGER NOT NULL,
  matched INTEGER NOT NULL CHECK(matched IN (0,1))
);
