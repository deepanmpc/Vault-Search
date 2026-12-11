# Release process

Every change ships behind a pull request with one approval. The release candidate runs the full test suite and a smoke check. Deploy to staging, verify the health endpoint, then promote to production. Rollback is one command and is rehearsed each month.