# Security at Bookworm

## Report privately

Use **Security → Report a vulnerability** on the upstream GitHub repository if available. Otherwise ask the maintainer for a private reporting channel without posting details. For access, deletion or retention issues on a self-hosted installation, contact its operator privately.

Include the affected version, deployment type, browser, reproduction steps using synthetic data, and expected and actual results. Redact sync codes, links, request headers, file hashes, project identifiers, books, notes and backups. Never test against another person's library or the production Firebase project.

## Deployment checklist

- Use HTTPS and a dedicated origin. Serve only reviewed builds. Verify the service worker response headers described in [PRIVACY.md](PRIVACY.md).
- Keep credentials, request and response bodies, query parameters, reader URLs and sync paths out of proxy, error and analytics logs. Restrict database and backup access. Document retention, including how to handle older vaults.
- For Firestore, test rules in an emulator. Before serving a configured client, verify the actual project, deployed rules, IAM grants, service accounts, region, backups and cost alerts. A secret vault address grants capabilities. Rules do not authenticate a person's identity. Never bundle service account keys.
- For Next.js, update the server and client together. The server sees readable sync data. Keep private catalog bridges on loopback and use a protected database.
- If a library code leaks, change it from a trusted device. Existing offline copies and identifiers can persist. If the host is compromised, secure the deployment before entering replacement credentials.
