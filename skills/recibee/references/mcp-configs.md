# Connect an MCP client

Use the remote Streamable HTTP endpoint `https://mediumhigh.app/api/mcp`. Use your client’s OAuth flow when available. For a personal API token, choose the minimum scopes in Medium High Settings, then configure the client’s secret store to send an `Authorization` header with the Bearer token.

For Codex, add this to your personal configuration and supply `RECIBEE_TOKEN` to the process through your secret manager.

```toml
[mcp_servers.recibee]
url = "https://mediumhigh.app/api/mcp"
bearer_token_env_var = "RECIBEE_TOKEN"
```

For a client supporting environment substitution in JSON headers, use this pattern. Verify your client supports the variable syntax before relying on it.

```json
{
  "mcpServers": {
    "recibee": {
      "url": "https://mediumhigh.app/api/mcp",
      "headers": { "Authorization": "Bearer ${env:RECIBEE_TOKEN}" }
    }
  }
}
```

Test a read-only operation such as listing categories. Review tool access and permissions before enabling writes. Revoke unused tokens or connections from your Medium High account. Never commit a real token to a repository.
