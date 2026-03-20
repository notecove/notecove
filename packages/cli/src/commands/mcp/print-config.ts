export interface PrintConfigOptions {
  /** Absolute path to the notecove binary */
  binaryPath: string;
  /** TCP port (present → port mode config, absent → stdio config) */
  port?: number;
  /** TCP host (only used in port mode) */
  host?: string;
  /** MCP bearer secret (only used in port mode) */
  secret?: string;
}

/**
 * Returns the Claude Desktop `mcpServers` config snippet as a formatted JSON string.
 *
 * Stdio (default):
 *   { "mcpServers": { "notecove": { "command": "<bin>", "args": ["mcp"] } } }
 *
 * Port mode:
 *   { "mcpServers": { "notecove": { "url": "http://<host>:<port>/mcp",
 *                                    "headers": { "Authorization": "Bearer <secret>" } } } }
 */
export function buildPrintConfig(opts: PrintConfigOptions): string {
  const { binaryPath, port, host, secret } = opts;

  const config =
    port !== undefined
      ? {
          mcpServers: {
            notecove: {
              url: `http://${host ?? '127.0.0.1'}:${port}/mcp`,
              headers: {
                Authorization: `Bearer ${secret ?? ''}`,
              },
            },
          },
        }
      : {
          mcpServers: {
            notecove: {
              command: binaryPath,
              args: ['mcp'],
            },
          },
        };

  return JSON.stringify(config, null, 2);
}
