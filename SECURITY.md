# Security Policy

## Security Model

`tokenmap-mcp` runs strictly **locally** over stdio and never sends your source code to external servers.

Built-in protections:
- Path traversal protection (`resolveSafePath` rejects paths escaping the configured repository root).
- Default deny list blocks `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, and `id_ed25519`.
- Symbolic links and binary files are skipped during scanning.
- Git queries use `execFileSync` with argument arrays (no shell interpolation).

## Reporting a Vulnerability

Please **do not** open a public issue for security vulnerabilities.
Instead, report privately via GitHub's **Security -> Report a vulnerability** advisory form on the repository.
