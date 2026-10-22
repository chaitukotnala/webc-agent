ALTER TABLE instagram_oauth_transactions ADD COLUMN browser_nonce_hash TEXT
  CHECK(browser_nonce_hash IS NULL OR length(browser_nonce_hash)=44);
